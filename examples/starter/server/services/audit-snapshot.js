/**
 * 高危操作上下文快照（可回放，不是录屏）
 *
 * 迁移脚本用表（主代理统一加到迁移里）：
 *
 * CREATE TABLE IF NOT EXISTS `audit_snapshots` (
 *   `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 *   `user_id` VARCHAR(64) NOT NULL DEFAULT '',
 *   `username` VARCHAR(128) NOT NULL DEFAULT '',
 *   `action` VARCHAR(128) NOT NULL DEFAULT '',
 *   `resource` VARCHAR(128) NOT NULL DEFAULT '',
 *   `resource_id` VARCHAR(128) NOT NULL DEFAULT '',
 *   `method` VARCHAR(16) NOT NULL DEFAULT '',
 *   `path` VARCHAR(512) NOT NULL DEFAULT '',
 *   `ip` VARCHAR(64) NOT NULL DEFAULT '',
 *   `user_agent` VARCHAR(512) NOT NULL DEFAULT '',
 *   `snapshot_json` JSON NOT NULL,
 *   `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 *   PRIMARY KEY (`id`),
 *   KEY `idx_snap_user` (`user_id`),
 *   KEY `idx_snap_action` (`action`),
 *   KEY `idx_snap_resource` (`resource`, `resource_id`),
 *   KEY `idx_snap_time` (`created_at`)
 * ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
 *
 * 约定：所有字段一律参数化；敏感字段（password/token/secret/key/authorization 等）
 * 递归打码后再入库；服务层只抛带 code 的 Error，HTTP 包络由 error-codes.js 统一转换。
 */
import { parsePagination } from './query.js';

const TABLE = 'audit_snapshots';
const MASK = '[REDACTED]';
const SENSITIVE_WORDS = new Set([
  'password', 'passwd', 'pwd', 'token', 'secret', 'authorization', 'key',
  'credential', 'credentials', 'cookie', 'signature', 'private',
]);

function serviceError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** 驼峰/下划线/短横线分词，避免把 monkey / keyboard 误判为敏感字段 */
function splitWords(key) {
  return String(key)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

/** key 中包含独立敏感词即打码（大小写不敏感） */
export function isSensitiveKey(key) {
  const words = splitWords(key);
  if (!words.length) return false;
  return words.some((w) => SENSITIVE_WORDS.has(w));
}

/** 递归脱敏：对象/数组原地重建，不修改入参；循环引用以标记代替 */
export function redactSensitive(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactSensitive(item, seen));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = isSensitiveKey(k) ? MASK : redactSensitive(v, seen);
  }
  return out;
}

function parseRow(row) {
  if (!row) return null;
  let snapshot = {};
  try {
    snapshot = typeof row.snapshot_json === 'string'
      ? JSON.parse(row.snapshot_json || '{}')
      : (row.snapshot_json || {});
  } catch { /* 脏数据不阻断回放 */ }
  return {
    ...row,
    snapshot,
    before: snapshot.before ?? null,
    after: snapshot.after ?? null,
    meta: snapshot.meta ?? null,
  };
}

function timeOf(row) {
  const raw = row?.created_at;
  if (raw instanceof Date) return raw.getTime();
  const t = Date.parse(String(raw || '').replace(' ', 'T'));
  return Number.isFinite(t) ? t : 0;
}

function sortByTime(rows) {
  return [...rows].sort((a, b) => timeOf(a) - timeOf(b) || Number(a.id || 0) - Number(b.id || 0));
}

/**
 * @param {object}  options
 * @param {object}  options.pool    注入数据库连接池（需 execute）
 * @param {object}  [options.logger] 注入日志器（info/warn/error）
 */
export function createAuditSnapshotService({ pool, logger } = {}) {
  const log = logger || console;
  const requirePool = () => {
    if (!pool?.execute) throw serviceError(500, 'audit-snapshot: 需要 pool.execute');
  };

  /** 采集一份操作上下文快照；返回带新 id 的脱敏记录 */
  async function capture(ctx = {}) {
    requirePool();
    const safe = redactSensitive(ctx && typeof ctx === 'object' ? ctx : {});
    const snapshot = {
      before: safe.before ?? null,
      after: safe.after ?? null,
      meta: safe.meta ?? null,
    };
    const params = [
      safe.user_id ?? safe.userId ?? '',
      safe.username ?? '',
      safe.action ?? '',
      safe.resource ?? '',
      safe.resource_id ?? safe.resourceId ?? '',
      safe.method ?? '',
      safe.path ?? '',
      safe.ip ?? '',
      safe.user_agent ?? safe.userAgent ?? '',
      JSON.stringify(snapshot),
    ];
    const [result] = await pool.execute(
      `INSERT INTO ${TABLE} (user_id, username, action, resource, resource_id, method, path, ip, user_agent, snapshot_json)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      params
    );
    const record = {
      id: result?.insertId,
      userId: params[0], username: params[1], action: params[2],
      resource: params[3], resourceId: params[4], method: params[5],
      path: params[6], ip: params[7], userAgent: params[8],
      snapshot, ...snapshot,
    };
    log.info?.('[audit-snapshot] 已采集快照', { id: record.id, action: record.action, resource: record.resource });
    return record;
  }

  /** 按 id 读取单份快照（不存在返回 null） */
  async function getById(id) {
    requirePool();
    const [rows] = await pool.execute(`SELECT * FROM ${TABLE} WHERE id = ? LIMIT 1`, [id]);
    return parseRow(rows?.[0]);
  }

  /** 按 user/action/resource/时间范围过滤 + 分页 */
  async function list(query = {}) {
    requirePool();
    const clauses = [];
    const params = [];
    const eq = (col, value) => {
      if (value !== undefined && value !== null && String(value) !== '') {
        clauses.push(`${col} = ?`);
        params.push(value);
      }
    };
    eq('user_id', query.userId ?? query.user);
    eq('action', query.action);
    eq('resource', query.resource);
    if (query.from) { clauses.push('created_at >= ?'); params.push(query.from); }
    if (query.to) { clauses.push('created_at <= ?'); params.push(query.to); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { page, pageSize, limit, offset } = parsePagination(query);
    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM ${TABLE} ${where}`, params
    );
    const [rows] = await pool.execute(
      `SELECT * FROM ${TABLE} ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    return {
      items: (rows || []).map(parseRow),
      total: Number(countRows?.[0]?.total || 0),
      page,
      pageSize,
    };
  }

  /** 回放：取基准快照对应的 resource/resource_id 操作链，按时间升序 */
  async function replay(id) {
    requirePool();
    const base = await getById(id);
    if (!base) throw serviceError(404, '快照不存在，无法回放');
    const [rows] = await pool.execute(
      `SELECT * FROM ${TABLE} WHERE resource = ? AND resource_id = ? ORDER BY created_at ASC, id ASC`,
      [base.resource ?? '', base.resource_id ?? '']
    );
    return sortByTime((rows || []).map(parseRow));
  }

  return { capture, getById, list, replay };
}
