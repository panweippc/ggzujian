/**
 * 统一响应结构中间件 —— 一处接入，全路由生效。
 *
 * 约定：所有 API 响应体统一为 { success, code, message, data }。
 * - 已经手写 code 的响应：合法数字业务码原样保留；字符串数字转成数字，其他字符串按状态兜底。
 * - 只有 success 的响应：自动补 code（成功 0 / 失败取 HTTP 状态码或 1）。
 * - 不碰静态资源、SSE、文件流等非 JSON 响应。
 *
 * 这样既不逐路由改 140+ 处响应，又能保证前端按 code 分类处理有统一依据。
 */
import { ERROR_CODES, codeOf, isNumericCode, normalizeCode } from '../services/error-codes.js';

/** 根据 success 与 HTTP 状态推导默认业务码 */
function inferCode(payload, status) {
  if (payload.success === true) return ERROR_CODES.OK;
  if (typeof status === 'number' && status >= 400) return codeOf(status);
  return ERROR_CODES.FAILURE;
}

/** 包装 res.json：在不破坏原响应的前提下补齐 code */
export function responseShapeMiddleware() {
  return (req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = (payload) => {
      if (
        payload && typeof payload === 'object' && !Array.isArray(payload) &&
        Object.prototype.hasOwnProperty.call(payload, 'success')
      ) {
        try {
          if (Object.prototype.hasOwnProperty.call(payload, 'code')) {
            // 手写码：数字业务码保留，字符串数字归一，其他字符串按 HTTP 状态兜底
            if (typeof payload.code === 'string') {
              payload.code = isNumericCode(payload.code)
                ? normalizeCode(payload.code)
                : codeOf(res.statusCode);
            }
          } else {
            payload.code = inferCode(payload, res.statusCode);
          }
        } catch { /* 冻结对象等极端情况跳过，不阻断响应 */ }
      }
      return originalJson(payload);
    };
    next();
  };
}

/** 统一 404：挂在所有路由之后 */
export function apiNotFound(req, res) {
  if (!req.path.startsWith('/api/')) return res.status(404).json({ success: false, code: 404, message: '页面不存在' });
  return res.status(404).json({ success: false, code: 404, message: '接口不存在', path: req.path });
}

/** 统一错误处理：挂在最后，捕获异步路由抛错 */
export function apiErrorHandler(err, req, res, _next) {
  const status = Number(err?.status || err?.statusCode) || 500;
  const code = status >= 400 ? status : 1;
  const message = status === 500 ? '服务器内部错误' : (err?.message || '请求失败');
  if (status === 500) console.error('[error]', err?.stack || err?.message || err);
  if (res.headersSent) return;
  res.status(status).json({ success: false, code, message });
}
