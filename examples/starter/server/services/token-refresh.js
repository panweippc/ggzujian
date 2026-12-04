/**
 * Refresh Token 服务（A4）—— 零外部依赖（仅 node:crypto）
 *
 * 设计要点：
 *  - 刷新令牌使用独立的 REFRESH_SECRET 校验；未配置时开发回退 JWT_SECRET，生产告警（与 signature.js 同口径）。
 *  - 自己实现 HS256 JWT（base64url + HMAC-SHA256），格式与 jsonwebtoken / auth-kit createSecurity 完全兼容，
 *    因此签发的新 access token 可直接被 createRequireAuth(verifyToken) 验证。
 *  - 刷新时查库确认用户存在、状态正常且 tokenVersion 未变，防止改密/踢下线后旧刷新令牌继续可用。
 *  - 查库逻辑可通过 findUser 注入，便于零 DB 单测；默认走 pool.execute。
 */
import crypto from 'node:crypto';

const DEFAULT_ACCESS_EXPIRES = '12h';
const DEFAULT_REFRESH_EXPIRES = '7d';

/** '12h' / '7d' / '30m' / '45s' / 数字（秒）→ 秒 */
function durationToSeconds(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(1, Math.floor(value));
  const m = /^(\d+)\s*(ms|s|m|h|d)$/i.exec(String(value).trim());
  if (!m) return fallback;
  const mult = { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400 }[m[2].toLowerCase()];
  return Math.max(1, Math.floor(Number(m[1]) * mult));
}

function encodeSegment(obj) {
  return Buffer.from(JSON.stringify(obj)).toString('base64url');
}

function safeEqualText(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

/** 签发 HS256 JWT（兼容 jsonwebtoken 的 exp/iat 口径） */
export function signHs256(payload, secret, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const header = encodeSegment({ alg: 'HS256', typ: 'JWT' });
  const body = encodeSegment({ ...payload, iat: now, exp: now + ttlSeconds });
  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

/** 校验 HS256 JWT，支持密钥轮换（secrets 数组），失败抛错 */
export function verifyHs256(token, secrets) {
  if (typeof token !== 'string') throw new Error('token 必须是字符串');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('token 格式错误');
  const [headerPart, payloadPart, signaturePart] = parts;
  let header;
  try { header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')); }
  catch { throw new Error('token 头部损坏'); }
  if (header?.alg !== 'HS256') throw new Error('不支持的签名算法');

  let verified = false;
  for (const secret of secrets) {
    if (!secret) continue;
    const expected = crypto.createHmac('sha256', secret).update(`${headerPart}.${payloadPart}`).digest('base64url');
    if (safeEqualText(signaturePart, expected)) { verified = true; break; }
  }
  if (!verified) throw new Error('签名校验失败');

  let payload;
  try { payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')); }
  catch { throw new Error('token 载荷损坏'); }
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp === 'number' && payload.exp <= now) throw new Error('token 已过期');
  if (typeof payload.nbf === 'number' && payload.nbf > now) throw new Error('token 尚未生效');
  return payload;
}

export function extractRefreshToken(raw) {
  return typeof raw === 'string' ? raw.replace(/^Bearer\s+/i, '').trim() : '';
}

function normalizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    password: row.password,
    role: row.roleName || row.role || '',
    tokenVersion: row.tokenVersion ?? row.token_version ?? 0,
    status: row.status ?? row.enabled ?? row.isActive,
  };
}

/** users 表骨架无 status 列；若项目扩展了状态列，则只放行显式激活值 */
function isActiveUser(user) {
  if (!user) return false;
  const status = user.status;
  if (status === undefined || status === null) return true;
  if (typeof status === 'boolean') return status;
  const s = String(status).toLowerCase();
  return s === '1' || s === 'true' || s === 'active' || s === 'normal';
}

/** 与 auth-kit buildLoginPayload 同口径；可由 server.js 注入官方实现避免重复 */
function defaultBuildPayload(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role || '',
    pwd: String(user.password || '').slice(0, 12),
    ver: user.tokenVersion || 0,
  };
}

/**
 * @param {object} options
 * @param {object} [options.pool]          注入数据库连接池（需 execute）
 * @param {string} [options.refreshSecret] 刷新令牌密钥，默认读 REFRESH_SECRET
 * @param {string} [options.accessSecret]  新 access token 密钥，默认读 JWT_SECRET
 * @param {function} [options.findUser]    异步 ({username,id}) => user，零 DB 依赖时可注入
 * @param {function} [options.buildPayload] 异步/同步 user => access token payload
 */
export function createTokenRefreshService(options = {}) {
  const {
    pool,
    refreshSecret: refreshSecretOpt,
    previousRefreshSecret: previousRefreshSecretOpt,
    accessSecret: accessSecretOpt,
    accessExpires = process.env.JWT_EXPIRES || DEFAULT_ACCESS_EXPIRES,
    refreshExpires = process.env.REFRESH_EXPIRES || DEFAULT_REFRESH_EXPIRES,
    findUser,
    buildPayload = defaultBuildPayload,
    logger = console,
  } = options;

  // 与 signature.js / field-crypto.js 同一策略：独立密钥优先，开发环境可回退 JWT_SECRET，
  // 生产环境缺独立密钥直接拒绝启动（杜绝刷新令牌与 access token 共用密钥放大泄露面）。
  const explicitRefresh = refreshSecretOpt || process.env.REFRESH_SECRET;
  const isProd = process.env.NODE_ENV === 'production';
  if (!explicitRefresh && isProd) {
    throw new Error('生产环境必须独立配置 REFRESH_SECRET，禁止回退 JWT_SECRET');
  }
  if (!explicitRefresh) {
    logger.warn?.('[token-refresh] 未配置 REFRESH_SECRET，开发环境回退使用 JWT_SECRET；生产环境将拒绝启动。');
  }
  const refreshKey = explicitRefresh || process.env.JWT_SECRET || accessSecretOpt;
  if (!refreshKey) throw new Error('刷新密钥缺失：请配置 REFRESH_SECRET（开发环境可用 JWT_SECRET 回退）');

  const verifyKeys = [refreshKey];
  const previous = previousRefreshSecretOpt || process.env.REFRESH_SECRET_PREVIOUS;
  if (previous && previous !== refreshKey) verifyKeys.push(previous);

  const accessKey = accessSecretOpt || process.env.JWT_SECRET;
  if (!accessKey) throw new Error('access 密钥缺失：请配置 JWT_SECRET');

  const accessTtl = durationToSeconds(accessExpires, durationToSeconds(DEFAULT_ACCESS_EXPIRES, 43200));
  const refreshTtl = durationToSeconds(refreshExpires, durationToSeconds(DEFAULT_REFRESH_EXPIRES, 604800));

  async function defaultFindUser({ username, id }) {
    if (!pool?.execute) throw new Error('token-refresh: 需要 pool.execute 或注入 findUser');
    const [rows] = await pool.execute(
      'SELECT id, username, password, role, token_version FROM users WHERE username = ?', [username]
    );
    const row = rows?.[0];
    if (!row) return null;
    if (id != null && String(row.id) !== String(id)) return null;
    return normalizeUser(row);
  }

  const lookupUser = findUser || defaultFindUser;

  /** 签发刷新令牌（登录时调用；ver 绑定 tokenVersion，改密/踢下线后自动失效）
   *  extra: 可选自定义字段（如 { sid }），原样写入 payload，刷新时由 buildPayload 透传到新 access token。
   */
  function signRefreshToken(user, extra = {}) {
    const u = normalizeUser(user);
    if (!u?.username) throw new Error('签发 refresh token 需要 username');
    return signHs256({
      sub: u.id != null ? String(u.id) : '',
      username: u.username,
      ver: u.tokenVersion || 0,
      typ: 'refresh',
      jti: crypto.randomBytes(8).toString('hex'),
      ...(extra && typeof extra === 'object' ? extra : {}),
    }, refreshKey, refreshTtl);
  }

  /** 核心：校验刷新令牌 → 查库复核 → 签发新令牌 */
  async function refresh(rawToken) {
    const token = extractRefreshToken(rawToken);
    if (!token) return { ok: false, code: 401, message: '缺少 refreshToken' };

    let decoded;
    try { decoded = verifyHs256(token, verifyKeys); }
    catch { return { ok: false, code: 401, message: 'refresh token 无效或已过期' }; }
    if (decoded.typ !== 'refresh' || !decoded.username) {
      return { ok: false, code: 401, message: 'refresh token 类型错误' };
    }

    let user;
    try { user = await lookupUser({ username: decoded.username, id: decoded.sub }); }
    catch (e) {
      logger.error?.('[token-refresh] 查询用户失败：', e?.message || e);
      return { ok: false, code: 401, message: 'refresh token 校验失败' };
    }
    if (!isActiveUser(user)) return { ok: false, code: 401, message: '用户不存在或已禁用' };

    const u = normalizeUser(user);
    if (decoded.ver !== undefined && Number(decoded.ver) !== (u.tokenVersion || 0)) {
      return { ok: false, code: 401, message: '会话已失效，请重新登录' };
    }
    if (decoded.pwd && decoded.pwd !== String(u.password || '').slice(0, 12)) {
      return { ok: false, code: 401, message: '密码已修改，请重新登录' };
    }

    return {
      ok: true,
      // 第二参透传 refresh token 载荷，允许业务把自定义字段（如 sid 会话 id）带到新 access token。
      // 旧 buildPayload 只接收一个参数，忽略第二参，完全向后兼容。
      token: signHs256(buildPayload(u, decoded), accessKey, accessTtl),
      // 保持自定义字段（sid）随刷新链传递，否则刷新一次后会话校验就断了
      refreshToken: signRefreshToken(u, decoded.sid ? { sid: decoded.sid } : {}),
      expiresIn: accessTtl,
    };
  }

  /** Express 路由处理器：body.refreshToken 优先，兼容 Authorization: Bearer <refresh> */
  async function handler(req, res) {
    const raw = req.body?.refreshToken || req.headers?.authorization || '';
    const result = await refresh(raw);
    if (!result.ok) {
      return res.status(result.code).json({ success: false, code: result.code, message: result.message });
    }
    return res.json({
      success: true,
      code: 0,
      data: { token: result.token, refreshToken: result.refreshToken, expiresIn: result.expiresIn },
    });
  }

  return { signRefreshToken, refresh, handler, verifyRefreshToken: (t) => verifyHs256(t, verifyKeys) };
}

export default { createTokenRefreshService, signHs256, verifyHs256, extractRefreshToken };
