-- ============================================================
-- 新增能力扩展：操作快照 / 配置变更审计 / 归档记录
-- 依赖：db.sql（基础库）
-- 说明：本文件已注册到 scripts/sql-files.mjs，bundle-sql 会自动合入 db-all.sql
-- ============================================================

-- 高危操作上下文快照：用于事后「回放」某资源的操作链
CREATE TABLE IF NOT EXISTS `audit_snapshots` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` VARCHAR(64) NOT NULL DEFAULT '',
  `username` VARCHAR(128) NOT NULL DEFAULT '',
  `action` VARCHAR(128) NOT NULL DEFAULT '',
  `resource` VARCHAR(128) NOT NULL DEFAULT '',
  `resource_id` VARCHAR(128) NOT NULL DEFAULT '',
  `method` VARCHAR(16) NOT NULL DEFAULT '',
  `path` VARCHAR(512) NOT NULL DEFAULT '',
  `ip` VARCHAR(64) NOT NULL DEFAULT '',
  `user_agent` VARCHAR(512) NOT NULL DEFAULT '',
  `snapshot_json` JSON NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_snap_user` (`user_id`),
  KEY `idx_snap_action` (`action`),
  KEY `idx_snap_resource` (`resource`, `resource_id`),
  KEY `idx_snap_time` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='高危操作上下文快照';

-- 配置变更审计：运行时配置的每次修改都留痕，支持回滚
CREATE TABLE IF NOT EXISTS `config_audit` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `config_key` VARCHAR(191) NOT NULL,
  `old_value` TEXT,
  `new_value` TEXT,
  `operator` VARCHAR(128) NOT NULL DEFAULT '',
  `reason` VARCHAR(512) NOT NULL DEFAULT '',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_config_audit_key` (`config_key`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='配置变更审计与回滚依据';

-- 归档运行记录：每次冷热分层归档的文件、行数与校验和
CREATE TABLE IF NOT EXISTS `audit_archive_runs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `file_name` VARCHAR(128) NOT NULL,
  `rows` INT NOT NULL DEFAULT 0,
  `from_time` DATETIME(3) DEFAULT NULL,
  `to_time` DATETIME(3) DEFAULT NULL,
  `sha256` CHAR(64) NOT NULL,
  `purged` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_archive_file` (`file_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='审计归档运行记录';
