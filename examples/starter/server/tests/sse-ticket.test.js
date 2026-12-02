/**
 * SSE 一次性短时效票据：签发 / 消费 / 过期 / 重放 / 清理
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { issueTicket, consumeTicket, cleanup, SSE_TICKET_TTL_MS } from '../services/sse-ticket.js';

afterEach(() => { vi.restoreAllMocks(); });

describe('SSE 短时效票据', () => {
  it('默认 60 秒有效期，签发出 48 位 hex 随机票据', () => {
    expect(SSE_TICKET_TTL_MS).toBe(60_000);
    const a = issueTicket('u1');
    const b = issueTicket('u1');
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(a).not.toBe(b);
  });

  it('消费后返回用户身份，且携带 username 供 SSE 定向推送', () => {
    const ticket = issueTicket('u1', { username: 'alice' });
    expect(consumeTicket(ticket)).toEqual({ userId: 'u1', username: 'alice' });
  });

  it('票据只能消费一次，重放返回 null', () => {
    const ticket = issueTicket('u2');
    expect(consumeTicket(ticket)).not.toBeNull();
    expect(consumeTicket(ticket)).toBeNull();
  });

  it('过期票据消费失败，未知票据消费失败', () => {
    const now = 1_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const ticket = issueTicket('u3', { ttlMs: 1000 });
    vi.spyOn(Date, 'now').mockReturnValue(now + 1001);
    expect(consumeTicket(ticket)).toBeNull();
    expect(consumeTicket('not-a-ticket')).toBeNull();
  });

  it('cleanup 清除过期票据并返回清理条数（已用票据消费时已即时删除）', () => {
    const now = 2_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const expired1 = issueTicket('u4', { ttlMs: 1000 });
    const expired2 = issueTicket('u5', { ttlMs: 1000 });
    const used = issueTicket('u6');
    consumeTicket(used);
    vi.spyOn(Date, 'now').mockReturnValue(now + 2000);
    expect(cleanup()).toBe(2);
    expect(consumeTicket(expired1)).toBeNull();
    expect(consumeTicket(expired2)).toBeNull();
    expect(cleanup()).toBe(0);
  });

  it('缺少 userId 时拒绝签发', () => {
    expect(() => issueTicket('')).toThrow(/userId/);
  });
});
