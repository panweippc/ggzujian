import { describe, it, expect, vi } from 'vitest';
import {
  resolveRecipientsByOrg, resolveEventOrg, usesOrgExpression,
} from '../services/recipient-resolver.js';

function poolWith({ roleRows = [], userRoles = [], bindings = [] } = {}) {
  return {
    execute: vi.fn(async (sql, params = []) => {
      if (/FROM employees e JOIN roles/.test(sql)) return [roleRows.filter((r) => (r.role === params[0] || r.role === params[1]) && (!params[2] || r.orgId === params[3]))];
      if (/FROM user_roles ur JOIN roles/.test(sql)) return [userRoles.filter((r) => (r.role === params[0] || r.role === params[1]) && (!params[2] || r.orgId === params[3]))];
      if (/FROM user_org_bindings/.test(sql)) return [bindings.filter((b) => b.username === params[0] && b.orgCode === params[1])];
      return [[]];
    }),
  };
}

describe('按辖区动态解析收件人', () => {
  it('事件组织提取：显式 orgId > 主组织 > 唯一可见组织', () => {
    expect(resolveEventOrg({ orgId: 'V2', orgScope: { primaryCode: 'V1' } })).toBe('V2');
    expect(resolveEventOrg({ orgScope: { primaryCode: 'V1', codes: ['V1', 'V2'] } })).toBe('V1');
    expect(resolveEventOrg({ orgScope: { codes: ['V1'] } })).toBe('V1');
    expect(resolveEventOrg({})).toBeNull();
    expect(resolveEventOrg({ orgScope: { codes: ['*'], primaryCode: '*' } })).toBeNull();
  });

  it('role:网格员@org:{data} 只发给该组织的网格员', async () => {
    const pool = poolWith({ roleRows: [
      { username: 'wang_v1', role: '网格员', orgId: 'V1' },
      { username: 'li_v2', role: '网格员', orgId: 'V2' },
    ] });
    const r = await resolveRecipientsByOrg(pool, 'role:网格员@org:{data}', { eventOrg: 'V1' });
    expect(r.users).toEqual(['wang_v1']);
    expect(r.users).not.toContain('li_v2');
    expect(r.skipped).toEqual([]);
  });

  it('指定组织编码：role:书记@org:V2', async () => {
    const pool = poolWith({ roleRows: [
      { username: 'shu_v1', role: '书记', orgId: 'V1' },
      { username: 'shu_v2', role: '书记', orgId: 'V2' },
    ] });
    const r = await resolveRecipientsByOrg(pool, 'role:书记@org:V2', {});
    expect(r.users).toEqual(['shu_v2']);
  });

  it('user:xxx@org:yyy 校验归属，跨组织不加入', async () => {
    const pool = poolWith({ bindings: [{ username: 'zhang', orgCode: 'V1', status: 1 }] });
    const ok = await resolveRecipientsByOrg(pool, 'user:zhang@org:V1', {});
    expect(ok.users).toEqual(['zhang']);
    const bad = await resolveRecipientsByOrg(pool, 'user:zhang@org:V2', {});
    expect(bad.users).toEqual([]);
    expect(bad.skipped[0]).toContain('不属于该组织');
  });

  it('fail-closed：{data} 无组织上下文时跳过，绝不广播或发 admin', async () => {
    const pool = poolWith({ roleRows: [{ username: 'any', role: '网格员', orgId: 'V1' }] });
    const r = await resolveRecipientsByOrg(pool, 'role:网格员@org:{data}', {});
    expect(r.users).toEqual([]);
    expect(r.broadcast).toBe(false);
    expect(r.skipped[0]).toContain('缺少事件组织上下文');
  });

  it('组织无成员时跳过而不发 admin', async () => {
    const pool = poolWith({ roleRows: [] });
    const r = await resolveRecipientsByOrg(pool, 'role:网格员@org:V3', {});
    expect(r.users).toEqual([]);
    expect(r.skipped[0]).toContain('无角色成员');
  });

  it('兼容原语法：用户名 / * / role:admin（无成员兜底 admin）', async () => {
    const pool = poolWith();
    const a = await resolveRecipientsByOrg(pool, 'zhangsan,lisi', {});
    expect(a.users).toEqual(['zhangsan', 'lisi']);
    const b = await resolveRecipientsByOrg(pool, '*', {});
    expect(b.broadcast).toBe(true);
    const c = await resolveRecipientsByOrg(pool, 'role:admin', {});
    expect(c.users).toEqual(['admin']);
  });

  it('role@org:* 允许按全组织角色成员展开', async () => {
    const pool = poolWith({ roleRows: [
      { username: 'wang_v1', role: '网格员', orgId: 'V1' },
      { username: 'li_v2', role: '网格员', orgId: 'V2' },
    ] });
    const r = await resolveRecipientsByOrg(pool, 'role:网格员@org:*', {});
    expect(r.users.sort()).toEqual(['li_v2', 'wang_v1']);
  });

  it('usesOrgExpression 识别辖区语法', () => {
    expect(usesOrgExpression('role:网格员@org:{data}')).toBe(true);
    expect(usesOrgExpression('role:admin')).toBe(false);
    expect(usesOrgExpression('*')).toBe(false);
  });
});
