import { describe, it, expect, vi } from 'vitest';
import {
  injectOrgScope, wrapPoolWithScope, scopeStorage, runWithScope,
} from '../services/scope-query.js';

const tables = new Set(['scope_demo_records', 'notifications']);
const village = { codes: ['V1', 'V1-G1'], admin: false };
const town = { codes: ['TOWN', 'V1', 'V1-G1', 'V2'], admin: false };

describe('行级数据权限自动注入', () => {
  it('命中白名单表：注入 orgId IN，参数按占位符位置插入', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records WHERE title=? ORDER BY id LIMIT ?', ['x', 10], village, tables);
    expect(r.injected).toBe(true);
    expect(r.sql).toContain('scope_demo_records.orgId IN (?,?)');
    expect(r.sql).toContain('AND title=?');
    expect(r.args).toEqual(['V1', 'V1-G1', 'x', 10]);
  });

  it('无 WHERE 时补 WHERE', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records', [], village, tables);
    expect(r.sql).toContain('WHERE scope_demo_records.orgId IN (?,?)');
    expect(r.args).toEqual(['V1', 'V1-G1']);
  });

  it('别名表用别名注入', () => {
    const r = injectOrgScope('SELECT s.* FROM scope_demo_records s WHERE s.id>?', [5], village, tables);
    expect(r.sql).toContain('s.orgId IN (?,?)');
  });

  it('JOIN 多张白名单表都注入', () => {
    const r = injectOrgScope(
      'SELECT * FROM scope_demo_records a JOIN notifications b ON a.id=b.id WHERE a.id>?', [1], town, tables
    );
    expect(r.sql).toContain('a.orgId IN (?,?,?,?)');
    expect(r.sql).toContain('b.orgId IN (?,?,?,?)');
    // 两组组织参数（各 4 个）插在原参数 1 之前
    expect(r.args.slice(0, 4)).toEqual(['TOWN', 'V1', 'V1-G1', 'V2']);
    expect(r.args.slice(4, 8)).toEqual(['TOWN', 'V1', 'V1-G1', 'V2']);
    expect(r.args).toHaveLength(1 + 8);
  });

  it('非白名单表不注入', () => {
    const r = injectOrgScope('SELECT * FROM operation_logs', [], village, tables);
    expect(r.injected).toBe(false);
    expect(r.sql).toBe('SELECT * FROM operation_logs');
  });

  it('管理员不注入（看全量）', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records', [], { codes: ['*'], admin: true }, tables);
    expect(r.injected).toBe(false);
  });

  it('fail-closed：无绑定注入恒空条件', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records', [], { codes: [], admin: false }, tables);
    expect(r.sql).toContain('scope_demo_records.orgId IN (?)');
    expect(r.args).toEqual(['__NO_ORG__']);
  });

  it('显式写了 orgId 的查询跳过注入', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records WHERE orgId=?', ['V2'], village, tables);
    expect(r.injected).toBe(false);
    expect(r.args).toEqual(['V2']);
  });

  it('无 scope（非 HTTP 上下文）不注入', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records', [], undefined, tables);
    expect(r.injected).toBe(false);
  });

  it('UPDATE / DELETE 也注入', () => {
    expect(injectOrgScope('UPDATE scope_demo_records SET title=? WHERE id=?', ['a', 1], village, tables).injected).toBe(true);
    expect(injectOrgScope('DELETE FROM scope_demo_records WHERE id=?', [1], village, tables).injected).toBe(true);
  });

  it('自定义列名（org_id）', () => {
    const r = injectOrgScope('SELECT * FROM scope_demo_records WHERE id=?', [1], village, tables, 'org_id');
    expect(r.sql).toContain('scope_demo_records.org_id IN');
  });
});

describe('作用域连接池与异步上下文', () => {
  it('包装 pool：上下文内自动注入，上下文外不注入', async () => {
    const raw = { execute: vi.fn(async (sql, args) => [[{ sql, args }]]) };
    const scoped = wrapPoolWithScope(raw, { tables });
    await runWithScope(village, async () => {
      await scoped.execute('SELECT * FROM scope_demo_records WHERE id=?', [1]);
    });
    expect(raw.execute).toHaveBeenCalledWith(
      expect.stringContaining('orgId IN'), ['V1', 'V1-G1', 1]
    );
    raw.execute.mockClear();
    await scoped.execute('SELECT * FROM scope_demo_records');
    expect(raw.execute).toHaveBeenCalledWith('SELECT * FROM scope_demo_records');
  });

  it('并发请求作用域互不串号', async () => {
    const seen = [];
    const raw = { execute: vi.fn(async (sql, args) => { seen.push(args); return [[]]; }) };
    const scoped = wrapPoolWithScope(raw, { tables });
    await Promise.all([
      runWithScope(village, () => scoped.execute('SELECT * FROM scope_demo_records')),
      runWithScope(town, () => scoped.execute('SELECT * FROM scope_demo_records')),
    ]);
    expect(seen).toHaveLength(2);
    expect(seen.map((a) => a.length).sort()).toEqual([2, 4]);
  });

  it('raw 属性暴露原生 pool 供系统查询绕过', () => {
    const raw = { execute() {}, query() {} };
    const scoped = wrapPoolWithScope(raw, { tables });
    expect(scoped.raw).toBe(raw);
  });
});
