/**
 * 行级数据权限自动注入（第二批核心）
 *
 * 设计：不要求每个接口手写过滤。业务路由继续用 req.app.locals.pool，
 * 本模块把连接池包装成「作用域连接池」：命中注册表（有 org_id 列）的 SELECT/UPDATE/DELETE
 * 自动追加 `orgId IN (可见组织)`（列名可配置）；未命中或显式写了 orgId 的查询保持原样。
 *
 * 并发安全：当前请求的可见组织集合放在 AsyncLocalStorage，异步链路自动继承，互不串号。
 * fail-closed：HTTP 请求上下文里未绑定组织时注入 `org_id IN ('__NO_ORG__')`（恒空），查不到数据；
 *              非 HTTP 上下文（启动脚本/定时任务/内部查询）不注入，避免系统功能被误伤。
 * 管理员：scope.admin=true 时不注入，看到全量。
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export const scopeStorage = new AsyncLocalStorage();

const SQL_KEYWORDS = new Set([
  'WHERE', 'ON', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'FULL', 'CROSS', 'JOIN',
  'GROUP', 'ORDER', 'LIMIT', 'HAVING', 'UNION', 'SET', 'VALUES', 'AS', 'FOR',
]);
const TAIL_RE = /\b(?:ORDER\s+BY|GROUP\s+BY|HAVING|LIMIT|UNION|FOR\s+UPDATE)\b|;/i;

/**
 * 把可见组织条件注入 SQL。
 * @returns {{sql:string, args:Array|undefined, injected:boolean, tables:string[]}}
 */
export function injectOrgScope(sql, args, scope, tables, orgColumn = 'orgId') {
  const out = { sql, args, injected: false, tables: [] };
  if (typeof sql !== 'string' || !scope || scope.admin || !tables?.size) return out;
  // 显式写了 orgId 的查询由业务自己负责，不重复注入（兼容自定义复杂查询）
  if (new RegExp(`\\b${orgColumn}\\b`, 'i').test(sql)) return out;
  if (!/\b(?:SELECT|UPDATE|DELETE)\b/i.test(sql)) return out;

  const aliases = [];
  const re = /\b(?:FROM|JOIN|UPDATE)\s+`?([A-Za-z_][A-Za-z0-9_]*)`?(?:\s+(?:AS\s+)?`?([A-Za-z_][A-Za-z0-9_]*)`?)?/gi;
  let m;
  while ((m = re.exec(sql))) {
    const table = m[1];
    if (!tables.has(table)) continue;
    let alias = m[2];
    if (alias && SQL_KEYWORDS.has(alias.toUpperCase())) alias = null;
    aliases.push(alias || table);
    out.tables.push(table);
  }
  if (!aliases.length) return out;

  const codes = (scope.codes || []).filter(Boolean);
  const safeCodes = codes.length ? codes : ['__NO_ORG__']; // fail-closed 恒空值
  const placeholders = safeCodes.map(() => '?').join(',');
  const condition = aliases.map((a) => `${a}.${orgColumn} IN (${placeholders})`).join(' AND ');

  const params = args === undefined ? [] : Array.isArray(args) ? [...args] : [args];
  const where = /\bWHERE\b/i.exec(sql);
  let insertAt;
  let prefix;
  let clause;
  if (where) {
    insertAt = where.index + where[0].length;
    prefix = sql.slice(0, insertAt);
    clause = ` ${condition} AND `; // 已有 WHERE：注入条件后必须接 AND 连接原条件
  } else {
    const tail = TAIL_RE.exec(sql);
    insertAt = tail ? tail.index : sql.length;
    prefix = sql.slice(0, insertAt);
    clause = ` WHERE ${condition} `;
  }
  const before = (prefix.match(/\?/g) || []).length;
  // 每张命中表各占一组占位符：JOIN 多表时必须补齐，否则 SQL 问号与参数数量不匹配
  const injectedCodes = aliases.flatMap(() => safeCodes);
  out.sql = `${prefix}${clause}${sql.slice(insertAt).replace(/^\s+/, '')}`;
  out.args = [...params.slice(0, before), ...injectedCodes, ...params.slice(before)];
  out.injected = true;
  return out;
}

/**
 * 创建作用域连接池（接口与原生 pool 一致：execute/query）
 * @param tables 需要行级过滤的表名集合（这些表必须有 org_id 列）
 */
export function wrapPoolWithScope(pool, { tables = [], logger, orgColumn = 'orgId' } = {}) {
  const tableSet = new Set(tables);
  const log = logger || console;
  const apply = (method) => (sql, args) => {
    const scope = scopeStorage.getStore();
    const r = injectOrgScope(sql, args, scope, tableSet, orgColumn);
    if (r.injected && log.debug) log.debug(`[scope-query] 注入 ${r.tables.join(',')} 组织过滤`);
    return r.args === undefined
      ? pool[method](r.sql)
      : pool[method](r.sql, r.args);
  };
  return {
    execute: apply('execute'),
    query: apply('query'),
    raw: pool, // 内部/系统查询显式绕过
  };
}

/** 供中间件调用：在异步上下文里承载本次请求的组织可见范围 */
export function runWithScope(scope, next) {
  return scopeStorage.run(scope, next);
}

export default { scopeStorage, injectOrgScope, wrapPoolWithScope, runWithScope };
