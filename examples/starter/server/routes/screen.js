/**
 * 数据大屏路由（配置驱动）
 *
 *   GET    /api/screens                 —— 大屏列表
 *   POST   /api/screens                 —— 新建大屏
 *   PUT    /api/screens/:code           —— 更新大屏
 *   DELETE /api/screens/:code           —— 删除大屏（含组件）
 *   GET    /api/screens/:code           —— 大屏配置 + 组件
 *   GET    /api/screens/:code/data      —— 首屏聚合数据（一次拉全）
 *   GET    /api/screens/:code/widgets   —— 组件列表
 *   POST   /api/screens/:code/widgets   —— 批量保存组件（先删后插）
 *
 * 实时推送由 services/screen-push.js 调度，经 sseBus.broadcast('screen', ...) 广播。
 * 组件通过 reportCode 绑定 report_definitions，SQL 沿用平台只读校验。
 */
import express from 'express';
import { writeAudit } from '../middleware/audit.js';
import { aggregateScreenData } from '../services/screen-data.js';

const router = express.Router();
const poolOf = (req) => req.app.locals.pool;

const jsonParse = (v, fallback) => {
  if (v == null) return fallback;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return fallback; }
};
const ok = (res, data, extra = {}) => res.json({ success: true, data, ...extra });
const err = (res, code, msg) => res.status(code).json({ success: false, message: msg });

const WIDGET_TYPES = new Set(['kpi', 'line', 'bar', 'pie', 'table']);
const CONFIG_FIELDS = ['name', 'title', 'theme', 'width', 'height', 'refreshMs', 'status'];

/* ==================== 大屏 CRUD ==================== */
router.get('/', async (req, res) => {
  try {
    const [rows] = await poolOf(req).execute('SELECT * FROM screen_configs ORDER BY id DESC');
    ok(res, rows);
  } catch (e) { err(res, 500, '读取大屏列表失败：' + e.message); }
});

router.post('/', async (req, res) => {
  const { code, name, title = '', theme = 'tech-dark', width = 1920, height = 1080, refreshMs = 1000, status = 1 } = req.body || {};
  if (!code || !name) return err(res, 400, '编码/名称必填');
  if (!/^[a-zA-Z0-9_-]+$/.test(code)) return err(res, 400, '编码只允许字母数字下划线短横线');
  const ms = Math.max(500, Math.min(Number(refreshMs) || 1000, 60_000));
  try {
    await poolOf(req).execute(
      'INSERT INTO screen_configs (code,name,title,theme,width,height,refreshMs,status) VALUES (?,?,?,?,?,?,?,?)',
      [code, name, title, theme, Number(width) || 1920, Number(height) || 1080, ms, status ? 1 : 0]
    );
    await writeAudit(poolOf(req), req, { action: 'create', module: 'screen', targetName: name, detail: `创建大屏 ${code}` });
    ok(res, { code });
  } catch (e) { err(res, 500, e.code === 'ER_DUP_ENTRY' ? '大屏编码已存在' : '创建失败：' + e.message); }
});

router.put('/:code', async (req, res) => {
  const { code } = req.params;
  const body = req.body || {};
  const fields = CONFIG_FIELDS.filter((f) => body[f] !== undefined);
  if (!fields.length) return err(res, 400, '没有可更新字段');
  if (body.refreshMs !== undefined) body.refreshMs = Math.max(500, Math.min(Number(body.refreshMs) || 1000, 60_000));
  const sets = fields.map((f) => `${f}=?`).join(',');
  try {
    await poolOf(req).execute(`UPDATE screen_configs SET ${sets} WHERE code=?`, [...fields.map((f) => body[f]), code]);
    await writeAudit(poolOf(req), req, { action: 'update', module: 'screen', targetName: code });
    ok(res, { updated: true });
  } catch (e) { err(res, 500, '更新失败：' + e.message); }
});

router.delete('/:code', async (req, res) => {
  const { code } = req.params;
  const pool = poolOf(req);
  try {
    await pool.execute('DELETE FROM screen_widgets WHERE screenCode=?', [code]);
    await pool.execute('DELETE FROM screen_configs WHERE code=?', [code]);
    await writeAudit(pool, req, { action: 'delete', module: 'screen', targetName: code });
    ok(res, { deleted: true });
  } catch (e) { err(res, 500, '删除失败：' + e.message); }
});

/* ==================== 组件配置 ==================== */
router.get('/:code', async (req, res) => {
  try {
    const pool = poolOf(req);
    const [[cfg]] = await pool.execute('SELECT * FROM screen_configs WHERE code=?', [req.params.code]);
    if (!cfg) return err(res, 404, '大屏不存在');
    const [widgets] = await pool.execute('SELECT * FROM screen_widgets WHERE screenCode=? ORDER BY sort,id', [req.params.code]);
    ok(res, {
      ...cfg,
      widgets: widgets.map((w) => ({ ...w, options: jsonParse(w.options, {}) }))
    });
  } catch (e) { err(res, 500, '读取大屏配置失败：' + e.message); }
});

router.get('/:code/widgets', async (req, res) => {
  try {
    const [rows] = await poolOf(req).execute('SELECT * FROM screen_widgets WHERE screenCode=? ORDER BY sort,id', [req.params.code]);
    ok(res, rows.map((w) => ({ ...w, options: jsonParse(w.options, {}) })));
  } catch (e) { err(res, 500, '读取组件失败：' + e.message); }
});

/** 批量保存：先删后插，事务保证一致性；pool 为 mysql2，直接拿 connection 开事务 */
router.post('/:code/widgets', async (req, res) => {
  const { code } = req.params;
  const widgets = req.body?.widgets;
  if (!Array.isArray(widgets)) return err(res, 400, 'widgets 必须是数组');
  const pool = poolOf(req);
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    await conn.execute('DELETE FROM screen_widgets WHERE screenCode=?', [code]);
    for (let i = 0; i < widgets.length; i++) {
      const w = widgets[i] || {};
      if (!WIDGET_TYPES.has(w.type)) throw new Error(`第 ${i + 1} 个组件类型非法：${w.type}`);
      if (!w.reportCode) throw new Error(`第 ${i + 1} 个组件缺少 reportCode`);
      await conn.execute(
        'INSERT INTO screen_widgets (screenCode,type,title,reportCode,x,y,w,h,options,sort,status) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [code, w.type, w.title || w.reportCode, w.reportCode,
         Number(w.x) || 0, Number(w.y) || 0, Number(w.w) || 6, Number(w.h) || 4,
         JSON.stringify(w.options || {}), Number(w.sort) || i + 1, w.status === 0 ? 0 : 1]
      );
    }
    await conn.commit();
    await writeAudit(pool, req, { action: 'update', module: 'screen', targetName: code, detail: `保存 ${widgets.length} 个组件` });
    ok(res, { saved: widgets.length });
  } catch (e) {
    if (conn) { try { await conn.rollback(); } catch {} }
    err(res, 400, '保存组件失败：' + e.message);
  } finally {
    if (conn) conn.release();
  }
});

/* ==================== 首屏聚合数据 ==================== */
router.get('/:code/data', async (req, res) => {
  try {
    const result = await aggregateScreenData(poolOf(req), req.params.code);
    if (!result) return err(res, 404, '大屏不存在或已停用');
    ok(res, result);
  } catch (e) { err(res, 500, '聚合数据失败：' + e.message); }
});

export default router;
