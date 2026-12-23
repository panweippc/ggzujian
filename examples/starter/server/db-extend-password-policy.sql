-- 密码生命周期策略：首次强制改密 + 有效期 + 历史密码
-- 幂等：可重复执行；老库升级后应用启动时也会自动补列/建表（services/password-policy.js）
SET @pw_col1 = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'must_change_password');
SET @pw_sql1 = IF(@pw_col1 = 0, 'ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) DEFAULT 1 COMMENT ''首次登录/重置后强制改密；存量账号升级时默认强制改密''', 'SELECT 1');
PREPARE pw_stmt1 FROM @pw_sql1; EXECUTE pw_stmt1; DEALLOCATE PREPARE pw_stmt1;

SET @pw_col2 = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_changed_at');
SET @pw_sql2 = IF(@pw_col2 = 0, 'ALTER TABLE users ADD COLUMN password_changed_at DATETIME DEFAULT NULL COMMENT ''最近一次改密时间''', 'SELECT 1');
PREPARE pw_stmt2 FROM @pw_sql2; EXECUTE pw_stmt2; DEALLOCATE PREPARE pw_stmt2;

CREATE TABLE IF NOT EXISTS password_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_password_history_user (username, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
