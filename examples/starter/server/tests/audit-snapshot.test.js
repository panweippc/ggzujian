/**
 * 高危操作上下文快照：脱敏 / 参数化入库 / 回放排序
 */
import { describe, it, expect, vi } from 'vitest';
import { createAuditSnapshotService, redactSensitive, isSensitiveKey } from '../services/audit-snapshot.js';

const logger = { info() {}, warn() {}, error() {} };
const row = (id, created_at, extra = {}) => ({
  id,
  user_id: 'u1',
  username: 'alice',
  action: 'DELETE_USER',
  resource: 'order',
  resource_id: 'o1',
  method: 'DELETE',
  path: `/api/orders/o${id}`,
  ip: '127.0.0.1',
  user_agent: 'unit-test',
  snapshot_json: JSON.stringify({ before: { id }, after: null, meta: {} }),
  created_at,
  ...extra,
});

describe('敏感字段脱敏', () => {
  it('递归处理嵌套对象与数组，大小写不敏感，普通 key 保留', () => {
    const input = {
      Password: 'hunter2',
      nested: { token: 't1', accessKey: 'k1', keep: 'ok' },
      list: [{ Authorization: 'Bearer xxx', secret: 's1', normal: 7 }],
    };
    const out = redactSensitive(input);
    expect(out.Password).toBe('[REDACTED]');
    expect(out.nested.token).toBe('[REDACTED]');
    expect(out.nested.accessKey).toBe('[REDACTED]');
    expect(out.nested.keep).toBe('ok');
    expect(out.list[0].Authorization).toBe('[REDACTED]');
    expect(out.list[0].secret).toBe('[REDACTED]');
    expect(out.list[0].normal).toBe(7);
    expect(JSON.stringify(out)).not.toContain('hunter2');
    expect(input.nested.token).toBe('t1'); // 不改入参
  });

  it('只把独立敏感词视为敏感，monkey/keyboard 不误伤', () => {
    expect(isSensitiveKey('apiKey')).toBe(true);
    expect(isSensitiveKey('user_secret')).toBe(true);
    expect(isSensitiveKey('monkey')).toBe(false);
    expect(isSensitiveKey('keyboard')).toBe(false);
  });
});

describe('capture 参数化入库', () => {
  it('10 个占位符 + 参数化值，snapshot_json 不含明文密钥', async () => {
    const execute = vi.fn(async () => [{ insertId: 42 }, []]);
    const svc = createAuditSnapshotService({ pool: { execute }, logger });
    const result = await svc.capture({
      userId: 'u1', username: 'alice', action: 'DELETE_USER', resource: 'users', resourceId: '42',
      method: 'DELETE', path: '/api/users/42', ip: '127.0.0.1', userAgent: 'unit-test',
      before: { password: 'hunter2', profile: { token: 'plain-token' } },
      after: null,
      meta: { note: '高危', apiKey: 'k-plain' },
    });
    expect(result.id).toBe(42);
    expect(execute).toHaveBeenCalledTimes(1);
    const [sql, params] = execute.mock.calls[0];
    expect(sql).toContain('INSERT INTO audit_snapshots');
    expect((sql.match(/\?/g) || []).length).toBe(10);
    expect(params).toHaveLength(10);
    expect(params[0]).toBe('u1');
    expect(params[4]).toBe('42');
    const json = params[9];
    expect(json).toContain('[REDACTED]');
    expect(json).not.toContain('hunter2');
    expect(json).not.toContain('plain-token');
    expect(json).not.toContain('k-plain');
    expect(JSON.parse(json).meta.note).toBe('高危');
  });
});

describe('replay 回放', () => {
  it('按 created_at 升序返回同类资源操作链，即使数据库返回乱序', async () => {
    const base = row(1, '2026-11-01 10:00:00');
    const rows = [
      row(3, '2026-11-01 10:02:00'),
      row(1, '2026-11-01 10:00:00'),
      row(2, '2026-11-01 10:01:00'),
    ];
    const execute = vi.fn(async (sql) => (
      /WHERE id = \?/.test(sql) ? [[base], []] : [rows, []]
    ));
    const svc = createAuditSnapshotService({ pool: { execute }, logger });
    const chain = await svc.replay(1);
    expect(chain.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(chain[0].before).toEqual({ id: 1 });
    const replaySql = execute.mock.calls.find(([sql]) => /resource = \?/.test(sql))[0];
    expect(replaySql).toContain('ORDER BY created_at ASC');
  });

  it('基准不存在时报错', async () => {
    const execute = vi.fn(async () => [[], []]);
    const svc = createAuditSnapshotService({ pool: { execute }, logger });
    await expect(svc.replay(999)).rejects.toThrow(/快照不存在/);
  });
});
