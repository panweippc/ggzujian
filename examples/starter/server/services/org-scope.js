/**
 * 组织作用域服务（数据权限的公共基座，P0）
 *
 * 只做三件事，不含任何项目业务语义：
 *  1. 用户 ↔ 组织绑定（绑定 base_data.type/code；一个人可绑多个组织，支持跨村授权）
 *  2. 组织树展开（给一个 code，返回自己 + 所有子孙；镇账号自然覆盖全镇）
 *  3. 请求上下文注入（req.orgScope：可见组织编码集合），供第二批 scopeQuery 自动注入过滤
 *
 * 安全约定（fail-closed）：绑定缺失/查询失败时 visibleCodes 返回空集合，
 * 调用方必须据此拒绝数据访问，绝不能"没配置就放行"。管理员由 isAdmin 显式放行。
 */
import { isAdmin } from '../middleware/role.js';
import { runWithScope } from './scope-query.js';

/** 递归展开组织树；返回 [code, ...子孙]；防止循环引用（parentCode 成环） */
export function expandTree(rows, rootCode) {
  const children = new Map();
  for (const r of rows || []) {
    const parent = r.parentCode || '';
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(r.code);
  }
  const out = [];
  const seen = new Set();
  const stack = [rootCode];
  while (stack.length) {
    const code = stack.pop();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
    for (const child of children.get(code) || []) if (!seen.has(child)) stack.push(child);
  }
  return out;
}

export function createOrgScopeService({ pool, logger, cacheMs = 60_000 }) {
  const log = logger || console;
  const treeCache = new Map(); // type -> { at, codes }
  const bindingCache = new Map(); // username -> { at, rows }

  /** 加载某类型组织树的全部节点（缓存） */
  async function loadTree(type) {
    const hit = treeCache.get(type);
    const now = Date.now();
    if (hit && now - hit.at < cacheMs) return hit.rows;
    const [rows] = await pool.execute(
      'SELECT code, parentCode FROM base_data WHERE type=? AND status=1', [type]
    );
    treeCache.set(type, { at: now, rows });
    return rows;
  }

  /** 用户绑定（缓存）；失效用 clearCache */
  async function bindingsOf(username) {
    const hit = bindingCache.get(username);
    const now = Date.now();
    if (hit && now - hit.at < cacheMs) return hit.rows;
    const [rows] = await pool.execute(
      `SELECT id, username, orgType, orgCode, isPrimary, roleInOrg, status, grantedBy
       FROM user_org_bindings WHERE username=? AND status=1`, [username]
    );
    bindingCache.set(username, { at: now, rows });
    return rows;
  }

  function clearCache(username) {
    if (username) bindingCache.delete(username);
    else { bindingCache.clear(); treeCache.clear(); }
  }

  /**
   * 计算用户可见组织编码集合（自己绑定 + 子孙；多绑定取并集）
   * @returns {{ codes:string[], types:string[], primaryCode:string|null, bindings:Array, admin:boolean }}
   */
  async function visibleCodes(reqOrUsername) {
    const req = typeof reqOrUsername === 'object' ? reqOrUsername : null;
    const username = req ? (req.user?.name || req.user?.username || '') : String(reqOrUsername || '');
    if (!username) return { codes: [], types: [], primaryCode: null, bindings: [], admin: false };
    if (req && isAdmin(req)) {
      return { codes: ['*'], types: [], primaryCode: '*', bindings: [], admin: true };
    }
    let binds;
    try { binds = await bindingsOf(username); }
    catch (e) {
      log.warn?.('[org-scope] 绑定查询失败，按 fail-closed 返回空集合:', e.message);
      return { codes: [], types: [], primaryCode: null, bindings: [], admin: false };
    }
    if (!binds.length) return { codes: [], types: [], primaryCode: null, bindings: [], admin: false };

    const codes = new Set();
    const types = new Set();
    for (const b of binds) {
      types.add(b.orgType);
      try {
        const tree = await loadTree(b.orgType);
        for (const code of expandTree(tree, b.orgCode)) codes.add(code);
      } catch (e) {
        log.warn?.('[org-scope] 组织树加载失败:', b.orgType, e.message);
        // 单棵树失败时至少保留绑定本身，避免组织表缺失导致完全不可用；
        // 但仍只覆盖精确 code，不扩大范围。
        codes.add(b.orgCode);
      }
    }
    const primary = binds.find((b) => b.isPrimary) || binds[0];
    return {
      codes: [...codes], types: [...types],
      primaryCode: primary?.orgCode || null,
      primaryType: primary?.orgType || null,
      bindings: binds, admin: false,
    };
  }

  /** 请求上下文中间件：挂 req.orgScope；后续 scopeQuery 直接读取，无需重复查库 */
  async function middleware(req, _res, next) {
    try {
      req.orgScope = await visibleCodes(req);
    } catch (e) {
      log.warn?.('[org-scope] 上下文注入失败，按 fail-closed 置空:', e.message);
      req.orgScope = { codes: [], types: [], primaryCode: null, bindings: [], admin: false };
    }
    // 承载到 AsyncLocalStorage：同链路内所有 req.app.locals.pool 查询自动注入 org_id 过滤
    return runWithScope(req.orgScope, next);
  }

  /** 管理端：设置绑定（可跨村授权，grantedBy 记录授权人） */
  async function setBinding({ username, orgType, orgCode, isPrimary, roleInOrg, grantedBy }) {
    if (!username || !orgType || !orgCode) throw new Error('username/orgType/orgCode 必填');
    if (!['organization', 'region', 'industry'].includes(orgType)) throw new Error('orgType 不合法');
    await pool.execute(
      `INSERT INTO user_org_bindings (username, orgType, orgCode, isPrimary, roleInOrg, status, grantedBy)
       VALUES (?,?,?,?,?,1,?)
       ON DUPLICATE KEY UPDATE isPrimary=VALUES(isPrimary), roleInOrg=VALUES(roleInOrg),
         status=1, grantedBy=VALUES(grantedBy)`,
      [username, orgType, String(orgCode).slice(0, 64), isPrimary ? 1 : 0,
        roleInOrg ? String(roleInOrg).slice(0, 64) : null, grantedBy || null]
    );
    clearCache(username);
  }

  /** 管理端：解除绑定（软删，保留审计痕迹） */
  async function removeBinding(id, operator) {
    await pool.execute(
      'UPDATE user_org_bindings SET status=0, grantedBy=? WHERE id=?', [operator || null, id]
    );
    clearCache();
  }

  async function listBindings({ username, orgCode } = {}) {
    const clauses = ['status=1'];
    const params = [];
    if (username) { clauses.push('username=?'); params.push(username); }
    if (orgCode) { clauses.push('orgCode=?'); params.push(orgCode); }
    const [rows] = await pool.execute(
      `SELECT * FROM user_org_bindings WHERE ${clauses.join(' AND ')} ORDER BY username, isPrimary DESC, id`,
      params
    );
    return rows;
  }

  return { visibleCodes, middleware, setBinding, removeBinding, listBindings, clearCache, expandTree };
}

export default createOrgScopeService;
