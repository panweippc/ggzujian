/**
 * IP 维度入侵阻断单测（等保三级）：阈值、告警、自动解封、误封保护。
 */
import { describe, it, expect, vi } from 'vitest';
import { createIntrusionGuard } from '../services/intrusion-guard.js';

describe('intrusion-guard IP 自动阻断', () => {
  it('阈值内不阻断，返回剩余次数', () => {
    const g = createIntrusionGuard({ maxFails: 3, blockMs: 1000, windowMs: 10000, now: () => 1000 });
    expect(g.recordFailure('1.2.3.4', 'u=a')).toMatchObject({ blocked: false, count: 1, remaining: 2 });
    expect(g.recordFailure('1.2.3.4', 'u=b')).toMatchObject({ blocked: false, count: 2, remaining: 1 });
    expect(g.isBlocked('1.2.3.4')).toBe(false);
  });

  it('达到阈值自动阻断并触发告警回调一次', () => {
    const onBlock = vi.fn();
    const g = createIntrusionGuard({ maxFails: 2, blockMs: 5000, windowMs: 10000, onBlock, now: () => 2000 });
    g.recordFailure('1.2.3.4', 'u=a');
    const verdict = g.recordFailure('1.2.3.4', 'u=b');
    expect(verdict.blocked).toBe(true);
    expect(g.isBlocked('1.2.3.4')).toBe(true);
    expect(onBlock).toHaveBeenCalledTimes(1);
    expect(onBlock.mock.calls[0][1]).toMatchObject({ count: 2, until: 7000 });
  });

  it('阻断期内继续失败不重复告警、不重算封锁时长', () => {
    const onBlock = vi.fn();
    const g = createIntrusionGuard({ maxFails: 2, blockMs: 5000, windowMs: 10000, onBlock, now: () => 3000 });
    g.recordFailure('1.2.3.4');
    g.recordFailure('1.2.3.4'); // 触发阻断
    g.recordFailure('1.2.3.4'); // 阻断期内的失败
    expect(onBlock).toHaveBeenCalledTimes(1);
    expect(g.stats().blockedIPs).toBe(1);
  });

  it('阻断到期后自动解除', () => {
    let t = 4000;
    const g = createIntrusionGuard({ maxFails: 1, blockMs: 1000, windowMs: 10000, now: () => t });
    g.recordFailure('1.2.3.4');
    expect(g.isBlocked('1.2.3.4')).toBe(true);
    t = 5000; // 恰好到期
    expect(g.isBlocked('1.2.3.4')).toBe(false);
    expect(g.stats().blockedIPs).toBe(0);
  });

  it('认证成功清除累计计数，避免正常用户误封', () => {
    const g = createIntrusionGuard({ maxFails: 2, blockMs: 5000, windowMs: 10000, now: () => 6000 });
    g.recordFailure('1.2.3.4');
    g.recordSuccess('1.2.3.4');
    const verdict = g.recordFailure('1.2.3.4');
    expect(verdict).toMatchObject({ blocked: false, count: 1 });
  });

  it('计数窗口过期后重新开始累计', () => {
    let t = 7000;
    const g = createIntrusionGuard({ maxFails: 2, blockMs: 5000, windowMs: 1000, now: () => t });
    g.recordFailure('1.2.3.4');
    t = 9000; // 超过窗口
    const verdict = g.recordFailure('1.2.3.4');
    expect(verdict).toMatchObject({ blocked: false, count: 1 });
  });

  it('clear 可手动解除指定 IP / 全部', () => {
    const g = createIntrusionGuard({ maxFails: 1, blockMs: 5000, windowMs: 10000, now: () => 10000 });
    g.recordFailure('1.2.3.4');
    g.recordFailure('5.6.7.8');
    g.clear('1.2.3.4');
    expect(g.isBlocked('1.2.3.4')).toBe(false);
    expect(g.isBlocked('5.6.7.8')).toBe(true);
    g.clear();
    expect(g.stats().blockedIPs).toBe(0);
  });

  it('空 IP 不参与统计', () => {
    const g = createIntrusionGuard({ maxFails: 1, now: () => 11000 });
    expect(g.isBlocked('')).toBe(false);
    expect(g.recordFailure('', 'x').blocked).toBe(false);
    expect(g.stats().trackingIPs).toBe(0);
  });
});
