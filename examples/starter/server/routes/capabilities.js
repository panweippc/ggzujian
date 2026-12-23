/**
 * 新增能力统一路由（受全局 requireAuth 保护；归档/回滚/快照管理额外要求管理员）
 *
 * 覆盖：操作快照回放(6)、根因归因(7)、审计归档(15)、接口文档(16 由 gateway-ext 提供)、
 *       自检报告数据(19)、配置审计回滚(20)、审计链看板(21)、方言查询(17)、异步导出(23)。
 */
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { adminOnly, isAdmin } from '../middleware/role.js';

function ok(res, data, status = 200) {
  res.status(status).json({ success: true, code: 0, data });
}

function fail(res, err, status = 500) {
  const code = Number.isInteger(err?.code) && err.code > 0 && err.code < 600 ? err.code : status;
  res.status(status).json({ success: false, code, message: err?.message || '操作失败' });
}

function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      fail(res, err, err?.status || 500);
    }
  };
}

/** 只透传 body 中显式出现的布尔字段，避免 undefined 被强制成 false 而触发真实归档 */
function pickBool(body, key) {
  return Object.prototype.hasOwnProperty.call(body || {}, key) ? Boolean(body[key]) : undefined;
}

/**
 * IDOR 防护：导出任务按提交者归属隔离。管理员可访问全部；其他用户仅能访问自己提交的。
 * getJob 返回统一响应体 { success, data }，真实任务在 data 里。
 */
function assertJobOwner(req, jobResult) {
  if (!jobResult?.success || !jobResult?.data) return { error: '任务不存在', status: 404 };
  if (isAdmin(req)) return { job: jobResult.data };
  const owner = String(jobResult.data.requestedBy || '').trim();
  const me = String(req.user?.name || req.user?.username || '').trim();
  if (owner && owner === me) return { job: jobResult.data };
  return { error: '无权访问此导出任务', status: 403 };
}

export default function createCapabilitiesRouter(services = {}) {
  const {
    auditSnapshot, rootCause, archive, configAudit, exportQueue, workDir, auditRetention,
    createRootCauseService,
  } = services;
  const router = Router();

  // ---------- 6：高危操作快照与回放 ----------
  router.post('/cap/snapshots', adminOnly, handle(async (req, res) => {
    ok(res, await auditSnapshot.capture(req.body || {}), 201);
  }));

  router.get('/cap/snapshots', handle(async (req, res) => {
    const { page, pageSize, user, action, resource, from, to } = req.query;
    ok(res, await auditSnapshot.list({ page, pageSize, user, action, resource, from, to }));
  }));

  router.get('/cap/snapshots/:id/replay', handle(async (req, res) => {
    ok(res, await auditSnapshot.replay(req.params.id));
  }));

  router.get('/cap/snapshots/:id', handle(async (req, res) => {
    ok(res, await auditSnapshot.getById(req.params.id));
  }));

  // ---------- 7：根因归因 ----------
  // 前端可把自检面板当前结果一并传入，作为第三个信号源（否则用服务端注入的 provider）
  router.post('/cap/root-cause', adminOnly, handle(async (req, res) => {
    const { symptom, windowMinutes, limit, checkResults } = req.body || {};
    const svc = Array.isArray(checkResults) && checkResults.length && createRootCauseService
      ? createRootCauseService({ ...(services.rootCauseDeps || {}), checkProvider: async () => checkResults })
      : rootCause;
    ok(res, await svc.diagnose({ symptom, windowMinutes, limit }));
  }));

  // ---------- 15：审计日志冷热分层归档 ----------
  router.get('/cap/archive', adminOnly, handle(async (req, res) => {
    ok(res, archive.listArchives());
  }));

  router.post('/cap/archive', adminOnly, handle(async (req, res) => {
    const body = req.body || {};
    const opts = { beforeDate: body.beforeDate, table: body.table };
    const dryRun = pickBool(body, 'dryRun');
    const purge = pickBool(body, 'purge');
    if (dryRun !== undefined) opts.dryRun = dryRun;
    if (purge !== undefined) opts.purge = purge;
    ok(res, await archive.archive(opts));
  }));

  router.get('/cap/archive/query', adminOnly, handle(async (req, res) => {
    const { from, to, keyword, limit } = req.query;
    ok(res, archive.queryArchive({ from, to, keyword, limit }));
  }));

  // ---------- 审计留存策略（等保三级 ≥180 天）----------
  router.get('/cap/audit-retention', adminOnly, handle(async (req, res) => {
    ok(res, auditRetention.status());
  }));

  router.post('/cap/audit-retention/run', adminOnly, handle(async (req, res) => {
    const dryRun = pickBool(req.body || {}, 'dryRun') ?? false;
    ok(res, await auditRetention.runOnce({ dryRun }));
  }));

  // ---------- 20：配置变更审计与回滚 ----------
  router.get('/cap/config-audit', adminOnly, handle(async (req, res) => {
    ok(res, await configAudit.history({ key: req.query.key, limit: req.query.limit }));
  }));

  router.post('/cap/config-audit/rollback', adminOnly, handle(async (req, res) => {
    const { auditId, operator } = req.body || {};
    if (!auditId) return fail(res, new Error('缺少 auditId'), 400);
    ok(res, await configAudit.rollback({ auditId, operator: operator || req.user?.name || '匿名' }));
  }));

  // ---------- 17：SQL 方言能力查询 ----------
  router.get('/cap/dialects', handle(async (_req, res) => {
    ok(res, { supported: services.supportedDrivers ? services.supportedDrivers() : ['mysql', 'postgres'] });
  }));

  // ---------- 23：异步导出任务中心 ----------
  router.post('/cap/exports', handle(async (req, res) => {
    const { type, params } = req.body || {};
    const requestedBy = req.user?.name || req.user?.username || req.body?.requestedBy;
    ok(res, await exportQueue.submit({ type, params, requestedBy }), 201);
  }));

  router.get('/cap/exports', handle(async (req, res) => {
    const { status, limit } = req.query;
    const requestedBy = req.user?.name || req.user?.username;
    ok(res, await exportQueue.listJobs({ status, requestedBy, limit }));
  }));

  router.get('/cap/exports/:id/download', handle(async (req, res) => {
    const result = await exportQueue.getJob(req.params.id);
    const owned = assertJobOwner(req, result);
    if (owned.error) return fail(res, new Error(owned.error), owned.status);
    const rel = owned.job.downloadPath;
    if (!rel) return fail(res, new Error('任务尚无导出文件'), 404);
    const abs = path.resolve(workDir, rel);
    if (!abs.startsWith(path.resolve(workDir) + path.sep)) return fail(res, new Error('非法下载路径'), 400);
    if (!fs.existsSync(abs)) return fail(res, new Error('导出文件不存在'), 404);
    res.download(abs, path.basename(abs));
  }));

  router.get('/cap/exports/:id', handle(async (req, res) => {
    const result = await exportQueue.getJob(req.params.id);
    const owned = assertJobOwner(req, result);
    if (owned.error) return fail(res, new Error(owned.error), owned.status);
    ok(res, result); // 保持原响应结构（data 为 getJob 结果），仅前置归属校验
  }));

  router.post('/cap/exports/:id/cancel', handle(async (req, res) => {
    const result = await exportQueue.getJob(req.params.id);
    const owned = assertJobOwner(req, result);
    if (owned.error) return fail(res, new Error(owned.error), owned.status);
    ok(res, await exportQueue.cancel(req.params.id));
  }));

  // ---------- 接口对接预留：出站外部 API 连通性探测 ----------
  router.get('/cap/external/config', handle(async (_req, res) => {
    ok(res, {
      ...(services.externalClient?.config || { timeoutMs: 10000, retry: 0, maxRetry: 5 }),
      authTypes: ['none', 'bearer', 'apiKey', 'hmac'],
    });
  }));

  router.post('/cap/external/probe', adminOnly, handle(async (req, res) => {
    const client = services.externalClient;
    if (!client) return fail(res, new Error('外部 API 客户端未注入'), 503);
    const { name, baseUrl, path, method, headers, auth, timeoutMs } = req.body || {};
    if (!baseUrl) return fail(res, new Error('缺少 baseUrl'), 400);
    ok(res, await client.probe({
      name: name || 'probe', baseUrl, path, method, headers, auth, timeoutMs,
      traceId: req.traceId, operator: req.user?.name || req.user?.username || '匿名',
    }));
  }));

  return router;
}
