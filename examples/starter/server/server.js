/**
 * 新项目后端接线示例 —— 展示 @panweippc/auth-kit 全部能力
 * 复制后只需改：.env 填自己的值、findUserByUsername 按自己的表写、业务路由往下加
 */
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createSecurity, createCaptcha, createRequireAuth,
  createAudit, createSecurityAlert,
  verifyPassword, validatePassword, pwdFingerprint, buildLoginPayload,
  hashPassword
} from '@panweippc/auth-kit';
import systemRouter from './routes/system.js';
import commonRouter from './routes/common.js';
import fileRouter from './routes/files.js';
import messageRouter from './routes/messages.js';
import notificationRulesRouter from './routes/notification-rules.js';
import baseDataRouter from './routes/base-data.js';
import recycleRouter, { purgeExpired } from './routes/recycle.js';
import auditExtRouter from './routes/audit-ext.js';
import gatewayExtRouter, { apiDocsHandler, createOpenRouter } from './routes/gateway-ext.js';
import enterpriseRouter, { setResumableUploadService } from './routes/enterprise.js';
import { createResumableUploadService } from './services/resumable-upload.js';
import platformRouter from './routes/platform.js';
import platformOpsRouter from './routes/platform-ops.js';
import screenRouter from './routes/screen.js';
import { createScreenPushScheduler } from './services/screen-push.js';
import excelRouter from './routes/excel.js';
import dataExportRouter from './routes/data-export.js';
import { createModulesRouter } from './routes/modules-data.js';
import signatureRouter from './routes/signature.js';
import { createSecurityCheckRouter } from './routes/security-check.js';
import { createSseRouter } from './routes/sse.js';
import { sseBus } from './services/sse-bus.js';
import {
  traceMiddleware, auditContextMiddleware, timingMiddleware, createRateLimiters, createLoginLimiter,
  maintenanceMiddleware, versionHeaderMiddleware,
} from './middleware/gateway.js';
import { idempotencyMiddleware } from './middleware/idempotency.js';
import { writeAudit } from './middleware/audit.js';
import { autoAuditMiddleware } from './middleware/auto-audit.js';
import { responseShapeMiddleware, apiNotFound, apiErrorHandler } from './middleware/response-shape.js';
import { createDataSource } from './services/datasource.js';
import { prepareDatabase } from './services/db-compat-check.js';
import { createLogger, installConsoleCapture, startAutoRotation, traceContextMiddleware } from './services/logger.js';
import { createTokenRefreshService } from './services/token-refresh.js';
import {
  registerSession, createSessionGuard, kickSession, clearUserSessions, purgeStaleSessions
} from './services/session-registry.js';
import {
  ensurePasswordPolicySchema, getPasswordStatus, createPasswordPolicyGuard, markPasswordChangeRequired
} from './services/password-policy.js';
// 等保三级：IP 维度自动阻断（防同 IP 跨账号喷洒，与账号锁定互补）
import { createIntrusionGuard } from './services/intrusion-guard.js';
// 新增能力（快照/根因/归档/配置回滚/异步导出/方言）
import createCapabilitiesRouter from './routes/capabilities.js';
import { createAuditSnapshotService } from './services/audit-snapshot.js';
import { createRootCauseService } from './services/root-cause.js';
import { createArchiveService } from './services/audit-archive.js';
import { createAuditRetentionService } from './services/audit-retention.js';
import { createConfigAudit } from './services/config-audit.js';
import { createExportQueue } from './services/export-queue.js';
import { supportedDrivers } from './services/dialect-ddl.js';
import { setRuntimeConfig } from './services/runtime-config.js';
// 接口对接预留：统一出站外部 API 客户端 + Webhook 双向底座
import { createExternalClient } from './services/external-client.js';
import { createWebhookInboundRouter } from './services/webhook-dispatcher.js';
import { createSecrets } from './services/platform.js';
import { createReadinessService } from './services/readiness.js';
// 组织作用域：数据权限 / 按辖区分发的公共基座（fail-closed）
import { createOrgScopeService } from './services/org-scope.js';
import { createOrgRouter } from './routes/org.js';
import { wrapPoolWithScope, scopeStorage } from './services/scope-query.js';

// ⭐ 日志底座：先接管 console（此后所有 console.* 自动落 logs/app.log），再启动目录级轮转。
// 新增菜单/路由无论用 logger 还是 console，日志都会写进 logs/ 并被自动轮转，无需再改这里。
installConsoleCapture();
const logRotation = startAutoRotation();
const log = createLogger('app');
log.info('[boot] logger 已接管 console，日志目录轮转已启动');

// 统一数据接入层：业务通过 dataSource.query/execute/transaction 访问数据，屏蔽底层驱动差异。
// 启动前自动识别真实数据库（DB_DRIVER=auto / 留空时）并跑方言冒烟自检，把"上线才报错"提前到启动期。
// app.locals.pool 指向原生连接池，保持已有路由（req.app.locals.pool.execute）零改动兼容。
const { dataSource, driver: resolvedDriver } = await prepareDatabase(createDataSource);
const pool = dataSource.raw;
console.log(`[datasource] driver=${resolvedDriver}${dataSource.__placeholder ? ' (预留适配器，尚未接入真实驱动)' : ''}`);
// 密码生命周期策略：幂等补列/建历史表（老库升级免手工迁移）
await ensurePasswordPolicySchema(pool, console);

// ① JWT
const { signToken, verifyToken, secret: jwtSecret } = createSecurity({
  secret: process.env.JWT_SECRET,
  previousSecret: process.env.JWT_SECRET_PREVIOUS,
  expires: process.env.JWT_EXPIRES || '12h'
});
// Refresh Token：独立 REFRESH_SECRET（未配置时回退 JWT_SECRET 并告警），签发的新 access token 用同一把 JWT 密钥
// 刷新时把 refresh token 里的会话 id 透传到新 access token（旧逻辑丢自定义字段，会导致会话校验断裂）
const buildPayloadWithSid = (user, decoded) => {
  const payload = buildLoginPayload(user);
  return decoded?.sid ? { ...payload, sid: decoded.sid } : payload;
};
const tokenRefresh = createTokenRefreshService({ pool, accessSecret: jwtSecret, buildPayload: buildPayloadWithSid });
// ② 验证码
const captcha = createCaptcha({ ttl: 5 * 60 * 1000 });
// ③ 操作日志（列名与默认一致，无需 columns；不同则传 columns 映射）
const audit = createAudit({ table: 'operation_logs' });
// ④ 安全告警（logDir 必须显式传）
const alert = createSecurityAlert({
  logDir: path.join(process.cwd(), 'logs'),
  webhookUrl: process.env.ALERT_WEBHOOK_URL
});
// ⑤ 鉴权中间件
const { requireAuth } = createRequireAuth({
  verifyToken,
  publicPaths: [
    { method: 'POST', path: '/login' },
    { method: 'GET', path: '/captcha' },
    { method: 'GET', path: '/health' },
    { method: 'GET', path: '/ready' },
    { method: 'GET', path: '/weather' }
  ],
  findUserByUsername: async (username) => {
    const [rows] = await pool.execute('SELECT password, token_version FROM users WHERE username = ?', [username]);
    const u = rows[0];
    if (!u) return null;
    return { pwdFingerprint: pwdFingerprint(u.password), tokenVersion: u.token_version || 0 };
  }
});

const app = express();
// 需要行级过滤的业务表白名单（这些表必须有 orgId 列）；项目建业务表后在此登记
const ORG_SCOPED_TABLES = String(process.env.ORG_SCOPED_TABLES || 'scope_demo_records,notifications')
  .split(',').map((s) => s.trim()).filter(Boolean);
app.locals.orgScopedTables = ORG_SCOPED_TABLES;
// 供路由模块共享数据库连接池（qygl 约定：req.app.locals.pool）
// 包装为作用域连接池：命中白名单的查询自动注入 org_id IN(可见组织)，业务接口零改动
app.locals.pool = wrapPoolWithScope(pool, { tables: ORG_SCOPED_TABLES, logger: log });
app.locals.alert = alert; // 供网关慢接口告警 / 消息中心复用
app.locals.sessionOps = { kickSession, clearUserSessions }; // 供会话管理 / 改密清会话复用

// —— 新增能力服务（单例；auto-audit 从 locals 取快照服务，无需逐路由埋点）——
const auditSnapshot = createAuditSnapshotService({ pool, logger: log });
const configAudit = createConfigAudit({
  pool, logger: log,
  apply: ({ key, value, operator }) => setRuntimeConfig(pool, key, value, operator),
});
// 根因归因的四路信号源均可注入；自检结果由前端把面板当前值传入（服务端默认空数组）
const rootCauseDeps = {
  logger: log,
  logProvider: async ({ limit = 100 } = {}) => {
    const [rows] = await pool.query(
      'SELECT id, level, message, errorCode, createdAt FROM operation_logs ORDER BY id DESC LIMIT ?',
      [Number(limit) || 100]
    );
    return rows;
  },
  checkProvider: async () => [],
  deployProvider: async () => configAudit.history({ limit: 20 }),
};
const rootCause = createRootCauseService(rootCauseDeps);
const archive = createArchiveService({
  pool, logger: log,
  archiveDir: path.join(process.cwd(), 'backups', 'archives'),
});
const exportQueue = createExportQueue({
  pool, logger: log,
  workDir: path.join(process.cwd(), 'data', 'export-queue'),
  // 导出继承行级作用域；app.locals.pool 已是包装后的作用域连接池
  scopeStorage, scopedPool: app.locals.pool,
});
// 出站外部 API 统一客户端：超时/重试/鉴权/审计留痕口径一致
const externalClient = createExternalClient({ pool, logger: log });
app.locals.externalClient = externalClient;
// 审计留存：复用归档服务，定时把超过保留期的快照 gzip 归档后再从主表删除（等保三级 ≥180 天）
// 组织作用域服务：req.orgScope 在鉴权后注入；未绑定组织时可见集合为空（fail-closed）
const orgScope = createOrgScopeService({ pool, logger: log });
app.locals.orgScope = orgScope;
const auditRetention = createAuditRetentionService({
  auditArchiveService: archive, logger: log,
  retentionDays: Number(process.env.AUDIT_RETENTION_DAYS) || 180,
  intervalMs: Number(process.env.AUDIT_RETENTION_INTERVAL_MS) || 24 * 60 * 60 * 1000,
  enabled: process.env.AUDIT_RETENTION_ENABLED !== 'false',
});
auditRetention.start();
app.locals.auditRetention = auditRetention;
app.locals.auditSnapshot = auditSnapshot;
exportQueue.startWorker(5000);
exportQueue.cleanupExpired();
// ⭐ 统一网关（底座第3部分）：CORS → TraceID → 限流 → 计时 → 审计上下文 → body 解析
// 暴露 X-Request-Id 给前端，便于全链路检索
// CORS：Bearer token 认证不依赖 Cookie，CSRF 不适用；但仍收敛 origin，避免任意站点读取响应。
// 配置 CORS_ORIGINS（逗号分隔）启用白名单；未配置时开发保持 *，生产启动告警。
const CORS_ORIGINS = String(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (!CORS_ORIGINS.length && process.env.NODE_ENV === 'production') {
  console.warn('[security] 生产环境未配置 CORS_ORIGINS，当前为 *（Bearer 认证不受 CSRF 影响，但建议收敛来源）');
}
app.use(cors({
  origin: CORS_ORIGINS.length ? (o, cb) => cb(null, CORS_ORIGINS.includes(o) ? o : false) : '*',
  exposedHeaders: ['X-Request-Id', 'Retry-After', 'X-API-Version'],
}));
// 安全响应头（helmet）：默认 CSP 会阻止前端内联脚本/样式，本项目由前端自行管控，故关闭 CSP；
// 其余 X-Content-Type-Options / X-Frame-Options / HSTS / Referrer-Policy 等按默认启用。
app.use(helmet({ contentSecurityPolicy: false }));
app.use(traceMiddleware);
app.use(traceContextMiddleware); // 把 traceId 注入日志异步上下文，同链路日志自动带 ID
app.use(responseShapeMiddleware()); // 统一响应结构：所有 { success } 自动补 code
app.use(versionHeaderMiddleware());
app.use(maintenanceMiddleware());
app.use(createRateLimiters());
app.use(timingMiddleware((rec) => {
  // 慢接口告警：走现有安全告警通道（有 webhook 就推，没有只落日志文件）
  alert.writeSecurityAlert({
    level: 'WARN', type: 'slow_request',
    detail: `${rec.method} ${rec.path} 耗时 ${rec.ms}ms (阈值 ${process.env.SLOW_REQUEST_MS || 800}ms)`,
    ip: rec.ip, traceId: rec.traceId,
  });
}));
// verify 保存原始 body：Webhook 入站需按原始字节验签（解析后的 body 序列化可能与原文不同）
app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); },
}));
app.use(idempotencyMiddleware());
app.use(auditContextMiddleware);
// ⭐ 全留痕（方案A）：网关层自动记录所有写操作，路由无需手动埋点。
// 放在 auditContextMiddleware 之后以确保能采集请求/响应；显式 writeAudit 的请求会自动去重。
app.use(autoAuditMiddleware());
// 静态托管上传的文件（头像 + 统一文件服务）
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

// —— 公开接口 ——
app.get('/api/captcha', (req, res) => {
  const { token, svg } = captcha.generate();
  res.json({ success: true, data: { token, svg } });
});

// 存活/健康探针：真实探测 DB，不再硬编码 ok（底座不能给二次开发者假健康信号）
app.get('/api/health', async (req, res) => {
  let db = 'down';
  try { await pool.query('SELECT 1'); db = 'up'; } catch { /* 探测失败保持 down */ }
  res.status(db === 'up' ? 200 : 503).json({
    status: db === 'up' ? 'ok' : 'degraded', db,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// 就绪探针：检查 DB 与关键配置，异常返回 503（供 K8s readiness / 发布灰度使用）
const readiness = createReadinessService({ pool, logger: log });
app.get('/api/ready', readiness.handler);

// 天气代理：登录页直连国外 API 常被墙，改由服务端转发（Node 18+ 原生 fetch）
app.get('/api/weather', async (req, res) => {
  const lat = process.env.WEATHER_LAT || '40.8424';
  const lon = process.env.WEATHER_LON || '111.7490';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=Asia%2FShanghai`;
  try {
    const resp = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!resp.ok) throw new Error('upstream ' + resp.status);
    const json = await resp.json();
    const cur = json?.current;
    if (!cur) throw new Error('no current');
    res.json({ success: true, data: { temp: Math.round(cur.temperature_2m), code: cur.weather_code } });
  } catch (e) {
    res.json({ success: false, message: 'weather unavailable', data: null });
  }
});

// ===== 登录失败锁定（内存计数，防暴力破解）=====
// 生产环境建议换成 Redis；骨架用内存演示，重启清零。
const LOGIN_MAX_FAILS = +(process.env.LOGIN_MAX_FAILS || 5);
const LOGIN_LOCK_MS = +(process.env.LOGIN_LOCK_MS || 15 * 60 * 1000);
const loginFails = new Map(); // key: username|ip → { count, firstAt, lockedUntil }
const failKey = (u, ip) => `${u}|${ip}`;
const cleanFails = () => { const now = Date.now(); for (const [k, v] of loginFails) if (v.lockedUntil && v.lockedUntil < now && now - v.firstAt > LOGIN_LOCK_MS * 2) loginFails.delete(k); };
setInterval(cleanFails, 60_000).unref?.();

// 等保三级：IP 维度自动阻断——同 IP 跨账号喷洒时账号锁定统计不到，需独立按 IP 累计并自动封锁
const intrusionGuard = createIntrusionGuard({
  onBlock(ip, info) {
    alert.writeSecurityAlert({
      level: 'HIGH', type: 'ip_auto_blocked', ip,
      detail: `${info.reason}；自动阻断至 ${new Date(info.until).toISOString()}`,
    });
  },
});
setInterval(() => intrusionGuard.sweep(), 60_000).unref?.();
app.locals.intrusionGuard = intrusionGuard; // 供监控/自检读取 stats（不含 IP 明细）

app.post('/api/login', createLoginLimiter(), async (req, res) => {
  const { username, password, captcha: code, captchaToken } = req.body;
  // 等保三级：处于自动阻断期的 IP 直接拒绝，连验证码都不校验（快速失败）
  if (intrusionGuard.isBlocked(req.ip)) {
    alert.writeSecurityAlert({ level: 'HIGH', type: 'ip_blocked_attempt', ip: req.ip });
    return res.status(423).json({ success: false, blocked: true, message: '来源地址存在异常认证行为，已被临时阻断，请稍后重试' });
  }
  const c = captcha.verify(captchaToken, code);
  if (c === 'expired') return res.status(401).json({ success: false, message: '验证码已过期' });
  if (c === 'wrong') return res.status(401).json({ success: false, message: '验证码错误' });

  // 锁定检查
  const key = failKey(username, req.ip);
  const st = loginFails.get(key);
  if (st?.lockedUntil && Date.now() < st.lockedUntil) {
    const mins = Math.ceil((st.lockedUntil - Date.now()) / 60000);
    alert.writeSecurityAlert({ level: 'HIGH', type: 'login_locked', username, ip: req.ip });
    return res.status(423).json({ success: false, locked: true, retryAfterMin: mins, message: `账号已锁定，请 ${mins} 分钟后重试` });
  }

  const [rows] = await pool.execute('SELECT * FROM users WHERE username = ?', [username]);
  const user = rows[0];
  if (!user || !verifyPassword(password, user.password)) {
    const rec = loginFails.get(key) || { count: 0, firstAt: Date.now(), lockedUntil: 0 };
    rec.count += 1;
    if (rec.count >= LOGIN_MAX_FAILS) {
      rec.lockedUntil = Date.now() + LOGIN_LOCK_MS;
      alert.writeSecurityAlert({ level: 'HIGH', type: 'login_brute_force', username, ip: req.ip, detail: `连续 ${rec.count} 次登录失败，账号已锁定 ${LOGIN_LOCK_MS / 60000} 分钟` });
    } else {
      alert.writeSecurityAlert({ level: 'WARN', type: 'login_fail', username, ip: req.ip });
    }
    loginFails.set(key, rec);
    // 等保三级：同 IP 跨账号喷洒检测（账号锁定只统计同一 username|ip，轮换账号时漏检）
    const ipVerdict = intrusionGuard.recordFailure(req.ip, `username=${username}`);
    const left = Math.max(0, LOGIN_MAX_FAILS - rec.count);
    return res.status(401).json({ success: false, message: '账号或密码错误', remaining: left, locked: left === 0, ipBlocked: !!ipVerdict.blocked });
  }
  loginFails.delete(key); // 登录成功清除账号失败记录
  intrusionGuard.recordSuccess(req.ip); // 等保三级：认证成功清除该 IP 累计，避免正常用户误封
  // 登记在线会话，sid 写进 token：支持单个会话精确踢下线（不影响同账号其它设备）
  const sid = await registerSession(pool, {
    username: user.username,
    tokenVersion: user.token_version || 0,
    ip: req.ip,
    userAgent: req.get('user-agent') || ''
  });
  const token = signToken({
    ...buildLoginPayload({
      id: user.id, username: user.username, password: user.password,
      roleName: user.role, tokenVersion: user.token_version || 0
    }),
    ...(sid ? { sid } : {})
  });
  // 登录时补签刷新令牌，前端 401 拦截器可据此静默续期（sid 随刷新链透传）
  const refreshToken = tokenRefresh.signRefreshToken(user, sid ? { sid } : {});
  await writeAudit(pool, req, {
    userId: user.id, username: user.username, action: 'login', module: 'auth', ipAddress: req.ip,
  }).catch(() => {});
  // 密码策略状态：首次改密 / 过期时前端跳强制改密页，服务端网关同步拦截（见 createPasswordPolicyGuard）
  const pwdStatus = await getPasswordStatus(pool, user.username).catch(() => null);
  res.json({
    success: true,
    data: {
      token, refreshToken, username: user.username, role: user.role,
      mustChangePassword: !!(pwdStatus?.mustChange || pwdStatus?.expired),
      passwordExpired: !!pwdStatus?.expired,
      passwordDaysLeft: pwdStatus?.daysLeft ?? null,
    },
  });
});

// 公开接口：刷新 access token（前端 admin-ui 401 拦截器调用；必须在全局 requireAuth 之前）
app.post('/api/refresh', tokenRefresh.handler);

// 示例：新增用户时校验密码强度（前后端规则一致）
app.post('/api/users', requireAuth, async (req, res) => {
  const { username, password, role } = req.body;
  const err = validatePassword(password, username);
  if (err) return res.status(400).json({ success: false, message: err });
  await pool.execute(
    'INSERT INTO users(username, password, role, token_version, must_change_password) VALUES(?,?,?,0,1)',
    [username, hashPassword(password), role || 'user']
  );
  await markPasswordChangeRequired(pool, username);
  await writeAudit(pool, req, { action: 'create_user', module: 'user', targetName: username });
  res.json({ success: true, message: '创建成功' });
});

// IP 白名单校验（登录页可公开访问；未启用白名单时放行）
app.get('/api/ip-check', async (req, res) => {
  try {
    const [[cfg]] = await pool.execute("SELECT configValue FROM app_configs WHERE configKey='security.ipWhitelistEnabled'");
    const enabled = String(cfg?.configValue || '').includes('true') || cfg?.configValue === '1';
    if (!enabled) return res.json({ success: true, allowed: true });
    const clientIp = (req.ip || '').replace('::ffff:', '');
    const [rows] = await pool.execute('SELECT ip FROM ip_whitelist');
    const inCidr = (ip, cidr) => {
      if (!cidr.includes('/')) return ip === cidr;
      const [base, bits] = cidr.split('/');
      const toLong = (s) => s.split('.').reduce((a, n) => (a << 8) + (parseInt(n, 10) || 0), 0) >>> 0;
      const mask = (0xffffffff << (32 - parseInt(bits, 10))) >>> 0;
      return (toLong(ip) & mask) === (toLong(base) & mask);
    };
    res.json({ success: true, allowed: rows.some((r) => inCidr(clientIp, r.ip)), ip: clientIp });
  } catch { res.json({ success: true, allowed: true }); }
});

// 数据大屏秒级推送调度器：按屏 refreshMs 聚合取数，经 sseBus.broadcast('screen', ...) 广播
const screenPush = createScreenPushScheduler({ pool, logger: log, tickMs: 1000 });
screenPush.start();
app.locals.screenPush = screenPush;

// SSE 实时推送：EventSource 走 query token 自行鉴权，必须先于全局 requireAuth 挂载
app.use('/api', createSseRouter(verifyToken, screenPush));
setInterval(() => sseBus.heartbeat(), 25_000).unref?.();

// 运行时 OpenAPI 文档公开可读：提前挂载，避免被 requireAuth 拦截
app.get('/api/api-docs.json', apiDocsHandler);

// 开放平台接口：API Key 鉴权 + Webhook 入站验签，必须先于全局 JWT requireAuth 挂载
const webhookInbound = createWebhookInboundRouter({ pool, secrets: createSecrets(), logger: log });
app.use(createOpenRouter({ pool, logger: log, webhookRouter: webhookInbound }));

// —— 挂载鉴权：之后的接口都需要 token ——
app.use('/api', requireAuth);
// 密码策略网关：首次改密/密码过期账号只允许改密与登出，防止绕过前端跳转换页面
app.use('/api', createPasswordPolicyGuard(pool));
// 在线会话校验：sid 被踢后旧 token 立即 401；节流刷新 lastActiveAt（旧 token 无 sid 时放行）
app.use('/api', createSessionGuard(pool));
// 组织作用域注入：给后续所有鉴权路由挂 req.orgScope（查询层自动过滤在第二批接入）
app.use('/api', orgScope.middleware);

// 主动登出：删除当前 token 对应的会话行（旧 token 无 sid 时静默成功）
app.post('/api/logout', async (req, res) => {
  const sid = req.user?.sid;
  const username = req.user?.name || req.user?.username;
  if (sid && username) {
    await req.app.locals.sessionOps.kickSession(pool, { id: sid, username }).catch(() => {});
  }
  await writeAudit(pool, req, { username, action: 'logout', module: 'auth' }).catch(() => {});
  res.json({ success: true });
});

// 新增能力统一路由（快照回放/根因归因/归档/配置回滚/方言/异步导出）
app.use('/api', createCapabilitiesRouter({
  auditSnapshot, rootCause, archive, configAudit, exportQueue, auditRetention, externalClient,
  workDir: path.join(process.cwd(), 'data', 'export-queue'),
  createRootCauseService, rootCauseDeps, supportedDrivers,
}));

// 系统管理接口（用户/角色/菜单/部门/备份/个人中心）—— 从 qygl 迁移
app.use('/api', systemRouter);

// 公共组件接口（字典/配置/定时任务/会话/IP白名单/监控/TOTP）
app.use('/api', commonRouter);

// 公共基础数据（组织机构 / 行政区划 / 行业分类）
app.use('/api', baseDataRouter);

// 组织绑定管理（我的组织 / 绑定与跨村授权）
app.use('/api', createOrgRouter({ orgScope }));

// 统一文件服务（本地存储 + 对象存储预留适配层）与统一消息通道（B档预留）
app.use('/api', fileRouter);
app.use('/api', messageRouter);
app.use('/api', notificationRulesRouter);

// 全局回收站（软删快照 / 恢复 / 彻底清除 / 过期自动清理）
app.use('/api', recycleRouter);

// 审计延伸（哈希链校验 / 归档 / 增强查询 / 统计）
app.use('/api', auditExtRouter);

// 网关运维（Prometheus /metrics 公开；API文档 / 维护模式在 /api 下）
app.use(gatewayExtRouter);

// 分片上传服务（断点续传/秒传/过期清理）：注入路由并启动定时清理
const resumableUpload = createResumableUploadService({
  pool, logger: log,
  rootDir: path.join(process.cwd(), 'uploads'),
});
setResumableUploadService(resumableUpload);
app.locals.resumableUpload = resumableUpload;
setInterval(() => {
  resumableUpload.cleanupExpired(24).then((n) => {
    if (n) console.log(`[resumable-upload] 清理 ${n} 个过期会话`);
  }).catch(() => {});
}, 60 * 60 * 1000).unref?.();

// 业务底座补全（字典多语言 / 消息回执 / 分片上传 / 任务历史 / 数据权限规则）
app.use('/api', enterpriseRouter);

// 平台化能力（工作流/表单/报表/多租户/合规/集成）与 稳定性/可观测/AI
app.use('/api', platformRouter);
app.use('/api', platformOpsRouter);
// 数据大屏配置与取数（配置驱动，换项目只改数据库配置行）
app.use('/api/screens', screenRouter);

// 通用 Excel 导入导出底座（模板/校验/错误回显/事务导入，schema 注册式扩展）
app.use('/api', excelRouter);
// 数据安全 C2：查询出口分级管控（导出申请/审批/水印审计）
app.use('/api', dataExportRouter);
// 通用模块数据基座（公告/日程/报表/连接/密钥/权限申请/首页编排，落 app_configs）
app.use('/api', createModulesRouter());

// 电子签章（SHA-256 摘要 + HMAC 签名 + 验签 + 撤销）
app.use('/api', signatureRouter);
// 前端一键安全自检（管理员专属；生产默认关闭，SECURITY_UI_ENABLED=true 开启）
app.use('/api', createSecurityCheckRouter({ pool }));
// 回收站过期自动清除：每小时扫描一次，删除超过保留期的快照及其物理文件
setInterval(() => {
  purgeExpired(pool).then((n) => {
    if (n > 0) console.log(`[recycle] 自动清除 ${n} 条过期记录`);
  }).catch(() => {});
  // 在线会话 7 天未活跃自动清理，避免会话表无限膨胀
  purgeStaleSessions(pool).then((n) => {
    if (n > 0) console.log(`[session] 自动清除 ${n} 条过期会话`);
  }).catch(() => {});
}, 60 * 60 * 1000).unref?.();

// 头像读取是公开静态资源，个人中心 <el-avatar> 直接加载，无需 token
// （上传接口在 systemRouter 内，受 requireAuth 保护）

app.get('/api/users', async (req, res) => {
  const [rows] = await pool.execute('SELECT id, username, role FROM users');
  res.json({ success: true, data: rows });
});

app.get('/api/logs', async (req, res) => {
  const { module, action, traceId, page = 1, pageSize = 30 } = req.query;
  const clauses = [], params = [];
  if (module) { clauses.push('module = ?'); params.push(module); }
  if (action) { clauses.push('action = ?'); params.push(action); }
  if (traceId) { clauses.push('traceId = ?'); params.push(String(traceId).slice(0, 64)); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const offset = (Number(page) - 1) * Number(pageSize);
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) total FROM operation_logs ${where}`, params);
  const [rows] = await pool.execute(`SELECT * FROM operation_logs ${where} ORDER BY createdAt DESC LIMIT ? OFFSET ?`, [...params, +pageSize, offset]);
  res.json({ success: true, data: rows, total });
});

// ---------- 统一 404 / 错误处理（必须在所有路由之后）----------
app.use(apiNotFound);
app.use(apiErrorHandler);

// ---------- 端口自动探测：默认 PORT 被占用时自动顺延，并把实际端口写给前端代理 ----------
const __serverDir = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_PORT_FILE = path.join(__serverDir, '.runtime-port.json');
const START_PORT = Number(process.env.PORT) || 3011;
const MAX_PORT_TRIES = 20;

function writeRuntimePort(port) {
  try {
    fs.writeFileSync(RUNTIME_PORT_FILE, JSON.stringify({ port, pid: process.pid }));
  } catch (e) {
    console.warn('[port] 运行时端口文件写入失败：', e.message);
  }
}
function clearRuntimePort() {
  try {
    const cur = JSON.parse(fs.readFileSync(RUNTIME_PORT_FILE, 'utf8'));
    if (cur.pid === process.pid) fs.unlinkSync(RUNTIME_PORT_FILE);
  } catch { /* 文件不存在或已损坏，忽略 */ }
}
process.on('exit', () => { clearRuntimePort(); logRotation.stop(); });

/**
 * 优雅关闭（部署/滚动更新）：先停止接收新连接 → 排空在途请求 → 关闭数据库连接池 → 退出。
 * 超时兜底避免 SSE 长连接或卡死请求导致进程永远退不出（K8s/Pm2 会强杀）。
 */
let httpServer = null;
let shuttingDown = false;
function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] 收到 ${signal}，开始优雅关闭`);
  const forceExit = setTimeout(() => {
    console.warn('[shutdown] 排空超时，强制退出');
    process.exit(0);
  }, Number(process.env.SHUTDOWN_TIMEOUT_MS) || 10000);
  forceExit.unref?.();
  const finish = () => {
    try { pool?.end?.(); } catch { /* 连接已关闭 */ }
    clearTimeout(forceExit);
    clearRuntimePort();
    logRotation.stop();
    console.log('[shutdown] 已安全退出');
    process.exit(0);
  };
  if (!httpServer) return finish();
  httpServer.close(finish); // 停止 accept 新连接，等在途请求结束
  httpServer.closeIdleConnections?.(); // Node 18.2+：主动断开空闲 keep-alive
}
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

function listenWithFallback(port, triesLeft) {
  const server = app.listen(port, () => {
    httpServer = server;
    console.log(`starter server listening on http://localhost:${port}`);
    if (port !== START_PORT) console.warn(`[port] ${START_PORT} 被占用，已自动顺延到 ${port}`);
    writeRuntimePort(port);
  });
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && triesLeft > 0) {
      console.warn(`[port] 端口 ${port} 已被占用，尝试 ${port + 1}`);
      listenWithFallback(port + 1, triesLeft - 1);
    } else {
      console.error('[port] 启动失败：', err.message);
      process.exit(1);
    }
  });
}
listenWithFallback(START_PORT, MAX_PORT_TRIES);
