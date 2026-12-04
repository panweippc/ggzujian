/**
 * SSE 实时推送路由（免轮询）
 *
 *   GET /api/sse/notifications?ticket=<票据> —— 推荐：一次性短时效票据（POST /api/sse/ticket 签发）
 *   GET /api/sse/notifications?token=<JWT>  —— 兼容旧前端（无法设 Authorization 头）
 *   GET /api/sse/stats                       —— 连接统计（管理员，供监控）
 *
 * 注意：本路由在 server.js 中挂到 requireAuth **之前**，内部自行用 query 票据/token 鉴权。
 * 消息发送成功后由 messages.js 调 sseBus.broadcast('notification', ...) 推送。
 */
import express from 'express';
import { sseBus } from '../services/sse-bus.js';
import { consumeTicket } from '../services/sse-ticket.js';

const router = express.Router();

function authFromQuery(verifyToken) {
  return (req, res, next) => {
    // 优先使用一次性票据：短时效、用后即焚，不泄露长期 JWT
    const ticket = String(req.query.ticket || '');
    if (ticket) {
      const used = consumeTicket(ticket);
      if (!used) return res.status(401).json({ success: false, message: 'SSE 票据无效或已过期' });
      req.user = { id: used.userId, username: used.username || used.userId };
      return next();
    }
    // 回退：老前端仍用 query token，保持兼容
    const token = String(req.query.token || '');
    if (!token) return res.status(401).json({ success: false, message: '未登录' });
    try {
      req.user = verifyToken(token);
      next();
    } catch {
      res.status(401).json({ success: false, message: '登录已过期' });
    }
  };
}

/** 创建 SSE 路由时注入 verifyToken 与大屏推送调度器（避免在模块顶层依赖 server.js 的 security 实例） */
export function createSseRouter(verifyToken, screenPush) {
  const r = express.Router();
  const guard = authFromQuery(verifyToken);

  /**
   * 大屏订阅声明：投屏页打开时调一次，告诉调度器该屏有人看，才开始跑 SQL。
   * 不建立长连接——screen 事件仍走 /sse/notifications 的同一连接。
   * 前端按 refreshMs/2 定时 touch，离屏或超时后自动停止取数。
   */
  r.post('/sse/screen-subscribe', guard, (req, res) => {
    const code = String(req.body?.code || req.query.code || '').slice(0, 64);
    if (!code) return res.status(400).json({ success: false, message: '缺少大屏编码' });
    screenPush?.touch(code);
    res.json({ success: true, data: { code, at: Date.now() } });
  });

  r.get('/sse/notifications', guard, (req, res) => {
    const username = req.user?.username || req.user?.name || '';
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // 禁用 Nginx 缓冲
    res.flushHeaders?.();

    sseBus.write(res, 'connected', { username, at: Date.now() });
    const remove = sseBus.add(username, res);
    req.on('close', remove);
  });

  r.get('/sse/stats', guard, (req, res) => {
    res.json({ success: true, data: sseBus.stats() });
  });

  return r;
}

/** 默认导出占位 router（server.js 用 createSseRouter 注入 verifyToken） */
export default router;
export { sseBus };
