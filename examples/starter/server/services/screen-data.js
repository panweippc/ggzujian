/**
 * 数据大屏取数服务：按屏聚合所有启用组件引用的报表数据。
 * 同一 reportCode 只查一次，避免秒级刷新把数据库打爆。
 * SQL 只读校验口径与 platform.js 的 assertReadOnly 一致。
 */

/** 只读 SQL 校验：必须是单条 SELECT */
export function assertReadOnly(sql) {
  const s = String(sql || '').trim();
  if (!/^select\s/i.test(s)) throw new Error('报表 SQL 必须以 SELECT 开头');
  if (s.includes(';')) throw new Error('报表 SQL 不允许包含分号或多语句');
  if (/\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|into\s+outfile|load_file)\b/i.test(s)) {
    throw new Error('报表 SQL 含禁止的关键字');
  }
  return s;
}

/**
 * 聚合一个大屏的数据。
 * @returns {Promise<{code, at, data: Record<string, {chartType, columns, rows, error?}>}|null>}
 *          大屏不存在或停用时返回 null
 */
export async function aggregateScreenData(pool, code) {
  const [[cfg]] = await pool.execute('SELECT * FROM screen_configs WHERE code=? AND status=1', [code]);
  if (!cfg) return null;
  const [widgets] = await pool.execute('SELECT * FROM screen_widgets WHERE screenCode=? AND status=1 ORDER BY sort,id', [code]);
  if (!widgets.length) return { code, at: Date.now(), data: {} };

  const codes = [...new Set(widgets.map((w) => w.reportCode))];
  const data = {};
  for (const rc of codes) {
    try {
      const [[def]] = await pool.execute('SELECT * FROM report_definitions WHERE code=?', [rc]);
      if (!def) { data[rc] = { error: `报表 ${rc} 不存在` }; continue; }
      const sql = assertReadOnly(def.sqlTemplate);
      const [rows] = await pool.execute(sql);
      data[rc] = {
        chartType: def.chartType,
        columns: rows.length ? Object.keys(rows[0]) : [],
        rows
      };
    } catch (e) {
      data[rc] = { error: e.message || '查询失败' };
    }
  }
  return { code, at: Date.now(), data };
}
