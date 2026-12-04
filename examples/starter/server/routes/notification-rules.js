/**
 * 通知规则配置 + 结果回传 API
 * 规则决定「哪些菜单动作要通知、通知谁、走什么通道、是否需要结果回传」。
 */
import express from 'express';
import { adminOnly } from '../middleware/role.js';
import { writeAudit } from '../middleware/audit.js';
import { clearRuleCache } from '../services/notification-bridge.js';
import { sseBus } from '../services/sse-bus.js';

const router = express.Router();

/** 规则列表 */
router.get('/notification-rules', adminOnly, async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const [rows] = await pool.execute('SELECT * FROM notification_rules ORDER BY sort, id');
    res.json({ success: true, data: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/** 新增规则 */
router.post('/notification-rules', adminOnly, async (req, res) => {
  const pool = req.app.locals.pool;
  const b = req.body || {};
  if (!b.code || !b.name) return res.status(400).json({ success: false, message: '编码和名称必填' });
  try {
    await pool.execute(
      `INSERT INTO notification_rules
        (code,name,module,action,recipients,channels,type,titleTemplate,contentTemplate,link,needResult,status,sort)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [b.code, b.name, b.module || '*', b.action || '*', b.recipients || '*',
        b.channels || 'inapp', b.type || 'system', b.titleTemplate || '{name}',
        b.contentTemplate || null, b.link || null, b.needResult ? 1 : 0,
        b.status === 0 ? 0 : 1, +(b.sort || 0)]
    );
    clearRuleCache();
    await writeAudit(pool, req, { action: 'create', module: 'notification_rule', targetName: b.name }).catch(() => {});
    res.json({ success: true, message: '规则已创建' });
  } catch (e) { res.status(400).json({ success: false, message: e.message }); }
});

/** 修改规则 */
router.put('/notification-rules/:id', adminOnly, async (req, res) => {
  const pool = req.app.locals.pool;
  const b = req.body || {};
  try {
    await pool.execute(
      `UPDATE notification_rules SET name=?,module=?,action=?,recipients=?,channels=?,type=?,
        titleTemplate=?,contentTemplate=?,link=?,needResult=?,status=?,sort=? WHERE id=?`,
      [b.name, b.module || '*', b.action || '*', b.recipients || '*', b.channels || 'inapp',
        b.type || 'system', b.titleTemplate || '{name}', b.contentTemplate || null,
        b.link || null, b.needResult ? 1 : 0, b.status === 0 ? 0 : 1, +(b.sort || 0), req.params.id]
    );
    clearRuleCache();
    await writeAudit(pool, req, { action: 'update', module: 'notification_rule', targetName: b.name }).catch(() => {});
    res.json({ success: true, message: '规则已更新' });
  } catch (e) { res.status(400).json({ success: false, message: e.message }); }
});

/** 删除规则 */
router.delete('/notification-rules/:id', adminOnly, async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    await pool.execute('DELETE FROM notification_rules WHERE id=?', [req.params.id]);
    clearRuleCache();
    await writeAudit(pool, req, { action: 'delete', module: 'notification_rule', targetId: req.params.id }).catch(() => {});
    res.json({ success: true, message: '规则已删除' });
  } catch (e) { res.status(400).json({ success: false, message: e.message }); }
});

/**
 * 业务结果回传：业务模块办结后调用，闭环「提交→通知→处理→结果回传」。
 * 支持按 bizId 批量回传，或按 notificationId 单条回传。
 */
router.post('/notifications/result', async (req, res) => {
  const pool = req.app.locals.pool;
  const username = req.user?.name || req.user?.username;
  const { bizId, notificationId, resultStatus, resultDetail, notifyOriginator = true } = req.body || {};
  if (!bizId && !notificationId) return res.status(400).json({ success: false, message: 'bizId 或 notificationId 必填' });
  if (!resultStatus) return res.status(400).json({ success: false, message: 'resultStatus 必填' });
  try {
    let rows = [];
    if (notificationId) {
      const [r] = await pool.execute('SELECT * FROM notifications WHERE id=?', [notificationId]);
      rows = r;
    } else {
      const [r] = await pool.execute('SELECT * FROM notifications WHERE bizId=? AND expectResult=1', [bizId]);
      rows = r;
    }
    if (!rows.length) return res.status(404).json({ success: false, message: '未找到待回传的通知' });

    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    for (const n of rows) {
      await pool.execute(
        'UPDATE notifications SET resultStatus=?, resultDetail=?, resultAt=?, expectResult=0 WHERE id=?',
        [String(resultStatus).slice(0, 32), resultDetail ? String(resultDetail).slice(0, 500) : null, now, n.id]
      );
    }
    // 结果回写给原提交人（originator），形成完整闭环
    if (notifyOriginator) {
      const originator = rows.find((r) => r.originator)?.originator;
      if (originator) {
        const title = `【结果回传】${rows[0].title || bizId || notificationId}`;
        const content = `您提交的业务 ${bizId || ''} 已处理，结果：${resultStatus}${resultDetail ? '。' + resultDetail : ''}`;
        try {
          await pool.execute(
            `INSERT INTO notifications
              (recipient, type, title, content, link, isRead, sourceModule, sourceAction, bizId, originator, expectResult, resultStatus, resultDetail, resultAt, createdAt)
             VALUES (?,?,?,?,?,0,?,?,?,?,0,?,?,?,NOW())`,
            [originator, 'approve', title, content, rows[0].link || '/messages',
              rows[0].sourceModule || null, 'result', rows[0].bizId || bizId || null, originator,
              String(resultStatus).slice(0, 32), resultDetail ? String(resultDetail).slice(0, 500) : null, now]
          );
          sseBus.broadcast('notification', { title, type: 'approve', at: Date.now() }, originator);
        } catch { /* 结果回写失败不影响主流程 */ }
      }
    }
    await writeAudit(pool, req, {
      action: 'approve', module: 'notification', targetName: String(bizId || notificationId),
      detail: `结果回传 ${resultStatus}`,
    }).catch(() => {});
    res.json({ success: true, message: '结果已回传', data: { updated: rows.length } });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

/** 查询待回传的结果（供业务模块轮询） */
router.get('/notifications/pending-results', adminOnly, async (req, res) => {
  const pool = req.app.locals.pool;
  try {
    const [rows] = await pool.execute(
      `SELECT id, bizId, sourceModule, sourceAction, originator, title, createdAt
       FROM notifications WHERE expectResult=1 AND (resultStatus IS NULL OR resultStatus='')
       ORDER BY createdAt DESC LIMIT 200`
    );
    res.json({ success: true, data: rows });
  } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

export default router;
