/**
 * 根因归因：错误码突增 / 自检 fail / 无 provider / LLM 可选增强
 */
import { describe, it, expect, vi } from 'vitest';
import { createRootCauseService } from '../services/root-cause.js';

const logger = { info() {}, warn() {}, error() {} };

describe('规则归因', () => {
  it('错误码突增产生 log_error_spike 且置信度最高', async () => {
    const logs = Array.from({ length: 6 }, (_, i) => ({ code: 'DB_TIMEOUT', message: `timeout ${i}` }));
    const query = vi.fn(async () => logs);
    const svc = createRootCauseService({ logger, logProvider: { query } });
    const result = await svc.diagnose({ symptom: '接口大量超时', windowMinutes: 30, limit: 50 });

    const cause = result.causes.find((c) => c.type === 'log_error_spike');
    expect(cause).toBeTruthy();
    expect(cause.confidence).toBeGreaterThanOrEqual(0.8);
    expect(cause.evidence.join(' ')).toContain('DB_TIMEOUT');
    expect(result.causes[0].confidence).toBeGreaterThanOrEqual(cause.confidence);
    expect(result.summary).toMatch(/^疑似/);
    expect(result.relatedLogs).toHaveLength(6);
    expect(query).toHaveBeenCalledWith({ windowMinutes: 30, limit: 50 });
  });

  it('自检 fail 关联出 failed_self_check，并附带 checkResults', async () => {
    const checks = [{ name: 'db-connect', status: 'fail' }, { name: 'disk', status: 'ok' }];
    const latest = vi.fn(async () => checks);
    const svc = createRootCauseService({ logger, checkProvider: { latest } });
    const result = await svc.diagnose({ symptom: '数据库异常' });

    const cause = result.causes.find((c) => c.type === 'failed_self_check');
    expect(cause).toBeTruthy();
    expect(cause.confidence).toBe(0.85);
    expect(cause.evidence.join(' ')).toContain('db-connect');
    expect(result.checkResults).toEqual(checks);
  });

  it('无任何 provider 时不崩，返回空原因与可解释摘要', async () => {
    const result = await createRootCauseService({ logger }).diagnose({});
    expect(result.causes).toEqual([]);
    expect(result.relatedLogs).toEqual([]);
    expect(result.checkResults).toEqual([]);
    expect(result.summary).toMatch(/未发现明显根因/);
  });

  it('provider 抛错按空信号处理，不中断诊断', async () => {
    const svc = createRootCauseService({
      logger,
      logProvider: { query: async () => { throw new Error('DB down'); } },
      deployProvider: { recent: async () => [{ title: '发布 v2', at: '2026-11-01 09:00' }] },
    });
    const result = await svc.diagnose({ symptom: '服务不可用' });
    expect(result.relatedLogs).toEqual([]);
    expect(result.causes.some((c) => c.type === 'recent_change')).toBe(true);
  });
});

describe('LLM 可选增强', () => {
  it('有 chat 时追加 llmInsight；失败或无 adapter 时原样返回', async () => {
    const svc = createRootCauseService({ logger });
    const base = await svc.diagnose({ symptom: '超时' });
    const chat = vi.fn(async () => '建议先扩容连接池');
    const enhanced = await svc.enrich({ chat })(base);
    expect(chat).toHaveBeenCalledTimes(1);
    expect(enhanced.llmInsight).toBe('建议先扩容连接池');
    expect(enhanced.causes).toEqual(base.causes);

    await expect(svc.enrich(null)(base)).resolves.toBe(base);
    const broken = svc.enrich({ chat: async () => { throw new Error('LLM 不可用'); } });
    await expect(broken(base)).resolves.toBe(base);
  });
});
