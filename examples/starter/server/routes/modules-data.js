/**
 * 通用模块数据路由（配置驱动的业务模块基座）
 *
 * 为 starter 中的「公告/日程/报表/连接管理/密钥台账/权限申请/主题/首页编排」等
 * 轻量业务模块提供统一的持久化 CRUD，数据落在 app_configs 表（category='module'），
 * 零数据库迁移、复用已有审计与版本历史机制。
 *
 * 约定：
 *   configKey = `mod:<module>:<id>`；configValue = 该条记录的 JSON 字符串
 *   GET    /api/modules/:module              列出该模块全部记录
 *   GET    /api/modules/:module/:id          单条记录
 *   POST   /api/modules/:module              新增（id 服务端生成，返回 { id }）
 *   PUT    /api/modules/:module/:id          更新整条记录
 *   DELETE /api/modules/:module/:id          删除
 *   POST   /api/modules/:module/seed         批量写入初始数据（仅当模块为空时生效）
 *
 * 模块名白名单固定，前端无法创建任意 category，避免污染系统配置。
 */
import express from 'express';
import { adminOnly } from '../middleware/role.js';
import { writeAudit } from '../middleware/audit.js';

const MODULES = new Set([
  'announcement',   // 公告管理
  'calendar',       // 日程日历
  'report',         // 报表设计器
  'datasource',     // 数据库连接管理
  'key-rotation',   // 密钥轮换台账
  'access-request', // 权限申请审批
  'home-cards',     // 首页卡片编排
]);

const CAT = 'module';
const cfgKey = (module, id) => `mod:${module}:${id}`;
const parse = (v) => { try { return JSON.parse(v); } catch { return null; } };

export function createModulesRouter() {
  const router = express.Router();
  const poolOf = (req) => req.app.locals.pool;
  const valid = (module, res) => {
    if (!MODULES.has(module)) { res.status(400).json({ success: false, message: `未知模块 ${module}` }); return false; }
    return true;
  };

  router.get('/modules/:module', async (req, res) => {
    const { module } = req.params;
    if (!valid(module, res)) return;
    try {
      const prefix = `mod:${module}:`;
      const [rows] = await poolOf(req).execute(
        'SELECT configKey, configValue, updatedAt FROM app_configs WHERE category=? AND configKey LIKE ? ORDER BY configKey',
        [CAT, prefix + '%']
      );
      const data = rows.map((r) => ({ id: r.configKey.slice(prefix.length), updatedAt: r.updatedAt, ...(parse(r.configValue) || {}) }));
      res.json({ success: true, data });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.get('/modules/:module/:id', async (req, res) => {
    const { module, id } = req.params;
    if (!valid(module, res)) return;
    try {
      const [rows] = await poolOf(req).execute(
        'SELECT configValue FROM app_configs WHERE configKey=? AND category=?',
        [cfgKey(module, id), CAT]
      );
      if (!rows.length) return res.status(404).json({ success: false, message: '记录不存在' });
      res.json({ success: true, data: { id, ...(parse(rows[0].configValue) || {}) } });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.post('/modules/:module', adminOnly, async (req, res) => {
    const { module } = req.params;
    if (!valid(module, res)) return;
    const payload = { ...(req.body || {}) };
    delete payload.id;
    const id = String(payload.code || payload.key || Date.now()) + '-' + Math.random().toString(36).slice(2, 7);
    try {
      await poolOf(req).execute(
        'INSERT INTO app_configs (configKey, configValue, category, env, description, version, updatedBy) VALUES (?,?,?,?,?,1,?)',
        [cfgKey(module, id), JSON.stringify(payload), CAT, 'dev', `${module} 模块记录`, req.user?.name || req.user?.username || '']
      );
      await writeAudit(poolOf(req), req, { action: 'create', module, targetId: id, detail: `新增 ${module} 记录` });
      res.json({ success: true, data: { id } });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.put('/modules/:module/:id', adminOnly, async (req, res) => {
    const { module, id } = req.params;
    if (!valid(module, res)) return;
    const payload = { ...(req.body || {}) };
    delete payload.id;
    try {
      const [r] = await poolOf(req).execute(
        'UPDATE app_configs SET configValue=?, updatedBy=?, version=version+1 WHERE configKey=? AND category=?',
        [JSON.stringify(payload), req.user?.name || req.user?.username || '', cfgKey(module, id), CAT]
      );
      if (!r.affectedRows) return res.status(404).json({ success: false, message: '记录不存在' });
      await writeAudit(poolOf(req), req, { action: 'update', module, targetId: id, detail: `更新 ${module} 记录` });
      res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.delete('/modules/:module/:id', adminOnly, async (req, res) => {
    const { module, id } = req.params;
    if (!valid(module, res)) return;
    try {
      const [r] = await poolOf(req).execute(
        'DELETE FROM app_configs WHERE configKey=? AND category=?',
        [cfgKey(module, id), CAT]
      );
      if (!r.affectedRows) return res.status(404).json({ success: false, message: '记录不存在' });
      await writeAudit(poolOf(req), req, { action: 'delete', module, targetId: id, detail: `删除 ${module} 记录` });
      res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.post('/modules/:module/seed', adminOnly, async (req, res) => {
    const { module } = req.params;
    if (!valid(module, res)) return;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    try {
      const [exist] = await poolOf(req).execute(
        'SELECT COUNT(*) AS n FROM app_configs WHERE category=? AND configKey LIKE ?',
        [CAT, `mod:${module}:%`]
      );
      if (exist[0].n > 0) return res.json({ success: true, skipped: true, message: '模块已有数据，跳过初始化' });
      let added = 0;
      for (const it of items) {
        const payload = { ...it }; delete payload.id;
        const id = String(payload.code || payload.key || added) + '-' + Math.random().toString(36).slice(2, 6);
        await poolOf(req).execute(
          'INSERT INTO app_configs (configKey, configValue, category, env, description, version, updatedBy) VALUES (?,?,?,?,?,1,?)',
          [cfgKey(module, id), JSON.stringify(payload), CAT, 'dev', `${module} 初始数据`, 'system']
        );
        added++;
      }
      await writeAudit(poolOf(req), req, { action: 'create', module, targetId: module, detail: `初始化 ${module} 示例数据 ${added} 条` });
      res.json({ success: true, added });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  return router;
}

export { MODULES as MODULE_DATA_MODULES };
