/**
 * 按辖区动态解析通知收件人（政府场景核心）
 *
 * 在原有「用户名 / role:xxx / *」之上扩展组织表达式：
 *   role:网格员@org:{data}     数据所属组织的网格员角色成员
 *   role:书记@org:V1           指定组织编码的书记角色成员
 *   role:网格员@org:*          所有组织该角色（接近广播，慎用）
 *   user:zhangsan@org:{data}   指定组织下某用户（用于校验其归属，避免跨辖区误发）
 *
 * {data} 由事件携带的数据所属组织替换（bridgeAuditEvent 从 req.orgScope / evt.orgId 取）。
 * fail-closed：组织上下文缺失且表达式要求 @org 时，不解析为全员广播，返回空集合并记录原因，
 * 由通知桥接器跳过发送——避免「超期事件误发给所有人」或「误发给 admin」的辖区泄露。
 */
import { isAdmin } from '../middleware/role.js';

/** 从事件里提取数据所属组织编码 */
export function resolveEventOrg(evt = {}) {
  if (evt.orgId) return String(evt.orgId);
  const scope = evt.orgScope;
  if (scope?.primaryCode && scope.primaryCode !== '*') return String(scope.primaryCode);
  if (Array.isArray(scope?.codes) && scope.codes.length === 1 && scope.codes[0] !== '*') return String(scope.codes[0]);
  return null;
}

/**
 * 解析表达式为 { broadcast, users, skipped }
 * @param raw recipients 字段原文
 * @param ctx { pool, eventOrg }
 */
export async function resolveRecipientsByOrg(pool, raw, ctx = {}) {
  const items = String(raw || '*').split(',').map((s) => s.trim()).filter(Boolean);
  const users = new Set();
  let broadcast = false;
  const skipped = [];

  const queryRole = async (role, orgCode) => {
    // 角色查询：分两种表结构（employees.roleId 单字段 / user_roles 多对多），兼容底座与项目
    const [rows] = await pool.execute(
      `SELECT e.name AS username FROM employees e JOIN roles r ON r.id=e.roleId
       WHERE (r.name=? OR r.code=?) AND (? IS NULL OR e.orgId=?)`,
      [role, role, orgCode || null, orgCode || null]
    ).catch(() => [[]]);
    if (rows.length) return rows.map((r) => r.username);
    const [rows2] = await pool.execute(
      `SELECT ur.username FROM user_roles ur JOIN roles r ON r.id=ur.roleId
       WHERE (r.name=? OR r.code=?) AND (? IS NULL OR ur.orgId=?)`,
      [role, role, orgCode || null, orgCode || null]
    ).catch(() => [[]]);
    return rows2.map((r) => r.username);
  };

  for (const item of items) {
    if (item === '*') { broadcast = true; continue; }

    // 带 @org 的表达式
    const scoped = item.match(/^(role|user):([^@]+)@org:(.+)$/);
    if (scoped) {
      const [, kind, name, orgExpr] = scoped;
      let orgCode = orgExpr;
      if (orgExpr === '{data}') orgCode = ctx.eventOrg || null;
      else if (orgExpr === '{operator}') orgCode = ctx.operatorOrg || null;
      if (!orgCode && orgExpr !== '*') {
        skipped.push(`${item}: 缺少事件组织上下文，按 fail-closed 跳过`);
        continue;
      }
      if (orgExpr === '*') orgCode = null;
      if (kind === 'role') {
        const found = await queryRole(name.trim(), orgCode);
        if (!found.length) skipped.push(`${item}: 该组织下无角色成员`);
        for (const u of found) users.add(u);
      } else {
        // user:xxx@org:yyy —— 校验该用户归属组织后再加入
        const [rows] = await pool.execute(
          'SELECT username FROM user_org_bindings WHERE username=? AND orgCode=? AND status=1',
          [name.trim(), orgCode]
        ).catch(() => [[]]);
        if (!rows.length) skipped.push(`${item}: 用户不属于该组织`);
        else users.add(name.trim());
      }
      continue;
    }

    // 原有语法
    if (item.startsWith('role:')) {
      const role = item.slice(5);
      const found = await queryRole(role, null);
      for (const u of found) users.add(u);
      if (!users.size) users.add('admin'); // 兼容旧行为：无成员兜底 admin（非辖区表达式）
      continue;
    }
    users.add(item);
  }
  return { broadcast, users: [...users], skipped };
}

/** 兼容入口：判断表达式是否使用了辖区语法（供门禁与 UI 提示） */
export function usesOrgExpression(raw) {
  return /(?:role|user):[^@]+@org:/.test(String(raw || ''));
}

export default { resolveRecipientsByOrg, resolveEventOrg, usesOrgExpression };
