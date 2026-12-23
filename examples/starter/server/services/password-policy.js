/**
 * 密码生命周期策略：首次强制改密 / 有效期 / 历史密码不可复用。
 *
 * 设计：
 * - 幂等建表：服务启动时自动补列/建历史表，老库无需手工改表即可升级；
 * - 策略开关走环境变量，0/false 可关闭单项（便于平滑上线）；
 * - 所有 DB 操作失败时降级放行，避免策略服务自身成为单点故障（同时写告警日志）。
 */
import { verifyPassword } from '@panweippc/auth-kit';

export const PASSWORD_MAX_AGE_DAYS = Number(process.env.PASSWORD_MAX_AGE_DAYS ?? 90);
export const PASSWORD_HISTORY_COUNT = Number(process.env.PASSWORD_HISTORY_COUNT ?? 5);
export const PASSWORD_FORCE_FIRST_CHANGE = process.env.PASSWORD_FORCE_FIRST_CHANGE !== 'false';

const COLUMNS = [
  ['must_change_password', 'TINYINT(1) DEFAULT 1 COMMENT "首次登录/重置后强制改密；存量账号升级时默认强制改密"'],
  ['password_changed_at', 'DATETIME DEFAULT NULL COMMENT "最近一次改密时间"'],
];

let schemaReady = false;

async function hasColumn(pool, col) {
  // 主探测：精确限定当前库（table_schema = DATABASE()），避免同实例多库同名 users 表互相误判。
  // 历史 bug：SHOW COLUMNS ... LIKE ? 的 ? 占位符在 MySQL 下必抛 ER_PARSE_ERROR，
  // 降级到 information_schema 时又漏了 table_schema 过滤 → 别的库有该列就误判"已存在"，
  // 导致当前库策略列压根没建起来，登录网关 catch 静默放行。
  try {
    const [rows] = await pool.execute(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = ?",
      [col]
    );
    return rows.length > 0;
  } catch {
    try {
      // 兼容库无 information_schema 时退回 SHOW COLUMNS：
      // MySQL 的 SHOW ... LIKE 不支持 ? 占位符，col 来自硬编码 COLUMNS 白名单，直接内联
      const [rows] = await pool.execute(`SHOW COLUMNS FROM users LIKE '${col}'`);
      return rows.length > 0;
    } catch {
      return true; // 无法探测时假定已存在，避免启动失败
    }
  }
}

/** 幂等补齐 users 新列 + password_history 表；失败只告警不阻断启动 */
export async function ensurePasswordPolicySchema(pool, logger = console) {
  if (schemaReady) return true;
  try {
    try {
      await pool.execute(`CREATE TABLE IF NOT EXISTS password_history (
        id INT AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(64) NOT NULL,
        password_hash VARCHAR(100) NOT NULL,
        changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_password_history_user (username, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    } catch {
      await pool.execute(`CREATE TABLE IF NOT EXISTS password_history (
        id SERIAL PRIMARY KEY,
        username VARCHAR(64) NOT NULL,
        password_hash VARCHAR(100) NOT NULL,
        changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`);
    }
    for (const [col, ddl] of COLUMNS) {
      if (await hasColumn(pool, col)) continue;
      try {
        await pool.execute(`ALTER TABLE users ADD COLUMN ${col} ${ddl}`);
      } catch (e) {
        // 列已存在（1060 duplicate column）或多实例并发迁移，忽略
        if (!/duplicate column|already exists|1060/i.test(String(e?.message))) throw e;
      }
    }
    schemaReady = true;
    return true;
  } catch (e) {
    logger.warn?.('[password-policy] 策略表初始化失败，相关策略降级放行：' + e.message);
    return false;
  }
}

/** 读取账号密码状态：是否需强制改密、是否已过期 */
export async function getPasswordStatus(pool, username) {
  const [rows] = await pool.execute(
    'SELECT must_change_password, password_changed_at, created_at FROM users WHERE username = ?', [username]
  );
  const u = rows[0];
  if (!u) return null;
  const changedAt = u.password_changed_at || u.created_at || null;
  const days = PASSWORD_MAX_AGE_DAYS > 0 && changedAt
    ? (Date.now() - new Date(changedAt).getTime()) / 86400000
    : 0;
  return {
    mustChange: !!u.must_change_password,
    expired: PASSWORD_MAX_AGE_DAYS > 0 && days >= PASSWORD_MAX_AGE_DAYS,
    daysLeft: PASSWORD_MAX_AGE_DAYS > 0 ? Math.max(0, Math.ceil(PASSWORD_MAX_AGE_DAYS - days)) : null,
    changedAt,
  };
}

/** 服务端强制拦截：除改密/登出外，策略未满足的账号一律 403 */
export function createPasswordPolicyGuard(pool) {
  const ALLOW = new Set(['/user/change-password', '/logout']);
  return async (req, res, next) => {
    if (ALLOW.has(req.path)) return next();
    const username = req.user?.name || req.user?.username;
    if (!username) return next();
    try {
      const st = await getPasswordStatus(pool, username);
      if (st?.mustChange || st?.expired) {
        return res.status(403).json({
          success: false,
          code: 'PASSWORD_CHANGE_REQUIRED',
          mustChangePassword: true,
          passwordExpired: !!st.expired,
          message: st.expired ? '密码已过期，请先修改密码' : '当前为初始密码，请先修改密码',
        });
      }
    } catch { /* 策略查询失败时放行，由日志/自检发现 */ }
    next();
  };
}

/** 历史密码校验：禁止复用最近 N 次密码（含当前密码） */
export async function assertPasswordNotReused(pool, username, plainPassword) {
  if (PASSWORD_HISTORY_COUNT <= 0) return null;
  const [rows] = await pool.execute(
    'SELECT password_hash FROM password_history WHERE username = ? ORDER BY id DESC LIMIT ?',
    [username, PASSWORD_HISTORY_COUNT]
  );
  for (const r of rows) {
    if (verifyPassword(plainPassword, r.password_hash)) return '新密码不能与最近 ' + PASSWORD_HISTORY_COUNT + ' 次使用过的密码相同';
  }
  return null;
}

/**
 * 改密落库：写历史表 + 更新用户 + token_version+1。
 * forceFirst=false 用于用户主动改密（清除强制标记）；重置/新建账号用 true。
 */
export async function recordPasswordChange(pool, { username, newPassword, forceFirst = false, hash }) {
  const pwdHash = hash || String(newPassword);
  if (PASSWORD_HISTORY_COUNT > 0) {
    await pool.execute(
      'INSERT INTO password_history (username, password_hash) VALUES (?, ?)',
      [username, pwdHash]
    );
    const [all] = await pool.execute('SELECT id FROM password_history WHERE username = ? ORDER BY id DESC', [username]);
    for (const row of all.slice(PASSWORD_HISTORY_COUNT)) {
      await pool.execute('DELETE FROM password_history WHERE id = ?', [row.id]);
    }
  }
  await pool.execute(
    'UPDATE users SET password = ?, must_change_password = ?, password_changed_at = NOW(), token_version = token_version + 1 WHERE username = ?',
    [pwdHash, forceFirst && PASSWORD_FORCE_FIRST_CHANGE ? 1 : 0, username]
  );
}

/** 标记新账号/重置账号需要首次改密（不写历史，当前密码本身不参与复用校验） */
export async function markPasswordChangeRequired(pool, username) {
  if (!PASSWORD_FORCE_FIRST_CHANGE) return;
  await pool.execute('UPDATE users SET must_change_password = 1 WHERE username = ?', [username]);
}
