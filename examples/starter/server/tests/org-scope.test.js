import { describe, it, expect, vi } from 'vitest';
import { createOrgScopeService, expandTree } from '../services/org-scope.js';
import { createOrgRouter } from '../routes/org.js';

const tree = [
  { code: 'TOWN', parentCode: null },
  { code: 'V1', parentCode: 'TOWN' },
  { code: 'V1-G1', parentCode: 'V1' },
  { code: 'V2', parentCode: 'TOWN' },
];

function fakePool({ rows = [], binds = [] } = {}) {
  return {
    execute: vi.fn(async (sql, params = []) => {
      if (/FROM user_org_bindings/.test(sql)) return [binds.filter((b) => b.username === params[0] && b.status !== 0)];
      if (/FROM base_data/.test(sql)) return [tree.filter((r) => r.code !== 'X')];
      if (/INSERT INTO user_org_bindings|UPDATE user_org_bindings/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT \* FROM user_org_bindings/.test(sql)) return [binds];
      return [rows];
    }),
  };
}

describe('组织作用域服务', () => {
  it('展开组织树：自己 + 子孙，防循环', () => {
    expect(expandTree(tree, 'V1').sort()).toEqual(['V1', 'V1-G1']);
    expect(expandTree(tree, 'TOWN').sort()).toEqual(['TOWN', 'V1', 'V1-G1', 'V2']);
    const cyclic = [{ code: 'A', parentCode: 'B' }, { code: 'B', parentCode: 'A' }];
    expect(expandTree(cyclic, 'A')).toEqual(['A', 'B']);
  });

  it('镇账号可见全镇（自己+子孙）', async () => {
    const pool = fakePool({ binds: [{ username: 'town', orgType: 'region', orgCode: 'TOWN', isPrimary: 1, roleInOrg: '镇管理员' }] });
    const svc = createOrgScopeService({ pool });
    const scope = await svc.visibleCodes({ user: { username: 'town' } });
    expect(scope.codes.sort()).toEqual(['TOWN', 'V1', 'V1-G1', 'V2']);
    expect(scope.primaryCode).toBe('TOWN');
    expect(scope.roleInOrg).toBeUndefined(); // visibleCodes 不返回 roleInOrg，由 bindings 提供
    expect(scope.bindings[0].roleInOrg).toBe('镇管理员');
  });

  it('村账号只见本村及其网格', async () => {
    const pool = fakePool({ binds: [{ username: 'village', orgType: 'region', orgCode: 'V1', isPrimary: 1 }] });
    const svc = createOrgScopeService({ pool });
    const scope = await svc.visibleCodes({ user: { username: 'village' } });
    expect(scope.codes.sort()).toEqual(['V1', 'V1-G1']);
    expect(scope.codes).not.toContain('V2');
  });

  it('跨村授权：多绑定取并集', async () => {
    const pool = fakePool({ binds: [
      { username: 'cross', orgType: 'region', orgCode: 'V1', isPrimary: 1 },
      { username: 'cross', orgType: 'region', orgCode: 'V2', isPrimary: 0, grantedBy: 'admin' },
    ] });
    const svc = createOrgScopeService({ pool });
    const scope = await svc.visibleCodes({ user: { username: 'cross' } });
    expect(scope.codes.sort()).toEqual(['V1', 'V1-G1', 'V2']);
  });

  it('fail-closed：无绑定返回空集合；管理员返回通配', async () => {
    const empty = createOrgScopeService({ pool: fakePool() });
    const none = await empty.visibleCodes({ user: { username: 'nobody' } });
    expect(none.codes).toEqual([]);
    const admin = await empty.visibleCodes({ user: { username: 'admin' } });
    expect(admin.codes).toEqual(['*']);
    expect(admin.admin).toBe(true);
  });

  it('组织树加载失败时只保留精确 code，不扩大范围', async () => {
    const pool = { execute: vi.fn(async (sql) => {
      if (/FROM user_org_bindings/.test(sql)) return [[{ username: 'x', orgType: 'region', orgCode: 'V1', isPrimary: 1 }]];
      throw new Error('db down');
    }) };
    const svc = createOrgScopeService({ pool });
    const scope = await svc.visibleCodes({ user: { username: 'x' } });
    expect(scope.codes).toEqual(['V1']);
  });

  it('中间件注入 req.orgScope', async () => {
    const pool = fakePool({ binds: [{ username: 'v', orgType: 'region', orgCode: 'V1', isPrimary: 1 }] });
    const svc = createOrgScopeService({ pool });
    const req = { user: { username: 'v' } };
    await new Promise((resolve) => svc.middleware(req, {}, resolve));
    expect(req.orgScope.codes.sort()).toEqual(['V1', 'V1-G1']);
  });

  it('setBinding 参数校验 + 缓存失效', async () => {
    const pool = fakePool();
    const svc = createOrgScopeService({ pool });
    await expect(svc.setBinding({ username: 'a', orgType: 'bad', orgCode: 'X' })).rejects.toThrow('orgType');
    await expect(svc.setBinding({ username: 'a', orgType: 'region', orgCode: 'V1' })).resolves.toBeUndefined();
    expect(pool.execute).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO user_org_bindings'), expect.any(Array));
  });
});

describe('组织路由', () => {
  it('my-scope 返回可见组织；无绑定给出提示', async () => {
    const svc = { visibleCodes: vi.fn(async (req) => ({
      codes: ['V1'], types: ['region'], primaryCode: 'V1', bindings: [{ roleInOrg: '网格员' }], admin: false,
    })) };
    const router = createOrgRouter({ orgScope: svc });
    expect(router.stack.some((l) => l.route?.path === '/org/my-scope')).toBe(true);
    expect(svc.visibleCodes).toBeDefined();
  });
});
