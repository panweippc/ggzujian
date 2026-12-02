/**
 * 配置变更审计：参数化记录 / 历史顺序 / 回滚写回并再审计 / 空旧值拒绝
 */
import { describe, it, expect, vi } from 'vitest';
import { createConfigAudit } from '../services/config-audit.js';

const logger = { info() {}, warn() {}, error() {} };

function makePool({ auditRow = null, historyRows = [] } = {}) {
  const execute = vi.fn(async (sql, params = []) => {
    const s = String(sql).trim();
    if (/^INSERT INTO config_audit/.test(s)) return [{ insertId: 99 }, []];
    if (/WHERE id = \?/.test(s)) return [auditRow ? [auditRow] : [], []];
    if (/^SELECT/.test(s)) return [historyRows, []];
    return [[], []];
  });
  return { execute };
}

describe('record / history', () => {
  it('record 参数化写入 5 列并回传新 id', async () => {
    const pool = makePool();
    const svc = createConfigAudit({ pool, logger });
    const entry = await svc.record({
      key: 'runtime.storage.driver', oldValue: 'local', newValue: 'minio',
      operator: 'alice', reason: '切换驱动',
    });
    expect(entry.id).toBe(99);
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('INSERT INTO config_audit');
    expect((sql.match(/\?/g) || []).length).toBe(5);
    expect(params).toEqual(['runtime.storage.driver', 'local', 'minio', 'alice', '切换驱动']);
  });

  it('history 按 id 降序返回，SQL 带 LIMIT 参数', async () => {
    const row = (id) => ({ id, config_key: 'runtime.storage.driver', old_value: 'local', new_value: 'minio', operator: 'alice', reason: '', created_at: '2026-11-01 00:00:00' });
    const pool = makePool({ historyRows: [row(1), row(3), row(2)] });
    const svc = createConfigAudit({ pool, logger });
    const list = await svc.history({ key: 'runtime.storage.driver', limit: 10 });
    expect(list.map((r) => r.id)).toEqual([3, 2, 1]);
    expect(list[0]).toMatchObject({ key: 'runtime.storage.driver', oldValue: 'local', newValue: 'minio' });
    const [sql, params] = pool.execute.mock.calls[0];
    expect(sql).toContain('ORDER BY id DESC LIMIT ?');
    expect(params).toEqual(['runtime.storage.driver', 10]);
  });
});

describe('rollback', () => {
  it('调用 apply 写回旧值，并生成一条新的回滚审计', async () => {
    const apply = vi.fn(async () => {});
    const auditRow = {
      id: 7, config_key: 'runtime.storage.driver', old_value: 'local',
      new_value: 'minio', operator: 'alice', reason: '切换驱动', created_at: '2026-11-01 00:00:00',
    };
    const pool = makePool({ auditRow });
    const svc = createConfigAudit({ pool, apply, logger });
    const entry = await svc.rollback({ auditId: 7, operator: 'bob' });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith({ key: 'runtime.storage.driver', value: 'local', operator: 'bob' });
    expect(entry.id).toBe(99);
    const insert = pool.execute.mock.calls.find(([sql]) => /^INSERT/.test(String(sql).trim()));
    expect(insert[1]).toEqual(['runtime.storage.driver', 'minio', 'local', 'bob', '回滚审计记录 #7']);
  });

  it('旧值为 null 时拒绝回滚，不调用 apply 也不写审计', async () => {
    const apply = vi.fn(async () => {});
    const pool = makePool({ auditRow: { id: 8, config_key: 'k', old_value: null, new_value: 'v' } });
    const svc = createConfigAudit({ pool, apply, logger });
    await expect(svc.rollback({ auditId: 8, operator: 'bob' })).rejects.toThrow(/旧值为空/);
    expect(apply).not.toHaveBeenCalled();
    expect(pool.execute.mock.calls).toHaveLength(1);
  });

  it('审计记录不存在或 apply 失败时不追加审计', async () => {
    const apply = vi.fn(async () => { throw new Error('配置写入失败'); });
    const pool = makePool({ auditRow: { id: 9, config_key: 'k', old_value: 'old', new_value: 'new' } });
    const svc = createConfigAudit({ pool, apply, logger });
    await expect(svc.rollback({ auditId: 9, operator: 'bob' })).rejects.toThrow('配置写入失败');
    expect(pool.execute.mock.calls).toHaveLength(1);

    const emptyPool = makePool();
    const svc2 = createConfigAudit({ pool: emptyPool, apply, logger });
    await expect(svc2.rollback({ auditId: 404 })).rejects.toThrow(/不存在/);
  });
});
