/**
 * 查询参数与条件构造辅助（零依赖 ESM）
 *
 * 收口分页解析，避免各路由默认值/上限不一致；条件构造一律参数化，防 SQL 注入。
 */

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;

/** 取正整数并钳制上限；非法值（含空串、小数、负数）回退默认值 */
function positiveInt(value, fallback, max) {
  let n;
  if (typeof value === 'number') n = Number.isInteger(value) ? value : NaN;
  else if (typeof value === 'string' && /^\d+$/.test(value.trim())) n = Number(value.trim());
  else n = NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : Math.min(fallback, max);
}

/**
 * 解析分页参数
 * @param {object} query 请求 query（req.query）
 * @param {object} opts 可覆盖 defaultPageSize / maxPageSize（上限仍受 100 约束）
 * @returns {{page:number, pageSize:number, offset:number, limit:number}}
 */
export function parsePagination(query = {}, opts = {}) {
  const maxPageSize = positiveInt(opts.maxPageSize, MAX_PAGE_SIZE, MAX_PAGE_SIZE);
  const defaultPageSize = positiveInt(opts.defaultPageSize, DEFAULT_PAGE_SIZE, maxPageSize);
  const page = positiveInt(query?.page, 1, Number.MAX_SAFE_INTEGER);
  const pageSize = positiveInt(query?.pageSize, defaultPageSize, maxPageSize);
  return { page, pageSize, offset: (page - 1) * pageSize, limit: pageSize };
}

/**
 * 把条件对象转成 WHERE 子句与参数数组
 * 跳过 undefined / null / 空串；字段名只允许标识符（含点号别名），值一律走占位符。
 * @returns {{sql:string, where:string, params:Array, values:Array}}
 */
export function buildWhere(conditions = {}) {
  const params = [];
  const clauses = [];
  for (const [field, value] of Object.entries(conditions || {})) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    if (!FIELD_RE.test(field)) continue;
    clauses.push(`${field} = ?`);
    params.push(value);
  }
  const sql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return { sql, where: sql, params, values: params };
}
