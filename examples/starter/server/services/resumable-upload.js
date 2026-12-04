/**
 * 断点续传上传服务（增强现有 /files/upload/* 骨架）
 *
 * 在原有 init/chunk/complete 之上补齐真正可用的四件事：
 *  1. status 查询：刷新页面/断网后能问"哪些分片已到"，这才是真断点续传
 *  2. 秒传：按 fileMd5 命中已完成文件，直接返回既有 URL，零流量
 *  3. 分片计数按"已存在文件集合"重算，而非盲目 +1（重复传同一片不再虚增）
 *  4. 过期会话清理：临时分片目录不无限膨胀
 *
 * 弱网重试在前端封装（指数退避 + 单分片重传），服务端保持幂等。
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export function createResumableUploadService({ pool, rootDir, logger }) {
  const log = logger || console;
  const chunkRoot = path.join(rootDir, '.chunks');
  const fileRoot = path.join(rootDir, 'files');
  fs.mkdirSync(chunkRoot, { recursive: true });
  fs.mkdirSync(fileRoot, { recursive: true });

  const sessionDir = (uploadId) => path.join(chunkRoot, path.basename(uploadId));

  /** 初始化会话；fileMd5 用于秒传与同名去重 */
  async function init({ fileName, totalChunks, chunkSize, mimeType, fileMd5, uploadedBy }) {
    if (!fileName || !totalChunks || !chunkSize) throw new Error('fileName/totalChunks/chunkSize 必填');
    const total = +totalChunks;
    if (!Number.isInteger(total) || total < 1 || total > 10000) throw new Error('totalChunks 不合法');
    if (fileMd5) {
      const [hit] = await pool.execute(
        'SELECT objectKey, url, size FROM file_objects WHERE md5=? LIMIT 1', [fileMd5]
      );
      if (hit[0]) return { instant: true, objectKey: hit[0].objectKey, url: hit[0].url, size: hit[0].size };
    }
    const uploadId = crypto.randomUUID();
    await pool.execute(
      `INSERT INTO upload_sessions (uploadId, fileName, totalChunks, chunkSize, mimeType, fileMd5, uploadedBy)
       VALUES (?,?,?,?,?,?,?)`,
      [uploadId, String(fileName).slice(0, 255), total, +chunkSize, mimeType || null,
        fileMd5 ? String(fileMd5).slice(0, 64) : null, uploadedBy || null]
    );
    fs.mkdirSync(sessionDir(uploadId), { recursive: true });
    return { instant: false, uploadId, totalChunks: total };
  }

  /** 写一片；按磁盘实际文件数回写 uploadedChunks（幂等） */
  async function writeChunk(uploadId, index, buffer) {
    const [rows] = await pool.execute('SELECT * FROM upload_sessions WHERE uploadId=?', [uploadId]);
    const s = rows[0];
    if (!s) return { ok: false, code: 'NOT_FOUND' };
    if (s.status !== 'uploading') return { ok: false, code: 'SESSION_CLOSED' };
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= s.totalChunks) return { ok: false, code: 'BAD_INDEX' };
    const dir = sessionDir(uploadId);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, String(idx));
    // 已收到同一片直接幂等成功（弱网重试常见）
    if (!fs.existsSync(file)) fs.writeFileSync(file, buffer);
    const received = fs.readdirSync(dir).filter((n) => /^\d+$/.test(n)).map(Number);
    await pool.execute('UPDATE upload_sessions SET uploadedChunks=? WHERE uploadId=?', [received.length, uploadId]);
    return { ok: true, uploadId, index: idx, received: received.length, total: s.totalChunks };
  }

  /** 查询续传状态：返回已收到的分片下标 */
  async function status(uploadId) {
    const [rows] = await pool.execute('SELECT * FROM upload_sessions WHERE uploadId=?', [uploadId]);
    const s = rows[0];
    if (!s) return { ok: false, code: 'NOT_FOUND' };
    const dir = sessionDir(uploadId);
    const received = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((n) => /^\d+$/.test(n)).map(Number).sort((a, b) => a - b)
      : [];
    // 以磁盘为准修正计数，防止 DB 与文件不一致
    if (s.status === 'uploading' && received.length !== s.uploadedChunks) {
      await pool.execute('UPDATE upload_sessions SET uploadedChunks=? WHERE uploadId=?', [received.length, uploadId]);
    }
    return {
      ok: true, uploadId, status: s.status, fileName: s.fileName,
      totalChunks: s.totalChunks, received, missing: Array.from(
        { length: s.totalChunks }, (_, i) => i
      ).filter((i) => !received.includes(i)),
    };
  }

  /** 合并；校验分片齐全 + 可选 md5 校验，写 file_objects（含 md5） */
  async function complete(uploadId, uploadedBy) {
    const [rows] = await pool.execute('SELECT * FROM upload_sessions WHERE uploadId=?', [uploadId]);
    const s = rows[0];
    if (!s) return { ok: false, code: 'NOT_FOUND' };
    if (s.status === 'merged') {
      const [f] = await pool.execute('SELECT objectKey, url, size FROM file_objects WHERE objectKey=?', [s.finalKey]);
      return { ok: true, instant: true, ...(f[0] || {}) };
    }
    const st = await status(uploadId);
    if (st.missing.length) return { ok: false, code: 'INCOMPLETE', missing: st.missing };

    const ext = path.extname(s.fileName).toLowerCase();
    const finalKey = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
    const dest = path.join(fileRoot, finalKey);
    const hash = crypto.createHash('sha256');
    const out = fs.openSync(dest, 'w');
    try {
      for (let i = 0; i < s.totalChunks; i++) {
        const buf = fs.readFileSync(path.join(sessionDir(uploadId), String(i)));
        fs.writeSync(out, buf);
        hash.update(buf);
      }
    } finally { fs.closeSync(out); }
    const sha256 = hash.digest('hex');
    if (s.fileMd5 && sha256 !== s.fileMd5) {
      fs.rmSync(dest, { force: true });
      return { ok: false, code: 'CHECKSUM_MISMATCH', message: '文件校验失败，请重新上传' };
    }
    const size = fs.statSync(dest).size;
    const url = `/uploads/files/${finalKey}`;
    await pool.execute(
      `INSERT INTO file_objects (objectKey, originalName, mimeType, size, driver, url, uploadedBy, md5, createdAt)
       VALUES (?,?,?,?,'local',?,?,?,NOW())`,
      [finalKey, s.fileName, s.mimeType, size, url, uploadedBy || s.uploadedBy || '', s.fileMd5 || null]
    );
    await pool.execute("UPDATE upload_sessions SET status='merged', finalKey=? WHERE uploadId=?", [finalKey, uploadId]);
    fs.rmSync(sessionDir(uploadId), { recursive: true, force: true });
    return { ok: true, objectKey: finalKey, url, size, sha256 };
  }

  /** 清理超过 ttlHours 的未完成会话 */
  async function cleanupExpired(ttlHours = 24) {
    const [rows] = await pool.execute(
      'SELECT uploadId FROM upload_sessions WHERE status=? AND createdAt < DATE_SUB(NOW(), INTERVAL ? HOUR)',
      ['uploading', +ttlHours]
    );
    for (const r of rows) {
      await pool.execute("UPDATE upload_sessions SET status='expired' WHERE uploadId=?", [r.uploadId]);
      fs.rmSync(sessionDir(r.uploadId), { recursive: true, force: true });
      log.info?.(`[resumable-upload] 清理过期会话 ${r.uploadId}`);
    }
    return rows.length;
  }

  return { init, writeChunk, status, complete, cleanupExpired, sessionDir };
}

export default createResumableUploadService;
