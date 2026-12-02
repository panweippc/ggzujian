/**
 * 审计日志冷热分层归档（零外部依赖，仅用 node 内置模块）
 *
 * 建表/索引建议（主代理加到迁移脚本）：
 *
 * -- 归档扫描按时间走索引，删除按主键走索引
 * -- MySQL:    CREATE INDEX `idx_audit_archive_time` ON `audit_snapshots` (`created_at`, `id`);
 * -- PostgreSQL: CREATE INDEX IF NOT EXISTS idx_audit_archive_time ON audit_snapshots (created_at, id);
 *
 * -- 可选：记录每次归档动作，便于事后审计（本服务当前只写 .manifest.json 文件）
 * CREATE TABLE IF NOT EXISTS `audit_archive_runs` (
 *   `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 *   `file_name` VARCHAR(128) NOT NULL,
 *   `rows` INT NOT NULL DEFAULT 0,
 *   `from_time` DATETIME(3) DEFAULT NULL,
 *   `to_time` DATETIME(3) DEFAULT NULL,
 *   `sha256` CHAR(64) NOT NULL,
 *   `purged` INT NOT NULL DEFAULT 0,
 *   `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 *   PRIMARY KEY (`id`), UNIQUE KEY `uk_archive_file` (`file_name`)
 * ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
 *
 * 安全默认：archive() 的 dryRun=true，只统计不写文件不删数据；
 * 只有显式 purge=true 且归档文件与 manifest 均成功落盘后，才从主表删除。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

const DEFAULT_TABLE = 'audit_snapshots';
const MANIFEST_SUFFIX = '.manifest.json';
const ARCHIVE_RE = /^audit-\d{6}(?:-\d+)?\.json\.gz$/;
const TABLE_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function serviceError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function yearMonthOf(value) {
  const m = String(value ?? '').match(/^(\d{4})-?(\d{2})/);
  return m ? `${m[1]}${m[2]}` : new Date().toISOString().slice(0, 7).replace('-', '');
}

function archivePath(dir, beforeDate) {
  fs.mkdirSync(dir, { recursive: true });
  const ym = yearMonthOf(beforeDate);
  let name = `audit-${ym}.json.gz`;
  let seq = 1;
  while (fs.existsSync(path.join(dir, name))) name = `audit-${ym}-${++seq}.json.gz`;
  return path.join(dir, name);
}

function toJsonLines(rows) {
  return Buffer.from(rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''), 'utf8');
}

/**
 * @param {object} options
 * @param {object} options.pool       注入数据库连接池（需 execute）
 * @param {string} options.archiveDir 归档目录
 * @param {object} [options.logger]
 */
export function createArchiveService({ pool, archiveDir, logger } = {}) {
  const log = logger || console;
  const dir = archiveDir ? path.resolve(archiveDir) : null;
  const requirePool = () => {
    if (!pool?.execute) throw serviceError(500, 'audit-archive: 需要 pool.execute');
  };

  /**
   * 归档 beforeDate 之前的记录。
   * @returns {object} {dryRun, file, manifest, count, from, to, purged, table}
   */
  async function archive({
    beforeDate, dryRun = true, purge = false, batchSize = 500, table = DEFAULT_TABLE,
  } = {}) {
    requirePool();
    if (!TABLE_RE.test(String(table))) throw serviceError(400, 'audit-archive: 非法表名');
    if (!beforeDate) throw serviceError(400, 'audit-archive: beforeDate 必填');
    const size = Number(batchSize) > 0 ? Math.trunc(Number(batchSize)) : 500;

    const all = [];
    let offset = 0;
    for (;;) {
      const [rows] = await pool.execute(
        `SELECT * FROM ${table} WHERE created_at < ? ORDER BY created_at ASC, id ASC LIMIT ? OFFSET ?`,
        [beforeDate, size, offset]
      );
      const batch = rows || [];
      all.push(...batch);
      if (batch.length < size) break;
      offset += size;
    }

    const result = {
      dryRun: Boolean(dryRun),
      purge: Boolean(purge && !dryRun),
      table,
      count: all.length,
      from: all[0]?.created_at ?? null,
      to: all[all.length - 1]?.created_at ?? null,
      file: null,
      manifest: null,
      purged: 0,
    };

    if (dryRun) {
      log.info?.('[audit-archive] dry-run 仅统计，未写文件未删数据', result);
      return result;
    }
    if (!all.length || !dir) return result;

    const file = archivePath(dir, beforeDate);
    const plain = toJsonLines(all);
    const gz = gzipSync(plain);
    const manifest = {
      version: 1,
      file: path.basename(file),
      rows: all.length,
      from: result.from,
      to: result.to,
      createdAt: new Date().toISOString(),
      sha256: sha256(gz),
      contentSha256: sha256(plain),
      gzip: true,
      table,
    };

    // 先落临时文件再原子替换；manifest 在归档文件之后写，任一步失败都不进入 purge。
    const tmp = `${file}.tmp`;
    try {
      fs.writeFileSync(tmp, gz);
      fs.renameSync(tmp, file);
      fs.writeFileSync(`${file}${MANIFEST_SUFFIX}`, JSON.stringify(manifest, null, 2));
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      throw serviceError(500, `audit-archive: 归档文件写入失败：${e.message}`);
    }
    result.file = file;
    result.manifest = manifest;

    if (purge) {
      const ids = all.map((r) => r.id).filter((id) => id !== null && id !== undefined);
      for (let i = 0; i < ids.length; i += size) {
        const chunk = ids.slice(i, i + size);
        await pool.execute(
          `DELETE FROM ${table} WHERE id IN (${chunk.map(() => '?').join(',')})`,
          chunk
        );
        result.purged += chunk.length;
      }
    }
    log.info?.('[audit-archive] 归档完成', { file: result.file, rows: result.count, purged: result.purged });
    return result;
  }

  /** 列出已归档文件对应的 manifest（按生成时间升序） */
  function listArchives() {
    if (!dir) return [];
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return []; }
    return names.filter((n) => ARCHIVE_RE.test(n)).map((name) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, `${name}${MANIFEST_SUFFIX}`), 'utf8'));
      } catch {
        return { file: name, error: 'manifest 缺失或损坏' };
      }
    }).sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }

  /** 解压归档并按键值/全文搜索；时间用 ISO 风格字符串比较，limit 默认 100 */
  function queryArchive({ from, to, keyword, limit = 100 } = {}) {
    const size = Number(limit) > 0 ? Math.trunc(Number(limit)) : 100;
    const kw = String(keyword ?? '').toLowerCase();
    const found = [];
    if (!dir) return found;
    let names = [];
    try { names = fs.readdirSync(dir).filter((n) => ARCHIVE_RE.test(n)).sort(); } catch { return found; }
    for (const name of names) {
      try {
        const text = gunzipSync(fs.readFileSync(path.join(dir, name))).toString('utf8');
        for (const line of text.split('\n')) {
          if (!line.trim()) continue;
          let row;
          try { row = JSON.parse(line); } catch { continue; }
          const created = String(row?.created_at ?? row?.createdAt ?? '');
          if (from && created < String(from)) continue;
          if (to && created > String(to)) continue;
          if (kw && !line.toLowerCase().includes(kw)) continue;
          found.push(row);
          if (found.length >= size) return found;
        }
      } catch { /* 单个损坏文件不影响其他归档 */ }
    }
    return found;
  }

  return { archive, listArchives, queryArchive };
}
