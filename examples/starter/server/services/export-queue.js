/**
 * 异步数据导出任务中心（零外部依赖，ESM）
 *
 * 任务与结果全部落到本地 JSON / CSV 文件，不依赖任何数据库表：
 *   <workDir>/jobs/<id>.json   任务状态
 *   <workDir>/files/<id>.csv   导出结果（downloadPath = 'files/<id>.csv'）
 *
 * 状态机：queued → running → done | failed | cancelled
 * 所有对外方法统一返回 { success, code, data } / { success, code, message } 包络。
 *
 * 安全约束：type / requestedBy / 排序字段 / 表名 / 列名全部走白名单，
 * 值一律用 ? 占位符下发，避免 SQL 注入与路径穿越。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ERROR_CODES } from './error-codes.js';

/** 支持的导出类型 */
export const SUPPORTED_TYPES = Object.freeze(['audit-log', 'generic-table']);
/** 合法任务状态 */
export const JOB_STATUSES = Object.freeze(['queued', 'running', 'done', 'failed', 'cancelled']);

/** 排序字段白名单：只允许这些标识符进入 ORDER BY */
const ALLOWED_SORT_FIELDS = new Set([
  'id', 'createdAt', 'created_at', 'updatedAt', 'updated_at',
  'username', 'action', 'module', 'name', 'status',
]);
/** 可导出的表白名单 */
const ALLOWED_TABLES = new Set([
  'operation_logs', 'users', 'dict_items', 'notifications', 'app_configs',
]);
/** 允许出现在 SELECT 中的列 */
const ALLOWED_COLUMNS = new Set([
  'id', 'username', 'action', 'module', 'name', 'status', 'targetId', 'targetName',
  'ipAddress', 'createdAt', 'created_at', 'updatedAt', 'updated_at', 'configKey', 'env',
]);

const SAFE_JOB_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SAFE_REQUESTER = /^[A-Za-z0-9_.@-]{1,64}$/;
const AUDIT_COLUMNS = ['id', 'action', 'username', 'module', 'ipAddress', 'createdAt'];

const ok = (data) => ({ success: true, code: ERROR_CODES.OK, data });
const fail = (code, message) => ({ success: false, code, message });
const nowIso = () => new Date().toISOString();

/** CSV 单元格：含逗号/引号/换行时用双引号包裹，内部双引号翻倍 */
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

function csvText(rows, columns) {
  const header = columns?.length ? columns : (rows[0] ? Object.keys(rows[0]) : []);
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) lines.push(header.map((h) => csvCell(row?.[h])).join(','));
  return `${lines.join('\n')}\n`;
}

/** 兼容 mysql2 的 [rows, fields] 与 pg 的 { rows } 两种返回形态 */
async function queryRows(pool, sql, values) {
  let result;
  if (typeof pool?.execute === 'function') result = await pool.execute(sql, values);
  else if (typeof pool?.query === 'function') result = await pool.query(sql, values);
  else throw new Error('pool 缺少 execute/query 方法');
  if (Array.isArray(result)) return Array.isArray(result[0]) ? result[0] : [];
  if (Array.isArray(result?.rows)) return result.rows;
  return [];
}

function sanitizeSort(value, fallback) {
  const v = String(value ?? '').replace(/[`"]/g, '');
  return ALLOWED_SORT_FIELDS.has(v) ? v : fallback;
}
function sanitizeOrder(value) {
  return String(value ?? '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
}
function sanitizeLimit(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 10000) : 1000;
}

/** 构建 audit-log 查询：固定表 + 白名单列 + 参数化过滤 */
function auditLogQuery(params) {
  const where = [];
  const values = [];
  if (params.username && SAFE_REQUESTER.test(String(params.username))) {
    where.push('username = ?'); values.push(String(params.username));
  }
  if (params.action) { where.push('action = ?'); values.push(String(params.action).slice(0, 64)); }
  if (params.from) { where.push('createdAt >= ?'); values.push(String(params.from)); }
  if (params.to) { where.push('createdAt <= ?'); values.push(String(params.to)); }
  const orderBy = sanitizeSort(params.sortBy, 'createdAt');
  const sql = `SELECT ${AUDIT_COLUMNS.join(', ')} FROM operation_logs`
    + (where.length ? ` WHERE ${where.join(' AND ')}` : '')
    + ` ORDER BY ${orderBy} ${sanitizeOrder(params.order)} LIMIT ?`;
  values.push(sanitizeLimit(params.limit));
  return { sql, values, columns: AUDIT_COLUMNS };
}

/** 构建 generic-table 查询：表名/列名/排序字段均来自白名单 */
function genericTableQuery(params) {
  const table = ALLOWED_TABLES.has(String(params.table || '')) ? String(params.table) : 'operation_logs';
  const requested = Array.isArray(params.columns) ? params.columns : [];
  const columns = requested.length
    ? [...new Set(requested.map(String).filter((c) => ALLOWED_COLUMNS.has(c)))]
    : [];
  const select = columns.length ? columns.join(', ') : '*';
  const where = [];
  const values = [];
  if (params.username && SAFE_REQUESTER.test(String(params.username))) {
    where.push('username = ?'); values.push(String(params.username));
  }
  const sql = `SELECT ${select} FROM ${table}`
    + (where.length ? ` WHERE ${where.join(' AND ')}` : '')
    + ` ORDER BY ${sanitizeSort(params.sortBy, 'id')} ${sanitizeOrder(params.order)} LIMIT ?`;
  values.push(sanitizeLimit(params.limit));
  return { sql, values, columns };
}

/**
 * 创建导出任务队列。
 * @param {{pool:object, workDir:string, logger?:object, ttlHours?:number, allowedRequesters?:string[],
 *          scopeStorage?:object, scopedPool?:object}} options
 * scopeStorage/scopedPool 可选：传入后 submit 会捕获当前请求的行级作用域快照，
 * worker 异步执行时恢复该作用域，避免"列表过滤了、导出却全量"的权限绕过（D3）。
 */
export function createExportQueue({ pool, workDir, logger, ttlHours = 24, allowedRequesters, scopeStorage, scopedPool } = {}) {
  if (!workDir) throw new Error('createExportQueue 缺少 workDir');
  if (!pool) throw new Error('createExportQueue 缺少 pool');
  const jobsDir = path.join(workDir, 'jobs');
  const filesDir = path.join(workDir, 'files');
  fs.mkdirSync(jobsDir, { recursive: true });
  fs.mkdirSync(filesDir, { recursive: true });

  const log = {
    info: (...a) => logger?.info?.(...a),
    warn: (...a) => logger?.warn?.(...a),
    error: (...a) => logger?.error?.(...a),
  };
  const ttlMs = Math.max(60_000, Number(ttlHours || 24) * 3_600_000);

  const jobFile = (id) => path.join(jobsDir, `${id}.json`);
  const resultFile = (id) => path.join(filesDir, `${id}.csv`);

  function writeJob(job) {
    const target = jobFile(job.jobId);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(job, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  }

  function readJob(id) {
    if (!SAFE_JOB_ID.test(String(id ?? ''))) return null;
    const file = jobFile(String(id));
    if (!fs.existsSync(file)) return null;
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { return null; }
  }

  function allJobs() {
    return fs.readdirSync(jobsDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        try { return JSON.parse(fs.readFileSync(path.join(jobsDir, f), 'utf8')); }
        catch { return null; }
      })
      .filter(Boolean);
  }

  function validRequester(value) {
    const v = String(value ?? '').trim();
    if (!SAFE_REQUESTER.test(v)) return false;
    if (Array.isArray(allowedRequesters) && allowedRequesters.length) return allowedRequesters.includes(v);
    return true;
  }

  /** 提交任务：仅做静态校验与落盘，实际执行由 worker 完成 */
  function submit({ type, params, requestedBy } = {}) {
    if (!SUPPORTED_TYPES.includes(String(type || ''))) {
      return fail(ERROR_CODES.BAD_REQUEST, `不支持的导出类型：${String(type || '(空)')}`);
    }
    if (!validRequester(requestedBy)) {
      return fail(ERROR_CODES.BAD_REQUEST, 'requestedBy 不在允许范围内');
    }
    const safeParams = { ...(params && typeof params === 'object' ? params : {}) };
    // 排序字段非法直接在提交期拒绝，不把注入风险留给 worker
    if (safeParams.sortBy !== undefined && !ALLOWED_SORT_FIELDS.has(String(safeParams.sortBy).replace(/[`"]/g, ''))) {
      return fail(ERROR_CODES.BAD_REQUEST, `排序字段不在允许列表：${String(safeParams.sortBy)}`);
    }
    if (safeParams.order !== undefined && !/^(asc|desc)$/i.test(String(safeParams.order))) {
      return fail(ERROR_CODES.BAD_REQUEST, '排序方向仅支持 asc / desc');
    }
    const jobId = crypto.randomUUID();
    // 捕获提交时的行级作用域快照（只存编码与 admin 标记，随任务落盘供 worker 恢复）
    const liveScope = scopeStorage?.getStore?.();
    const scopeSnapshot = liveScope
      ? { codes: liveScope.codes || [], admin: !!liveScope.admin }
      : null;
    const job = {
      jobId,
      type: String(type),
      params: safeParams,
      requestedBy: String(requestedBy).trim(),
      scopeSnapshot,
      status: 'queued',
      progress: 0,
      error: null,
      createdAt: nowIso(),
      finishedAt: null,
      downloadPath: null,
    };
    writeJob(job);
    log.info(`[export-queue] 已提交 ${jobId} type=${job.type}`);
    return ok({ jobId, status: 'queued' });
  }

  function getJob(id) {
    const job = readJob(id);
    return job ? ok(job) : fail(ERROR_CODES.NOT_FOUND, '任务不存在');
  }

  function listJobs({ status, requestedBy, limit = 50 } = {}) {
    if (status !== undefined && !JOB_STATUSES.includes(String(status))) {
      return fail(ERROR_CODES.BAD_REQUEST, `非法任务状态：${String(status)}`);
    }
    if (requestedBy !== undefined && !validRequester(requestedBy)) {
      return fail(ERROR_CODES.BAD_REQUEST, 'requestedBy 不在允许范围内');
    }
    const max = Number.isFinite(Number(limit)) ? Math.max(1, Math.min(Math.floor(Number(limit)), 200)) : 50;
    const jobs = allJobs()
      .filter((j) => (status === undefined || j.status === status)
        && (requestedBy === undefined || j.requestedBy === String(requestedBy).trim()))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, max);
    return ok(jobs);
  }

  function cancel(id) {
    const job = readJob(id);
    if (!job) return fail(ERROR_CODES.NOT_FOUND, '任务不存在');
    if (['done', 'failed', 'cancelled'].includes(job.status)) {
      return fail(ERROR_CODES.CONFLICT, `任务当前状态为 ${job.status}，不可取消`);
    }
    job.status = 'cancelled';
    job.finishedAt = nowIso();
    writeJob(job);
    return ok(job);
  }

  /** 处理一个 queued 任务；没有可处理任务时 data 为 null */
  async function runWorkerOnce() {
    const next = allJobs()
      .filter((j) => j.status === 'queued')
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
    if (!next) return ok(null);

    const job = readJob(next.jobId);
    if (!job || job.status !== 'queued') return ok(null);
    job.status = 'running';
    job.progress = 10;
    writeJob(job);

    try {
      const { sql, values, columns } = job.type === 'audit-log'
        ? auditLogQuery(job.params || {})
        : genericTableQuery(job.params || {});
      // 恢复提交时的作用域执行查询：worker 异步脱离请求上下文，必须显式回放
      const usePool = scopeStorage && scopedPool && job.scopeSnapshot ? scopedPool : pool;
      const run = () => queryRows(usePool, sql, values);
      const rows = scopeStorage && job.scopeSnapshot
        ? await scopeStorage.run(job.scopeSnapshot, run)
        : await run();
      const content = csvText(rows, columns);
      fs.writeFileSync(resultFile(job.jobId), content, 'utf8');

      // 运行期间被 cancel 的任务不覆盖为 done
      const current = readJob(job.jobId);
      if (!current || current.status === 'cancelled') return ok(current);
      current.status = 'done';
      current.progress = 100;
      current.error = null;
      current.finishedAt = nowIso();
      current.downloadPath = `files/${job.jobId}.csv`;
      current.rows = Array.isArray(rows) ? rows.length : 0;
      writeJob(current);
      log.info(`[export-queue] 完成 ${job.jobId} 共 ${current.rows} 行`);
      return ok(current);
    } catch (e) {
      const current = readJob(job.jobId) || job;
      current.status = 'failed';
      current.error = String(e?.message || e).slice(0, 500);
      current.finishedAt = nowIso();
      writeJob(current);
      log.error(`[export-queue] 失败 ${job.jobId}: ${current.error}`);
      return ok(current);
    }
  }

  /** 后台轮询；返回停止函数，定时器 unref 不阻止进程退出 */
  function startWorker(intervalMs = 1000) {
    const ms = Math.max(100, Number(intervalMs) || 1000);
    const timer = setInterval(() => {
      runWorkerOnce().catch((e) => log.error(`[export-queue] worker 异常: ${e?.message || e}`));
    }, ms);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  /** 清理过期任务 JSON 与结果文件 */
  function cleanupExpired() {
    let removed = 0;
    for (const job of allJobs()) {
      const anchor = job.finishedAt || job.createdAt;
      const t = Date.parse(anchor);
      if (!Number.isFinite(t) || Date.now() - t <= ttlMs) continue;
      try { fs.rmSync(jobFile(job.jobId), { force: true }); } catch { /* ignore */ }
      try { fs.rmSync(resultFile(job.jobId), { force: true }); } catch { /* ignore */ }
      removed += 1;
    }
    return ok({ removed });
  }

  return { submit, getJob, listJobs, cancel, runWorkerOnce, startWorker, cleanupExpired };
}

export default createExportQueue;
