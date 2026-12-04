/**
 * 组织绑定管理路由（数据权限 / 按辖区分发的公共基座）
 *
 * - GET  /org/my-scope     当前用户可见组织（登录用户自查）
 * - GET  /org/bindings     绑定列表（管理员；?username=&orgCode= 过滤）
 * - POST /org/bindings     设置绑定（管理员；跨村授权即多绑一条）
 * - DELETE /org/bindings/:id 解除绑定（管理员，软删）
 *
 * 业务语义（网格员/村书记、超期通知策略）不在这里，留给项目层配置。
 */
import express from 'express';
import { adminOnly } from '../middleware/role.js';
import { writeAudit } from '../middleware/audit.js';

export function createOrgRouter({ orgScope }) {
  const router = express.Router();
  const poolOf = (req) => req.app.locals.pool;

  /**
   * 行级数据权限验证示例：查询 scope_demo_records。
   * 这里没有手写任何 orgId 过滤——app.locals.pool 已包装，命中白名单表自动注入。
   */
  router.get('/org/demo-records', async (req, res) => {
    try {
      const [rows] = await poolOf(req).execute('SELECT * FROM scope_demo_records ORDER BY id DESC LIMIT 100');
      res.json({ success: true, data: rows, scope: req.orgScope?.codes || [] });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.post('/org/demo-records', adminOnly, async (req, res) => {
    const { orgId, title, detail } = req.body || {};
    if (!orgId || !title) return res.status(400).json({ success: false, message: 'orgId/title 必填' });
    try {
      await poolOf(req).execute(
        'INSERT INTO scope_demo_records (orgId, title, detail, createdBy) VALUES (?,?,?,?)',
        [orgId, title, detail || null, req.user?.name || req.user?.username || '']
      );
      res.json({ success: true, message: '已创建' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.get('/org/my-scope', async (req, res) => {
    try {
      const scope = await orgScope.visibleCodes(req);
      res.json({
        success: true,
        data: {
          codes: scope.codes, types: scope.types,
          primaryCode: scope.primaryCode, roleInOrg: scope.bindings[0]?.roleInOrg || null,
          admin: scope.admin,
          note: scope.codes.length ? undefined : '当前账号未绑定组织，数据权限按 fail-closed 拒绝（管理员除外）',
        },
      });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.get('/org/bindings', adminOnly, async (req, res) => {
    try {
      const rows = await orgScope.listBindings({
        username: req.query.username, orgCode: req.query.orgCode,
      });
      res.json({ success: true, data: rows });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  router.post('/org/bindings', adminOnly, async (req, res) => {
    const { username, orgType, orgCode, isPrimary, roleInOrg } = req.body || {};
    const operator = req.user?.name || req.user?.username || '';
    try {
      await orgScope.setBinding({
        username, orgType, orgCode, isPrimary, roleInOrg, grantedBy: operator,
      });
      await writeAudit(poolOf(req), req, {
        action: 'grant', module: 'org_scope', targetName: `${username}@${orgCode}`,
        detail: `组织绑定/跨村授权 ${username} → ${orgCode}（${roleInOrg || '成员'}）`,
        afterValue: { username, orgType, orgCode, roleInOrg },
      }).catch(() => {});
      res.json({ success: true, message: '绑定已保存' });
    } catch (e) { res.status(400).json({ success: false, message: e.message }); }
  });

  router.delete('/org/bindings/:id', adminOnly, async (req, res) => {
    const operator = req.user?.name || req.user?.username || '';
    try {
      await orgScope.removeBinding(req.params.id, operator);
      await writeAudit(poolOf(req), req, {
        action: 'revoke', module: 'org_scope', targetId: req.params.id,
        detail: `解除组织绑定 ${req.params.id}`,
      }).catch(() => {});
      res.json({ success: true, message: '绑定已解除' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });

  return router;
}

export default createOrgRouter;
