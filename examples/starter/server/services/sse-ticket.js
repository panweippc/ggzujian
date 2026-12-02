/**
 * SSE 一次性短时效票据（A6）
 *
 * EventSource 无法设置 Authorization 头，改用 query ticket 传递身份：
 * 票据通过安全随机数生成、仅 60 秒有效、消费后立即删除，不进 JWT 长期凭证链路，
 * 降低 query token 落到访问日志后的泄露风险。
 *
 * 兼容：老前端继续使用 ?token=<JWT> 时，sse.js 仍走原 verifyToken 路径。
 */
import crypto from 'node:crypto';

export const SSE_TICKET_TTL_MS = 60_000;
const CLEANUP_INTERVAL_MS = 60_000;

const tickets = new Map();

/** 签发票据；username 可选，用于保留 SSE 定向推送的接收人标识 */
export function issueTicket(userId, options = {}) {
  const { ttlMs = SSE_TICKET_TTL_MS, username = '' } = options;
  if (userId === undefined || userId === null || String(userId) === '') {
    throw new Error('issueTicket: userId 不能为空');
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  tickets.set(ticket, {
    userId: String(userId),
    username: String(username),
    expiresAt: Date.now() + ttlMs,
    used: false,
  });
  return ticket;
}

/**
 * 消费票据：存在 / 未过期 / 未使用才有效；无论成功与否都移除，杜绝重放。
 * @returns {{userId:string, username:string}|null}
 */
export function consumeTicket(ticket) {
  if (typeof ticket !== 'string' || !ticket) return null;
  const rec = tickets.get(ticket);
  if (!rec) return null;
  tickets.delete(ticket);
  if (rec.used || rec.expiresAt <= Date.now()) return null;
  rec.used = true;
  return { userId: rec.userId, username: rec.username };
}

/** 清理过期/已用票据，返回清理条数 */
export function cleanup() {
  const now = Date.now();
  let removed = 0;
  for (const [ticket, rec] of tickets) {
    if (rec.used || rec.expiresAt <= now) {
      tickets.delete(ticket);
      removed += 1;
    }
  }
  return removed;
}

const cleanupTimer = setInterval(cleanup, CLEANUP_INTERVAL_MS);
cleanupTimer.unref?.(); // 定时清理不应阻止进程退出
