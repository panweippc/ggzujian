import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { createResumableUploadService } from '../services/resumable-upload.js';

function fakePool() {
  const sessions = new Map();
  const files = [];
  return {
    sessions, files,
    execute: vi.fn(async (sql, params = []) => {
      if (/INSERT INTO upload_sessions/.test(sql)) {
        sessions.set(params[0], {
          uploadId: params[0], fileName: params[1], totalChunks: params[2], chunkSize: params[3],
          mimeType: params[4], fileMd5: params[5], uploadedBy: params[6], status: 'uploading',
          uploadedChunks: 0, finalKey: null,
        });
        return [{ affectedRows: 1 }];
      }
      if (/SELECT \* FROM upload_sessions WHERE uploadId/.test(sql)) {
        const s = sessions.get(params[0]);
        return [s ? [s] : []];
      }
      if (/UPDATE upload_sessions SET uploadedChunks/.test(sql)) {
        const s = sessions.get(params[1]); if (s) s.uploadedChunks = params[0];
        return [{ affectedRows: 1 }];
      }
      if (/UPDATE upload_sessions SET status='merged'/.test(sql)) {
        const s = sessions.get(params[1]); if (s) { s.status = 'merged'; s.finalKey = params[0]; }
        return [{ affectedRows: 1 }];
      }
      if (/UPDATE upload_sessions SET status='expired'/.test(sql)) {
        const s = sessions.get(params[0]); if (s) s.status = 'expired';
        return [{ affectedRows: 1 }];
      }
      if (/SELECT uploadId FROM upload_sessions/.test(sql)) {
        return [[...sessions.values()].filter((s) => s.status === 'uploading')];
      }
      if (/SELECT objectKey, url, size FROM file_objects WHERE md5/.test(sql)) {
        return [files.filter((f) => f.md5 === params[0])];
      }
      if (/INSERT INTO file_objects/.test(sql)) {
        files.push({ objectKey: params[0], url: params[5], size: params[3], md5: params[7] });
        return [{ affectedRows: 1 }];
      }
      if (/SELECT objectKey, url, size FROM file_objects WHERE objectKey/.test(sql)) {
        return [files.filter((f) => f.objectKey === params[0])];
      }
      return [[]];
    }),
  };
}

function makeService(pool, dir) {
  return createResumableUploadService({ pool, rootDir: dir, logger: { info() {}, warn() {} } });
}

describe('断点续传服务', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resumable-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('init 创建会话与目录，参数校验', async () => {
    const svc = makeService(fakePool(), dir);
    await expect(svc.init({ fileName: 'a.jpg', totalChunks: 0, chunkSize: 100 })).rejects.toThrow('totalChunks');
    const r = await svc.init({ fileName: 'a.jpg', totalChunks: 3, chunkSize: 100, mimeType: 'image/jpeg' });
    expect(r.instant).toBe(false);
    expect(r.totalChunks).toBe(3);
    expect(fs.existsSync(svc.sessionDir(r.uploadId))).toBe(true);
  });

  it('秒传：命中 md5 直接返回既有文件', async () => {
    const pool = fakePool();
    pool.files.push({ objectKey: 'old.jpg', url: '/uploads/files/old.jpg', size: 99, md5: 'abc' });
    const svc = makeService(pool, dir);
    const r = await svc.init({ fileName: 'b.jpg', totalChunks: 1, chunkSize: 10, fileMd5: 'abc' });
    expect(r).toMatchObject({ instant: true, objectKey: 'old.jpg', size: 99 });
  });

  it('分片写入幂等：重复传同一片不虚增计数', async () => {
    const svc = makeService(fakePool(), dir);
    const { uploadId } = await svc.init({ fileName: 'a.jpg', totalChunks: 3, chunkSize: 4 });
    const a = await svc.writeChunk(uploadId, 0, Buffer.from('abcd'));
    const b = await svc.writeChunk(uploadId, 0, Buffer.from('abcd'));
    expect(a.received).toBe(1);
    expect(b.received).toBe(1);
    await svc.writeChunk(uploadId, 2, Buffer.from('efgh'));
    const st = await svc.status(uploadId);
    expect(st.received).toEqual([0, 2]);
    expect(st.missing).toEqual([1]);
  });

  it('status 修正 DB 计数并给出缺失列表', async () => {
    const pool = fakePool();
    const svc = makeService(pool, dir);
    const { uploadId } = await svc.init({ fileName: 'a.jpg', totalChunks: 2, chunkSize: 4 });
    await svc.writeChunk(uploadId, 1, Buffer.from('WXYZ'));
    pool.sessions.get(uploadId).uploadedChunks = 99; // 模拟 DB 漂移
    const st = await svc.status(uploadId);
    expect(st.received).toEqual([1]);
    expect(pool.sessions.get(uploadId).uploadedChunks).toBe(1);
  });

  it('未传完 complete 返回 INCOMPLETE', async () => {
    const svc = makeService(fakePool(), dir);
    const { uploadId } = await svc.init({ fileName: 'a.jpg', totalChunks: 2, chunkSize: 4 });
    await svc.writeChunk(uploadId, 0, Buffer.from('abcd'));
    const r = await svc.complete(uploadId, 'u1');
    expect(r.code).toBe('INCOMPLETE');
    expect(r.missing).toEqual([1]);
  });

  it('完整分片合并为文件，sha256 校验通过并落元数据', async () => {
    const pool = fakePool();
    const svc = makeService(pool, dir);
    const chunks = [Buffer.from('hello '), Buffer.from('world')];
    const sha = crypto.createHash('sha256').update(Buffer.concat(chunks)).digest('hex');
    const { uploadId } = await svc.init({ fileName: 'a.txt', totalChunks: 2, chunkSize: 6, fileMd5: sha });
    for (let i = 0; i < 2; i++) await svc.writeChunk(uploadId, i, chunks[i]);
    const r = await svc.complete(uploadId, 'u1');
    expect(r.ok).toBe(true);
    expect(r.sha256).toBe(sha);
    expect(r.size).toBe(11);
    expect(pool.files).toHaveLength(1);
    expect(fs.existsSync(path.join(dir, 'files', r.objectKey))).toBe(true);
    // 再次 complete 幂等命中
    const again = await svc.complete(uploadId, 'u1');
    expect(again.instant).toBe(true);
  });

  it('md5 不匹配拒绝合并并删除临时文件', async () => {
    const pool = fakePool();
    const svc = makeService(pool, dir);
    const { uploadId } = await svc.init({ fileName: 'a.txt', totalChunks: 1, chunkSize: 6, fileMd5: 'wrong' });
    await svc.writeChunk(uploadId, 0, Buffer.from('hello'));
    const r = await svc.complete(uploadId, 'u1');
    expect(r.code).toBe('CHECKSUM_MISMATCH');
    expect(pool.files).toHaveLength(0);
  });

  it('过期会话清理', async () => {
    const pool = fakePool();
    const svc = makeService(pool, dir);
    const { uploadId } = await svc.init({ fileName: 'a.txt', totalChunks: 1, chunkSize: 4 });
    const n = await svc.cleanupExpired(24);
    expect(n).toBe(1);
    expect(pool.sessions.get(uploadId).status).toBe('expired');
    expect(fs.existsSync(svc.sessionDir(uploadId))).toBe(false);
  });
});
