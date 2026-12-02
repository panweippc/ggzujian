/**
 * API Key scope 鉴权中间件（B3）—— 零外部依赖（仅 node:crypto）
 *
 * 凭证形态（与 platform.js 的生成逻辑保持兼容：库里只存 secretHash = SHA256(secret)）：
 *  1) X-API-Key: <accessKey> + X-API-Secret: <secret>
 *     可选防重放：X-API-Timestamp(ms) / X-API-Nonce / X-API-Signature
 *     signature = hex(HMAC-SHA256(secret, `${timestamp}|${nonce}|${METHOD}|${path}`))
 *  2) Authorization: Bearer ak_xxx:<secret>（简洁模式，secret 即创建时一次性下发的值）
 *
 * 所有失败统一返回 { success:false, code:403, message }。
 */
import crypto from 'node:crypto';

const DEFAULT_SKEW_MS = 5 * 60 * 1000;

function fail(res, message) {
  return res.status(403).json({ success: false, code: 403, message });
}

function hmacHex(key, message) {
  return crypto.createHmac('sha256', key).update(message).digest('hex');
}

function safeHexEqual(a, b) {
  const aa = Buffer.from(String(a || ''), 'hex');
  const bb = Buffer.from(String(b || ''), 'hex');
  return aa.length === bb.length && aa.length > 0 && crypto.timingSafeEqual(aa, bb);
}

/** scopeList 支持 JSON 数组、逗号分隔字符串或已解析数组 */
export function parseScopes(raw) {
  if (Array.isArray(raw)) return raw.map(String);
  if (!raw) return [];
  if (typeof raw === 'object') return Object.keys(raw);
  const text = String(raw);
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch { /* 非 JSON，按逗号分隔处理 */ }
  return text.split(',').map((s) => s.trim()).filter(Boolean);
}

function credentialsOf(req) {
  const h = req.headers || {};
  const apiKey = String(h['x-api-key'] || '').trim();
  const bearer = String(h.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const extra = {
    timestamp: h['x-api-timestamp'],
    nonce: h['x-api-nonce'],
    signature: h['x-api-signature'],
  };
  if (apiKey) {
    const secret = String(h['x-api-secret'] || '').trim();
    if (!secret) return { error: '缺少 X-API-Secret' };
    return { accessKey: apiKey, secret, ...extra };
  }
  if (bearer.startsWith('ak_')) {
    const idx = bearer.indexOf(':');
    if (idx < 0) return { error: 'Bearer 凭证格式错误，应为 ak_xxx:<secret>' };
    return { accessKey: bearer.slice(0, idx), secret: bearer.slice(idx + 1).trim(), ...extra };
  }
  return { error: '缺少 API Key 凭证' };
}

function isExpired(expiresAt, now) {
  if (expiresAt === undefined || expiresAt === null || expiresAt === '') return false;
  const t = expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(String(expiresAt));
  return !Number.isFinite(t) || t <= now;
}

/**
 * @param {object} config
 * @param {object} [config.pool]    注入连接池（需 execute）
 * @param {function} [config.query] 注入 (accessKey) => row，零 DB 依赖时可替代 pool
 * @param {number} [config.skewMs]  防重放时间窗，默认 5 分钟
 */
export function createApiKeyAuth(config = {}) {
  const { pool, query, skewMs = DEFAULT_SKEW_MS, logger = console } = config;
  const seenNonces = new Map();

  async function defaultQuery(accessKey) {
    if (!pool?.execute) throw new Error('api-key-auth: 需要 pool.execute 或注入 query');
    const [rows] = await pool.execute(
      'SELECT accessKey, secretHash, scopeList, expiresAt, status FROM api_keys WHERE accessKey = ?',
      [accessKey]
    );
    return rows?.[0] || null;
  }
  const lookup = query || defaultQuery;

  return async function apiKeyAuth(req, res, next) {
    const cred = credentialsOf(req);
    if (cred.error) return fail(res, cred.error);

    let row;
    try { row = await lookup(cred.accessKey); }
    catch (e) {
      logger.error?.('[api-key-auth] 查询密钥失败：', e?.message || e);
      return fail(res, 'API Key 校验失败');
    }
    if (!row) return fail(res, '无效的 API Key');

    const status = row.status;
    if (status !== undefined && status !== null && Number(status) !== 1) return fail(res, 'API Key 已禁用');
    if (isExpired(row.expiresAt, Date.now())) return fail(res, 'API Key 已过期');

    const expectedHash = crypto.createHash('sha256').update(cred.secret).digest('hex');
    if (!safeHexEqual(expectedHash, row.secretHash)) return fail(res, 'API Key 密钥不匹配');

    const now = Date.now();
    if (cred.timestamp || cred.nonce || cred.signature) {
      if (!cred.timestamp || !cred.nonce || !cred.signature) return fail(res, '缺少时间戳/随机数/签名');
      const ts = Number(cred.timestamp);
      if (!Number.isFinite(ts) || Math.abs(now - ts) > skewMs) return fail(res, '请求时间戳已过期');
      const message = `${cred.timestamp}|${cred.nonce}|${req.method}|${req.originalUrl || req.url || ''}`;
      if (!safeHexEqual(hmacHex(cred.secret, message), cred.signature)) return fail(res, '签名校验失败');
      const nonceKey = `${cred.accessKey}:${cred.nonce}`;
      if (seenNonces.has(nonceKey)) return fail(res, 'nonce 重复使用');
      seenNonces.set(nonceKey, now + skewMs);
      if (seenNonces.size > 1000) {
        for (const [key, until] of seenNonces) if (until < now) seenNonces.delete(key);
      }
    }

    req.apiKey = { accessKey: cred.accessKey, appName: row.appName, scopes: parseScopes(row.scopeList) };
    next();
  };
}

/** 要求一个或多个 scope（任一命中即放行，支持 '*' 通配） */
export function requireScope(scope) {
  const wanted = (Array.isArray(scope) ? scope : [scope]).map(String);
  return function checkScope(req, res, next) {
    if (!req.apiKey) return fail(res, '未通过 API Key 鉴权');
    const scopes = req.apiKey.scopes || [];
    if (scopes.includes('*') || wanted.some((s) => scopes.includes(s))) return next();
    return fail(res, `API Key 缺少权限：${wanted.join(' / ')}`);
  };
}

export default { createApiKeyAuth, requireScope, parseScopes };
