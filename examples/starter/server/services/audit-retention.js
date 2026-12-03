/**
 * 审计日志留存策略执行器（零外部依赖）
 *
 * 等保 2.0 三级要求「审计记录留存不少于 180 天」。本服务不重复实现归档逻辑，
 * 而是定时调用 audit-archive：先写 gzip + sha256 manifest，成功后才从主表删除。
 * 归档文件与 manifest 长期保留，仍可通过 /api/cap/archive/query 检索。
 *
 * 配置（见 .env.example）：
 *   AUDIT_RETENTION_DAYS=180         到期天数（归档前保留在主表的天数）
 *   AUDIT_RETENTION_ENABLED=true     是否启用定时执行（默认 true）
 *   AUDIT_RETENTION_INTERVAL_MS      执行周期，默认 24h；测试可缩短
 *
 * 注意：operation_logs 主表当前无删除策略（天然满足 180 天），本服务只处理
 * audit_snapshots 的冷热分层；两者均在 status() 中如实说明覆盖范围。
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_RETENTION_DAYS = 180;
const DEFAULT_INTERVAL_MS = DAY_MS;
const DEFAULT_TABLE = 'audit_snapshots';

function serviceError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** MySQL DATETIME 兼容的 UTC 截止字符串（archive 用 created_at < ? 比较） */
export function cutoffOf(days, now = new Date()) {
  const n = Number(days) > 0 ? Number(days) : DEFAULT_RETENTION_DAYS;
  return new Date(now.getTime() - n * DAY_MS).toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * @param {object} options
 * @param {object} options.auditArchiveService  createArchiveService() 实例（需 archive()）
 * @param {number} [options.retentionDays]      保留天数，默认 180
 * @param {number} [options.intervalMs]         定时周期，默认 24h
 * @param {string} [options.table]              归档表名，默认 audit_snapshots
 * @param {boolean} [options.enabled]           是否启用定时执行，默认 true
 * @param {object} [options.logger]
 */
export function createAuditRetentionService({
  auditArchiveService, logger,
  retentionDays = DEFAULT_RETENTION_DAYS,
  intervalMs = DEFAULT_INTERVAL_MS,
  table = DEFAULT_TABLE,
  enabled = true,
} = {}) {
  const log = logger || console;
  const days = Number(retentionDays) > 0 ? Math.trunc(Number(retentionDays)) : DEFAULT_RETENTION_DAYS;
  const period = Number(intervalMs) > 0 ? Math.trunc(Number(intervalMs)) : DEFAULT_INTERVAL_MS;
  const targetTable = /^[A-Za-z_][A-Za-z0-9_]*$/.test(String(table)) ? table : DEFAULT_TABLE;
  let timer = null;
  let inFlight = false;
  let lastRun = null;

  function status() {
    return {
      retentionDays: days,
      table: targetTable,
      enabled: Boolean(enabled),
      scheduled: Boolean(timer),
      inFlight,
      intervalMs: period,
      cutoff: cutoffOf(days),
      lastRun,
      scope: 'audit_snapshots 超期记录 gzip 归档后从主表删除；归档文件与 manifest 长期保留；operation_logs 主表无删除策略',
    };
  }

  /**
   * 立即执行一轮归档。dryRun=true 只统计不写文件不删数据。
   * @returns {object} {dryRun, retentionDays, beforeDate, count, purged, file, ...}
   */
  async function runOnce({ dryRun = false } = {}) {
    if (!auditArchiveService?.archive) throw serviceError(500, 'audit-retention: 需要 auditArchiveService.archive');
    if (inFlight) throw serviceError(409, 'audit-retention: 上一轮仍在执行');
    inFlight = true;
    const startedAt = new Date().toISOString();
    const beforeDate = cutoffOf(days);
    try {
      const result = await auditArchiveService.archive({
        beforeDate, dryRun: Boolean(dryRun), purge: !dryRun, table: targetTable,
      });
      lastRun = {
        startedAt,
        finishedAt: new Date().toISOString(),
        beforeDate,
        dryRun: Boolean(dryRun),
        rows: result.count ?? 0,
        purged: result.purged ?? 0,
        file: result.file || null,
        error: null,
      };
      log.info?.('[audit-retention] 执行完成', lastRun);
      return { ...result, retentionDays: days, beforeDate };
    } catch (e) {
      lastRun = {
        startedAt,
        finishedAt: new Date().toISOString(),
        beforeDate,
        dryRun: Boolean(dryRun),
        rows: 0,
        purged: 0,
        file: null,
        error: e?.message || String(e),
      };
      log.error?.('[audit-retention] 执行失败', lastRun);
      throw e;
    } finally {
      inFlight = false;
    }
  }

  /** 启动定时器（unref，不阻止进程退出）；返回是否新启动 */
  function start() {
    if (!enabled || timer) return false;
    timer = setInterval(() => {
      runOnce().catch(() => { /* 定时执行失败已记入 lastRun，不影响进程 */ });
    }, period);
    timer.unref?.();
    log.info?.('[audit-retention] 定时归档已启动', { retentionDays: days, intervalMs: period, table: targetTable });
    return true;
  }

  /** 停止定时器；返回是否确实停止 */
  function stop() {
    if (!timer) return false;
    clearInterval(timer);
    timer = null;
    return true;
  }

  return { status, runOnce, start, stop };
}

export default { createAuditRetentionService, cutoffOf };
