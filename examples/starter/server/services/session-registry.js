/**
 * 在线会话登记与校验（starter 底座）
 *
 * 设计要点：
 * - 不改共享包 auth-kit，会话逻辑全部留在 starter 服务端层，避免影响 qygl/wygl 等其他项目。
 * - token 增加自定义字段 sid（会话表主键），refresh 时透传；旧 token 无 sid 时降级为仅验 tokenVersion，保证向后兼容。
 * - 每个请求校验 sid 对应的会话行是否还在：被踢后该行被删，旧 token 立即 401，且只影响单个会话。
 * - lastActiveAt 节流更新（默认 30s），避免每个请求都写库打爆数据库。
 */
const TOUCH_INTERVAL_MS = 30_000;

/** 从请求里取真实用户名（auth-kit 把归一化后的名字放在 req.user.name） */
function usernameOf(req) {
  return req.user?.name || req.user?.username || '';
}

/**
 * 登录成功后登记会话，返回新建会话 id（作为 token 的 sid）。
 * 失败不阻断登录——会话登记是增强能力，不能因为它把用户挡在门外。
 */
export async function registerSession(pool, { username, tokenVersion = 0, ip = '', userAgent = '' }) {
  try {
    const [r] = await pool.execute(
      'INSERT INTO user_sessions (username, tokenVersion, ipAddress, userAgent) VALUES (?,?,?,?)',
      [username, tokenVersion, String(ip || '').slice(0, 64), String(userAgent || '').slice(0, 255)]
    );
    return r.insertId || null;
  } catch {
    return null;
  }
}

/**
 * 会话校验中间件：sid 存在时校验会话行，节流刷新 lastActiveAt。
 * 旧 token（无 sid）直接放行，交给 auth-kit 原有的 tokenVersion 校验。
 */
export function createSessionGuard(pool, { messages = {} } = {}) {
  const M = { sessionExpired: '会话已结束，请重新登录', ...messages };
  return async function sessionGuard(req, res, next) {
    const sid = req.user?.sid;
    if (!sid) return next();
    const username = usernameOf(req);
    try {
      const [rows] = await pool.execute(
        'SELECT id, tokenVersion, lastActiveAt FROM user_sessions WHERE id=? AND username=?',
        [sid, username]
      );
      const s = rows[0];
      if (!s) return res.status(401).json({ success: false, message: M.sessionExpired, sessionExpired: true });

      // 会话绑定 tokenVersion：改密/管理员重置后旧会话立即失效（与 token 内 ver 双保险）
      const tokenVer = req.user?.ver;
      if (tokenVer !== undefined && s.tokenVersion !== undefined && Number(s.tokenVersion) !== Number(tokenVer)) {
        return res.status(401).json({ success: false, message: M.sessionExpired, sessionExpired: true });
      }

      const last = new Date(s.lastActiveAt).getTime();
      if (!Number.isFinite(last) || Date.now() - last > TOUCH_INTERVAL_MS) {
        await pool.execute('UPDATE user_sessions SET lastActiveAt=NOW() WHERE id=?', [sid]).catch(() => {});
      }
      next();
    } catch {
      // 数据库抖动时降级放行，不让会话增强能力影响主流程
      next();
    }
  };
}

/** 精确踢下线：只删该会话行，不动 users.token_version（不影响该用户其它设备） */
export async function kickSession(pool, { id, username }) {
  const [r] = await pool.execute('DELETE FROM user_sessions WHERE id=? AND username=?', [id, username]);
  return r.affectedRows || 0;
}

/** 用户级全清：改密/禁用用户时调用，删该用户全部会话 */
export async function clearUserSessions(pool, username) {
  const [r] = await pool.execute('DELETE FROM user_sessions WHERE username=?', [username]);
  return r.affectedRows || 0;
}

/** 清理过期会话（超过 ttlMs 未活跃），供定时任务调用 */
export async function purgeStaleSessions(pool, ttlMs = 7 * 24 * 60 * 60 * 1000) {
  const [r] = await pool.execute(
    'DELETE FROM user_sessions WHERE lastActiveAt < DATE_SUB(NOW(), INTERVAL ? SECOND)',
    [Math.floor(ttlMs / 1000)]
  );
  return r.affectedRows || 0;
}
