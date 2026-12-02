/**
 * 统一数字错误码字典（零依赖，ESM）
 *
 * 约定：业务码一律为数字；成功为 0，通用失败为 1，HTTP 4xx/5xx 默认与状态码同值。
 * 与 HTTP 状态码解耦：业务码可独立表达冲突、限流等语义，但不再允许字符串码并存。
 */

/** 数字业务码常量 */
export const ERROR_CODES = Object.freeze({
  OK: 0,                    // 成功
  FAILURE: 1,               // 通用失败（非数字码兜底）
  BAD_REQUEST: 400,         // 参数错误
  UNAUTHORIZED: 401,        // 未认证
  FORBIDDEN: 403,           // 无权限
  NOT_FOUND: 404,           // 不存在
  CONFLICT: 409,            // 冲突
  LOCKED: 423,              // 锁定
  TOO_MANY_REQUESTS: 429,   // 限流
  INTERNAL_ERROR: 500,      // 服务端错误
});

/** 是否为可安全转成数字的业务码（含 '0'，且不接受空串/小数/布尔） */
export function isNumericCode(v) {
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'string') return /^-?\d+$/.test(v.trim());
  return false;
}

/** 把字符串数字转成数字；非数字码统一归到 1（不吞掉 0） */
export function normalizeCode(v) {
  return isNumericCode(v) ? Number(v) : ERROR_CODES.FAILURE;
}

/** HTTP 状态码 → 数字业务码；未知 4xx/5xx 沿用状态码，其余非成功码归 1 */
export function codeOf(status) {
  const s = Number(status);
  if (!Number.isFinite(s)) return ERROR_CODES.FAILURE;
  if (s >= 200 && s < 300) return ERROR_CODES.OK;
  if (s >= 400 && s <= 599) return ERROR_CODES[s] ?? Math.trunc(s);
  return ERROR_CODES.FAILURE;
}

/** 统一错误响应：先设置 HTTP 状态，再返回 {success:false, code, message, ...extra} */
export function formatError(res, status, message, extra = {}) {
  const s = Number(status) || ERROR_CODES.INTERNAL_ERROR;
  if (res && typeof res.status === 'function') res.status(s);
  const body = {
    success: false,
    code: codeOf(s),
    message: message ?? '请求失败',
    ...extra,
  };
  // 显式传入的业务码要转成数字，避免字符串码混入包络
  if (extra && Object.prototype.hasOwnProperty.call(extra, 'code')) body.code = normalizeCode(extra.code);
  return body;
}
