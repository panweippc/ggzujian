-- starter 建库脚本（dameng / 达梦 DM（PG 兼容模式；部分语法以真机验证为准））

-- 由 scripts/generate-dialect-ddl.mjs 自动生成，请勿手工编辑；修改源脚本后重新生成。

-- ⚠️ 未经真机验证，执行前请先在小库演练。


-- ===== db.sql =====

-- 新项目最小表结构：公共包不建表，由业务项目自己创建
-- 密码用 bcrypt 哈希，可通过 node -e "import('@panweippc/auth-kit').then(m=>console.log(m.hashPassword('你的密码')))" 生成
-- ⚠️ 导入必须带编码参数：psql -d <database> -f sql/dialect/dameng.sql

CREATE TABLE IF NOT EXISTS users (
  id INT PRIMARY KEY IDENTITY(1,1),
  username VARCHAR(64) NOT NULL UNIQUE,
  password VARCHAR(100) NOT NULL,
  role VARCHAR(64) DEFAULT 'user',
  token_version INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS operation_logs (
  id INT PRIMARY KEY IDENTITY(1,1),
  userId VARCHAR(64) DEFAULT '',
  username VARCHAR(64) DEFAULT '',
  action VARCHAR(64) DEFAULT '',
  module VARCHAR(64) DEFAULT '',
  targetId VARCHAR(64) DEFAULT NULL,
  targetName VARCHAR(128) DEFAULT NULL,
  detail TEXT,
  beforeValue TEXT,
  afterValue TEXT,
  ipAddress VARCHAR(64) DEFAULT '',
  traceId VARCHAR(64) DEFAULT NULL,
  requestBody TEXT,
  responseResult TEXT,
  durationMs INT DEFAULT 0,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 老库幂等补列：已存在的 operation_logs 表自动补齐网关新增字段
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @db := DATABASE();
-- SET @c_trace = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='operation_logs' AND COLUMN_NAME='traceId');
-- SET @sql_trace = IF(@c_trace=0, 'ALTER TABLE operation_logs ADD COLUMN traceId VARCHAR(64) DEFAULT NULL COMMENT''全链路追踪ID''', 'SELECT 1');
-- PREPARE st_trace FROM @sql_trace; EXECUTE st_trace; DEALLOCATE PREPARE st_trace;
-- SET @c_req = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='operation_logs' AND COLUMN_NAME='requestBody');
-- SET @sql_req = IF(@c_req=0, 'ALTER TABLE operation_logs ADD COLUMN requestBody TEXT', 'SELECT 1');
-- PREPARE st_req FROM @sql_req; EXECUTE st_req; DEALLOCATE PREPARE st_req;
-- SET @c_res = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='operation_logs' AND COLUMN_NAME='responseResult');
-- SET @sql_res = IF(@c_res=0, 'ALTER TABLE operation_logs ADD COLUMN responseResult TEXT', 'SELECT 1');
-- PREPARE st_res FROM @sql_res; EXECUTE st_res; DEALLOCATE PREPARE st_res;
-- SET @c_dur = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='operation_logs' AND COLUMN_NAME='durationMs');
-- SET @sql_dur = IF(@c_dur=0, 'ALTER TABLE operation_logs ADD COLUMN durationMs INT DEFAULT 0', 'SELECT 1');
-- PREPARE st_dur FROM @sql_dur; EXECUTE st_dur; DEALLOCATE PREPARE st_dur;

-- 默认管理员（密码哈希仅为示例，真实项目请替换）
-- INSERT INTO users(username, password, role) VALUES('admin', '$2a$10$替换为你生成的bcrypt哈希', 'admin');

-- ===== dameng 索引/约束/注释 =====
COMMENT ON COLUMN users.password IS 'bcrypt 哈希，前 12 位作为 token 指纹';
COMMENT ON COLUMN users.role IS '角色名，签发到 token';
COMMENT ON COLUMN users.token_version IS '会话版本，改密/踢下线时 +1';
COMMENT ON COLUMN operation_logs.traceid IS '全链路追踪ID，贯穿请求/日志/响应头';
COMMENT ON COLUMN operation_logs.requestbody IS '请求参数（敏感字段已打码）';
COMMENT ON COLUMN operation_logs.responseresult IS '响应结果（敏感字段已打码）';
COMMENT ON COLUMN operation_logs.durationms IS '接口耗时（毫秒）';
CREATE INDEX idx_log_trace ON operation_logs (traceid);

-- ===== db-extend-system.sql =====

-- 系统管理扩展表（从 qygl 迁移，供用户管理/角色管理/数据备份使用）
-- 注意：users 表沿用 starter 自带结构（bcrypt + token_version），不要覆盖
-- 执行: psql -d <database> -f sql/dialect/dameng.sql
-- ⚠️ Windows 下 mysql 客户端默认按 GBK 解读文件，不加 --default-character-set=utf8mb4 会全部变乱码

CREATE TABLE IF NOT EXISTS departments (
  id INT PRIMARY KEY IDENTITY(1,1),
  name VARCHAR(50) NOT NULL UNIQUE,
  code VARCHAR(50) NOT NULL UNIQUE,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT '启用',
  createdAt TIMESTAMP NOT NULL,
  updatedAt TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id INT PRIMARY KEY IDENTITY(1,1),
  name VARCHAR(50) NOT NULL,
  code VARCHAR(50) NOT NULL UNIQUE,
  description TEXT,
  status VARCHAR(20) NOT NULL DEFAULT '启用',
  dataScope VARCHAR(20) NOT NULL DEFAULT 'all',
  createdAt TIMESTAMP NOT NULL,
  updatedAt TIMESTAMP NOT NULL
);

-- 幂等补列：老库 roles 无 dataScope 时自动加
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @has_scope = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'roles' AND COLUMN_NAME = 'dataScope');
-- SET @add_scope = IF(@has_scope = 0, 'ALTER TABLE roles ADD COLUMN dataScope VARCHAR(20) NOT NULL DEFAULT ''all'' COMMENT ''数据范围: all/dept/self''', 'SELECT 1');
-- PREPARE stmt_scope FROM @add_scope;
-- EXECUTE stmt_scope;
-- DEALLOCATE PREPARE stmt_scope;

CREATE TABLE IF NOT EXISTS employees (
  id INT PRIMARY KEY IDENTITY(1,1),
  name VARCHAR(50) NOT NULL UNIQUE,
  department VARCHAR(50) NOT NULL,
  position VARCHAR(50) NOT NULL DEFAULT '',
  email VARCHAR(100) NOT NULL DEFAULT '',
  phone VARCHAR(30) NOT NULL DEFAULT '',
  entryDate TIMESTAMP NOT NULL,
  createdAt TIMESTAMP NOT NULL,
  status VARCHAR(20) DEFAULT '在职',
  employeeType VARCHAR(20) DEFAULT '正式员工',
  education VARCHAR(20) DEFAULT NULL,
  birthDate DATE DEFAULT NULL,
  idCard VARCHAR(18) DEFAULT NULL,
  address VARCHAR(255) DEFAULT NULL,
  emergencyContact VARCHAR(50) DEFAULT NULL,
  emergencyPhone VARCHAR(30) DEFAULT NULL,
  parentDepartmentId INT DEFAULT NULL,
  level INT DEFAULT 1,
  roleId INT DEFAULT NULL,
  avatar VARCHAR(255) DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS menus (
  id INT PRIMARY KEY IDENTITY(1,1),
  parentId INT DEFAULT 0,
  name VARCHAR(100) NOT NULL,
  path VARCHAR(255) NOT NULL,
  component VARCHAR(100) DEFAULT NULL,
  icon VARCHAR(100) DEFAULT NULL,
  sort INT DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT '启用',
  createdAt TIMESTAMP NOT NULL,
  updatedAt TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  id INT PRIMARY KEY IDENTITY(1,1),
  roleId INT NOT NULL,
  menuId INT NOT NULL,
  createdAt TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS role_button_permissions (
  id INT PRIMARY KEY IDENTITY(1,1),
  roleId INT NOT NULL,
  menuId INT NOT NULL,
  buttonKey VARCHAR(100) NOT NULL,
  createdAt TIMESTAMP NOT NULL
);

-- ============ 演示数据（幂等，可重复执行）============

INSERT IGNORE INTO departments (id, name, code, description, status, createdAt, updatedAt) VALUES
(1, '技术部', 'tech', '负责系统开发和维护', '启用', NOW(), NOW()),
(2, '销售部', 'sales', '负责产品销售和客户管理', '启用', NOW(), NOW()),
(3, '财务部', 'finance', '负责财务管理和会计核算', '启用', NOW(), NOW()),
(4, '人力资源部', 'hr', '负责人力资源和员工培训', '启用', NOW(), NOW()),
(5, '管理部门', 'management', '公司管理层', '启用', NOW(), NOW());

INSERT IGNORE INTO roles (id, name, code, description, status, dataScope, createdAt, updatedAt) VALUES
(1, '系统管理员', 'admin', '系统超级管理员，拥有所有权限', '启用', 'all', NOW(), NOW()),
(2, '普通员工', 'employee', '普通员工角色', '启用', 'self', NOW(), NOW()),
(3, '部门经理', 'manager', '部门管理角色', '启用', 'dept', NOW(), NOW());

-- 幂等刷新 dataScope（老库 IGNORE 不会覆盖已存在角色，需显式 UPDATE 一次）
UPDATE roles SET dataScope = CASE code
  WHEN 'admin' THEN 'all' WHEN 'employee' THEN 'self' WHEN 'manager' THEN 'dept'
  ELSE dataScope END
WHERE code IN ('admin','employee','manager') AND dataScope = 'all' AND code <> 'admin';

-- 菜单：与前端 SIDE_MENUS 的 10 个路由对齐（id 必须一致，权限分配靠 menuId）
INSERT IGNORE INTO menus (id, parentId, name, path, component, icon, sort, status, createdAt, updatedAt) VALUES
(1, 0, '工作台', '/', 'HomeView', 'home', 1, '启用', NOW(), NOW()),
(2, 0, '消息中心', '/messages', 'MessageCenterView', 'email', 2, '启用', NOW(), NOW()),
(3, 0, '操作日志', '/logs', 'OperationLogView', 'clipboard', 3, '启用', NOW(), NOW()),
(4, 0, '系统管理', '/system', 'SystemManagementView', 'setting', 4, '启用', NOW(), NOW()),
(5, 0, '安全设置', '/security', 'SecuritySettingsView', 'key', 5, '启用', NOW(), NOW()),
(6, 0, '公共组件', '/components', 'ComponentsView', 'quality', 6, '启用', NOW(), NOW()),
(7, 0, '系统监控', '/monitor', 'MonitorView', 'monitor', 7, '启用', NOW(), NOW()),
(8, 0, '配置中心', '/config', 'ConfigView', 'sliders', 8, '启用', NOW(), NOW()),
(9, 0, '定时任务', '/tasks', 'TaskView', 'clock', 9, '启用', NOW(), NOW()),
(10, 0, '接口文档', '/api-docs', 'ApiDocsView', 'book', 10, '启用', NOW(), NOW()),
(11, 0, '文件服务', '/files', 'FileServiceView', 'folder', 11, '启用', NOW(), NOW()),
(12, 0, '消息通道', '/message-channels', 'MessageChannelView', 'bell', 12, '启用', NOW(), NOW());

-- 演示权限：普通员工可见工作台/消息/日志；部门经理多给系统管理/监控
INSERT IGNORE INTO role_permissions (roleId, menuId, createdAt) VALUES
(2, 1, NOW()), (2, 2, NOW()), (2, 3, NOW()),
(3, 1, NOW()), (3, 2, NOW()), (3, 3, NOW()), (3, 4, NOW()), (3, 7, NOW());

-- 老库校正：id=2 若仍是旧值「系统管理」则改回「消息中心」（仅此一次，不覆盖用户后续修改）
UPDATE menus SET name='消息中心', path='/messages', component='MessageCenterView', icon='email', sort=2, updatedAt=NOW()
WHERE id=2 AND path='/system';

-- 演示员工：admin 对应 starter 的登录账号；其余为纯资料展示
INSERT IGNORE INTO employees (id, name, department, position, email, phone, entryDate, createdAt, status, employeeType, roleId) VALUES
(1, 'admin', '管理部门', '系统管理员', 'admin@example.com', '13800000000', NOW(), NOW(), '在职', '正式员工', 1),
(2, '张三', '技术部', '前端工程师', 'zhangsan@example.com', '13800000001', NOW(), NOW(), '在职', '正式员工', 2),
(3, '李四', '销售部', '销售经理', 'lisi@example.com', '13800000002', NOW(), NOW(), '在职', '正式员工', 3);

-- ============ 消息通知中心 ============
-- recipient 为接收人用户名；'*' 表示全员广播（所有人可见，个人已读状态隔离）
-- type 由前端 config.ts 的 NOTIFICATION_TYPES 映射成图标/颜色/文案
CREATE TABLE IF NOT EXISTS notifications (
  id INT PRIMARY KEY IDENTITY(1,1),
  recipient VARCHAR(64) NOT NULL,
  type VARCHAR(32) NOT NULL DEFAULT 'system',
  title VARCHAR(128) NOT NULL,
  content TEXT,
  link VARCHAR(255) DEFAULT NULL,
  isRead SMALLINT NOT NULL DEFAULT 0,
  sourceModule VARCHAR(64) DEFAULT NULL,
  sourceAction VARCHAR(64) DEFAULT NULL,
  bizId VARCHAR(64) DEFAULT NULL,
  originator VARCHAR(64) DEFAULT NULL,
  expectResult SMALLINT NOT NULL DEFAULT 0,
  resultStatus VARCHAR(32) DEFAULT NULL,
  resultDetail VARCHAR(500) DEFAULT NULL,
  resultAt TIMESTAMP DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 广播通知的按人已读记录（避免全员广播时一人已读影响所有人）
CREATE TABLE IF NOT EXISTS notifications_reads (
  id INT PRIMARY KEY IDENTITY(1,1),
  notificationId INT NOT NULL,
  username VARCHAR(64) NOT NULL,
  readAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  hidden SMALLINT NOT NULL DEFAULT 0
);

-- 通知规则：任意菜单的业务动作统一回传消息中心
CREATE TABLE IF NOT EXISTS notification_rules (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  module VARCHAR(64) NOT NULL DEFAULT '*',
  action VARCHAR(64) NOT NULL DEFAULT '*',
  recipients VARCHAR(500) NOT NULL DEFAULT '*',
  channels VARCHAR(200) NOT NULL DEFAULT 'inapp',
  type VARCHAR(32) NOT NULL DEFAULT 'system',
  titleTemplate VARCHAR(255) NOT NULL DEFAULT '{name}',
  contentTemplate VARCHAR(1000) DEFAULT NULL,
  link VARCHAR(255) DEFAULT NULL,
  needResult SMALLINT NOT NULL DEFAULT 0,
  status SMALLINT NOT NULL DEFAULT 1,
  sort INT NOT NULL DEFAULT 0,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rule_match ON notification_rules (module, action, status);
CREATE INDEX IF NOT EXISTS idx_notif_biz ON notifications (bizId);

-- 幂等补列：老库已有 notifications_reads 但无 hidden 时自动加
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @has_hidden = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notifications_reads' AND COLUMN_NAME = 'hidden');
-- SET @add_hidden = IF(@has_hidden = 0, 'ALTER TABLE notifications_reads ADD COLUMN hidden TINYINT NOT NULL DEFAULT 0', 'SELECT 1');
-- PREPARE stmt_hidden FROM @add_hidden;
-- EXECUTE stmt_hidden;
-- DEALLOCATE PREPARE stmt_hidden;

-- 演示通知（幂等）：让新拉取项目的人登录后立刻能看到效果
INSERT IGNORE INTO notifications (id, recipient, type, title, content, link, isRead, createdAt) VALUES
(1, '*', 'system', '欢迎使用管理系统骨架', '这是一条全员广播通知。消息中心已接入后端，可在系统管理触发操作产生新通知。', '/', 0, NOW()),
(2, '*', 'backup', '数据备份功能已就绪', '系统管理 - 数据备份可创建/下载/恢复数据库备份，操作后会自动推送通知。', '/system', 0, NOW());

-- ===== dameng 索引/约束/注释 =====
COMMENT ON COLUMN roles.datascope IS '数据范围: all=全部 dept=本部门 self=仅本人';
ALTER TABLE role_permissions ADD CONSTRAINT role_menu_unique UNIQUE (roleid, menuid);
ALTER TABLE role_button_permissions ADD CONSTRAINT role_menu_button_unique UNIQUE (roleid, menuid, buttonkey);
COMMENT ON COLUMN notifications.recipient IS '接收人用户名，* 表示全员广播';
COMMENT ON COLUMN notifications.type IS '通知类型: system/backup/user/security/approve';
COMMENT ON COLUMN notifications.link IS '点击跳转的前端路由，如 /system';
COMMENT ON COLUMN notifications.isread IS '广播通知用 notifications_reads 表按人记录，此字段对广播无效';
CREATE INDEX idx_recipient_read ON notifications (recipient, isread);
CREATE INDEX idx_created ON notifications (createdat);
COMMENT ON COLUMN notifications_reads.hidden IS '1=该用户已删除此广播通知（按人隐藏，不影响他人）';
ALTER TABLE notifications_reads ADD CONSTRAINT notif_user_unique UNIQUE (notificationid, username);

-- ===== db-extend-common.sql =====

-- ============================================================
-- 公共组件扩展表（骨架自带，随代码走；导入一次即可，全部幂等）
-- 覆盖：数据字典 / 配置中心 / 定时任务 / 在线会话 / IP 白名单 / TOTP
-- ⚠️ 导入必须带编码参数：psql -d <database> -f sql/dialect/dameng.sql
--    Windows 下 mysql 客户端默认按 GBK 解读文件，不加会全部变乱码
-- ============================================================

-- 1) 数据字典：枚举选择器的动态数据源
CREATE TABLE IF NOT EXISTS dict_items (
  id INT PRIMARY KEY IDENTITY(1,1),
  category VARCHAR(64) NOT NULL,
  label VARCHAR(128) NOT NULL,
  value VARCHAR(128) NOT NULL,
  sort INT NOT NULL DEFAULT 0,
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(255) DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO dict_items (category, label, value, sort, remark) VALUES
('gender', '男', 'M', 1, '演示字典'),
('gender', '女', 'F', 2, '演示字典'),
('gender', '保密', 'U', 3, '演示字典'),
('order_status', '待处理', 'pending', 1, '演示字典'),
('order_status', '处理中', 'processing', 2, '演示字典'),
('order_status', '已完成', 'done', 3, '演示字典');

-- 1b) 字典分类：统一管理 category 的中文名/说明，供下拉与分组展示
CREATE TABLE IF NOT EXISTS dict_categories (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  sort INT NOT NULL DEFAULT 0,
  status SMALLINT NOT NULL DEFAULT 1,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO dict_categories (code, name, description, sort) VALUES
('gender', '性别', '人员性别枚举', 1),
('order_status', '订单状态', '订单流转状态', 2);

-- 2) 配置中心：key-value 配置，JSON 值；支持多环境 + 版本历史
CREATE TABLE IF NOT EXISTS app_configs (
  id INT PRIMARY KEY IDENTITY(1,1),
  configKey VARCHAR(128) NOT NULL,
  configValue TEXT,
  category VARCHAR(64) NOT NULL DEFAULT 'system',
  env VARCHAR(16) NOT NULL DEFAULT 'dev',
  description VARCHAR(255) DEFAULT NULL,
  version INT NOT NULL DEFAULT 1,
  updatedBy VARCHAR(64) DEFAULT NULL,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 幂等迁移：老库单列 UNIQUE(configKey) → 联合唯一 (configKey, env) + 补 env/version 列
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @has_env = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_configs' AND COLUMN_NAME = 'env');
-- SET @add_env = IF(@has_env = 0, 'ALTER TABLE app_configs ADD COLUMN env VARCHAR(16) NOT NULL DEFAULT ''dev''', 'SELECT 1');
-- PREPARE stmt_env FROM @add_env; EXECUTE stmt_env; DEALLOCATE PREPARE stmt_env;
-- SET @has_ver = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_configs' AND COLUMN_NAME = 'version');
-- SET @add_ver = IF(@has_ver = 0, 'ALTER TABLE app_configs ADD COLUMN version INT NOT NULL DEFAULT 1', 'SELECT 1');
-- PREPARE stmt_ver FROM @add_ver; EXECUTE stmt_ver; DEALLOCATE PREPARE stmt_ver;
-- SET @has_old_unique = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'app_configs' AND INDEX_NAME = 'configKey');
-- SET @drop_old = IF(@has_old_unique > 0, 'ALTER TABLE app_configs DROP INDEX configKey, ADD UNIQUE KEY uk_cfg_key_env (configKey, env)', 'SELECT 1');
-- PREPARE stmt_old FROM @drop_old; EXECUTE stmt_old; DEALLOCATE PREPARE stmt_old;

-- 配置版本历史：每次变更写快照，支持一键回滚
CREATE TABLE IF NOT EXISTS config_history (
  id INT PRIMARY KEY IDENTITY(1,1),
  configKey VARCHAR(128) NOT NULL,
  env VARCHAR(16) NOT NULL DEFAULT 'dev',
  version INT NOT NULL,
  configValue TEXT,
  description VARCHAR(255) DEFAULT NULL,
  operation VARCHAR(16) NOT NULL,
  operator VARCHAR(64) DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO app_configs (configKey, configValue, category, env, description) VALUES
('site.name', '"我的管理系统"', 'system', 'dev', '站点名称'),
('site.theme', '"purple-blue"', 'system', 'dev', '默认主题'),
('security.loginLockAttempts', '5', 'security', 'dev', '登录失败锁定阈值'),
('security.loginLockMinutes', '15', 'security', 'dev', '锁定时长（分钟）');

-- 3) 定时任务：任务注册表（真正的执行由 pm2 cron / node-cron 兜底，本表做展示与开关）
CREATE TABLE IF NOT EXISTS scheduled_tasks (
  id INT PRIMARY KEY IDENTITY(1,1),
  taskName VARCHAR(128) NOT NULL,
  taskKey VARCHAR(64) NOT NULL UNIQUE,
  cron VARCHAR(64) NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  enabled SMALLINT NOT NULL DEFAULT 1,
  lastRunAt TIMESTAMP DEFAULT NULL,
  lastStatus VARCHAR(32) DEFAULT NULL,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO scheduled_tasks (taskName, taskKey, cron, description, enabled) VALUES
('每日数据备份', 'daily_backup', '0 2 * * *', '每天凌晨 2 点自动备份数据库', 1),
('清理过期操作日志', 'clean_logs', '0 3 * * 0', '每周日清理 90 天前操作日志', 1),
('通知已读状态汇总', 'notify_summary', '0 */6 * * *', '每 6 小时汇总一次通知状态', 0);

-- 4) 在线会话：单设备互踢/会话管理（登录时写入，退出/过期删除）
CREATE TABLE IF NOT EXISTS user_sessions (
  id INT PRIMARY KEY IDENTITY(1,1),
  username VARCHAR(64) NOT NULL,
  tokenVersion INT NOT NULL DEFAULT 0,
  ipAddress VARCHAR(64) DEFAULT NULL,
  userAgent VARCHAR(255) DEFAULT NULL,
  loginAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lastActiveAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 5) IP 白名单：security.ipWhitelistEnabled 开启后生效
CREATE TABLE IF NOT EXISTS ip_whitelist (
  id INT PRIMARY KEY IDENTITY(1,1),
  ip VARCHAR(64) NOT NULL UNIQUE,
  remark VARCHAR(255) DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 6) TOTP 二次验证：每用户一个密钥（base32），enabled 控制是否启用
CREATE TABLE IF NOT EXISTS user_totp (
  id INT PRIMARY KEY IDENTITY(1,1),
  username VARCHAR(64) NOT NULL UNIQUE,
  secret VARCHAR(128) NOT NULL,
  enabled SMALLINT NOT NULL DEFAULT 0,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  enabledAt TIMESTAMP DEFAULT NULL
);

-- 7) 统一文件服务：文件元数据（底层存储由 STORAGE_DRIVER 决定，业务只见此表）
CREATE TABLE IF NOT EXISTS file_objects (
  id INT PRIMARY KEY IDENTITY(1,1),
  objectKey VARCHAR(255) NOT NULL UNIQUE,
  originalName VARCHAR(255) NOT NULL,
  mimeType VARCHAR(128) DEFAULT NULL,
  size BIGINT DEFAULT 0,
  driver VARCHAR(32) NOT NULL DEFAULT 'local',
  url VARCHAR(512) DEFAULT NULL,
  uploadedBy VARCHAR(64) DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 8) 公共基础数据：组织机构 / 行政区划 / 行业分类统一模型，parentCode 支持树形
CREATE TABLE IF NOT EXISTS base_data (
  id INT PRIMARY KEY IDENTITY(1,1),
  type VARCHAR(32) NOT NULL,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  parentCode VARCHAR(64) DEFAULT NULL,
  sort INT NOT NULL DEFAULT 0,
  status SMALLINT NOT NULL DEFAULT 1,
  remark VARCHAR(255) DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT IGNORE INTO base_data (type, code, name, parentCode, sort, remark) VALUES
('organization', 'HQ', '总公司', NULL, 1, '演示基础数据'),
('organization', 'HQ-HR', '人力资源部', 'HQ', 1, '演示基础数据'),
('organization', 'HQ-IT', '信息技术部', 'HQ', 2, '演示基础数据'),
('region', '110000', '北京市', NULL, 1, '演示基础数据'),
('region', '110100', '市辖区', '110000', 1, '演示基础数据'),
('region', '110101', '东城区', '110100', 1, '演示基础数据'),
('industry', 'A', '农、林、牧、渔业', NULL, 1, '演示基础数据'),
('industry', 'I', '信息传输、软件和信息技术服务业', NULL, 9, '演示基础数据'),
('industry', 'I65', '软件和信息技术服务业', 'I', 1, '演示基础数据');

-- 9) 回收站：软删记录快照，保留 KEEP_DAYS 天后由定时任务自动清除
CREATE TABLE IF NOT EXISTS recycle_bin (
  id INT PRIMARY KEY IDENTITY(1,1),
  module VARCHAR(64) NOT NULL,
  module_label VARCHAR(64) DEFAULT NULL,
  record_id VARCHAR(64) NOT NULL,
  title VARCHAR(255) DEFAULT NULL,
  payload TEXT DEFAULT NULL,
  extra TEXT DEFAULT NULL,
  deleted_by VARCHAR(64) DEFAULT NULL,
  deleted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expire_at TIMESTAMP NOT NULL
);

-- ===== dameng 索引/约束/注释 =====
COMMENT ON COLUMN dict_items.category IS '字典分类，如 gender / order_status';
COMMENT ON COLUMN dict_items.label IS '显示名';
COMMENT ON COLUMN dict_items.value IS '值';
COMMENT ON COLUMN dict_items.status IS '1=启用 0=停用';
CREATE INDEX idx_dict_cat ON dict_items (category, status, sort);
COMMENT ON COLUMN dict_categories.code IS '分类编码，对应 dict_items.category';
COMMENT ON COLUMN dict_categories.name IS '分类名称';
COMMENT ON COLUMN app_configs.configkey IS '配置键，如 site.name';
COMMENT ON COLUMN app_configs.configvalue IS '配置值（JSON 或纯文本）';
COMMENT ON COLUMN app_configs.env IS '环境: dev/test/prod';
COMMENT ON COLUMN app_configs.version IS '当前版本号';
ALTER TABLE app_configs ADD CONSTRAINT uk_cfg_key_env UNIQUE (configkey, env);
CREATE INDEX idx_cfg_cat ON app_configs (category);
COMMENT ON COLUMN config_history.operation IS 'create/update/delete/rollback';
CREATE INDEX idx_hist_key_env ON config_history (configkey, env, version);
COMMENT ON COLUMN scheduled_tasks.taskkey IS '任务标识';
COMMENT ON COLUMN scheduled_tasks.cron IS 'cron 表达式';
CREATE INDEX idx_session_user ON user_sessions (username);
COMMENT ON COLUMN ip_whitelist.ip IS 'IP 或 CIDR，如 192.168.1.0/24';
COMMENT ON COLUMN user_totp.secret IS 'base32 密钥';
COMMENT ON COLUMN file_objects.objectkey IS '存储键（local 为文件名，minio/oss 为对象 key）';
COMMENT ON COLUMN file_objects.originalname IS '原始文件名';
COMMENT ON COLUMN file_objects.driver IS '存储驱动 local/minio/oss';
COMMENT ON COLUMN file_objects.url IS '可访问 URL';
CREATE INDEX idx_file_created ON file_objects (createdat);
COMMENT ON COLUMN base_data.type IS '类型: organization=组织机构 region=行政区划 industry=行业分类';
COMMENT ON COLUMN base_data.code IS '编码（全局按 type 唯一）';
COMMENT ON COLUMN base_data.name IS '名称';
COMMENT ON COLUMN base_data.parentcode IS '上级编码，根节点为 NULL';
COMMENT ON COLUMN base_data.status IS '1=启用 0=停用';
ALTER TABLE base_data ADD CONSTRAINT uk_base_type_code UNIQUE (type, code);
CREATE INDEX idx_base_type_parent ON base_data (type, parentcode);
COMMENT ON COLUMN recycle_bin.module IS '来源模块: file/dict/base_data/user/...（前端据此分组）';
COMMENT ON COLUMN recycle_bin.module_label IS '模块中文名';
COMMENT ON COLUMN recycle_bin.record_id IS '原记录主键';
COMMENT ON COLUMN recycle_bin.title IS '展示标题';
COMMENT ON COLUMN recycle_bin.payload IS '原记录完整快照（用于恢复）';
COMMENT ON COLUMN recycle_bin.extra IS '附加数据（如文件的 objectKey、物理路径）';
COMMENT ON COLUMN recycle_bin.expire_at IS '过期时间 = deleted_at + KEEP_DAYS';
CREATE INDEX idx_recycle_expire ON recycle_bin (expire_at);
CREATE INDEX idx_recycle_module ON recycle_bin (module);
CREATE INDEX idx_recycle_title ON recycle_bin (title);

-- ===== db-extend-enterprise.sql =====

-- 企业级底座补全扩展表（回收站之外的 ①②③④ 档能力）
-- ⚠️ 导入必须带编码参数：psql -d <database> -f sql/dialect/dameng.sql
SET NAMES utf8mb4;
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @db := DATABASE();

-- ========== ① 全留痕延伸 ==========
-- 审计归档表（从 operation_logs 搬移过期日志，主表保持轻量）
CREATE TABLE IF NOT EXISTS operation_logs_archive LIKE operation_logs;

-- 哈希链字段：每行 hash = SHA256(prevHash + 本行关键字段)，用于防篡改校验（幂等补列）
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @c_hash = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='operation_logs' AND COLUMN_NAME='rowHash');
-- SET @sql_hash = IF(@c_hash=0, 'ALTER TABLE operation_logs ADD COLUMN rowHash CHAR(64) DEFAULT NULL COMMENT ''防篡改哈希链'' AFTER durationMs', 'SELECT 1');
-- PREPARE st_hash FROM @sql_hash; EXECUTE st_hash; DEALLOCATE PREPARE st_hash;
-- SET @c_hash2 = (SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=@db AND TABLE_NAME='operation_logs_archive' AND COLUMN_NAME='rowHash');
-- SET @sql_hash2 = IF(@c_hash2=0, 'ALTER TABLE operation_logs_archive ADD COLUMN rowHash CHAR(64) DEFAULT NULL', 'SELECT 1');
-- PREPARE st_hash2 FROM @sql_hash2; EXECUTE st_hash2; DEALLOCATE PREPARE st_hash2;

-- ========== ② 网关运维 ==========
-- 接口幂等键：写请求带 Idempotency-Key，缓存首次响应
CREATE TABLE IF NOT EXISTS idempotency_keys (
  idempotencyKey VARCHAR(128) NOT NULL PRIMARY KEY,
  endpoint VARCHAR(255) NOT NULL,
  responseJson TEXT,
  statusCode INT DEFAULT 200,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ========== ③ 业务底座 ==========
-- 消息已读回执（notifications 已有 isRead，这里补每用户独立回执）
CREATE TABLE IF NOT EXISTS message_read_receipts (
  id INT PRIMARY KEY IDENTITY(1,1),
  messageId INT NOT NULL,
  username VARCHAR(64) NOT NULL,
  readAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 文件分片上传会话（断点续传）
CREATE TABLE IF NOT EXISTS upload_sessions (
  uploadId VARCHAR(64) NOT NULL PRIMARY KEY,
  fileName VARCHAR(255) NOT NULL,
  totalChunks INT NOT NULL,
  chunkSize BIGINT NOT NULL,
  uploadedChunks INT NOT NULL DEFAULT 0,
  mimeType VARCHAR(128) DEFAULT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'uploading',
  finalKey VARCHAR(255) DEFAULT NULL,
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 定时任务执行历史与失败重试
CREATE TABLE IF NOT EXISTS task_execution_history (
  id INT PRIMARY KEY IDENTITY(1,1),
  taskId INT DEFAULT NULL,
  taskKey VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL,
  durationMs INT DEFAULT 0,
  result TEXT,
  error TEXT,
  retryCount INT NOT NULL DEFAULT 0,
  executedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 数据权限规则配置化（角色 → 部门范围）
CREATE TABLE IF NOT EXISTS role_data_scope_rules (
  id INT PRIMARY KEY IDENTITY(1,1),
  role VARCHAR(64) NOT NULL,
  scope VARCHAR(16) NOT NULL,
  deptCodes TEXT DEFAULT NULL,
  remark VARCHAR(255) DEFAULT NULL,
  updatedBy VARCHAR(64) DEFAULT NULL,
  updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 字典多语言（dict_items 的 i18n 扩展）
CREATE TABLE IF NOT EXISTS dict_item_i18n (
  id INT PRIMARY KEY IDENTITY(1,1),
  dictItemId INT NOT NULL,
  lang VARCHAR(16) NOT NULL,
  label VARCHAR(255) NOT NULL
);

-- ===== dameng 索引/约束/注释 =====
CREATE INDEX idx_idem_created ON idempotency_keys (createdat);
ALTER TABLE message_read_receipts ADD CONSTRAINT uk_msg_user UNIQUE (messageid, username);
CREATE INDEX idx_receipt_msg ON message_read_receipts (messageid);
COMMENT ON COLUMN upload_sessions.status IS 'uploading/merged/expired';
CREATE INDEX idx_upload_created ON upload_sessions (createdat);
COMMENT ON COLUMN task_execution_history.status IS 'success/failed';
CREATE INDEX idx_exec_task ON task_execution_history (taskkey);
COMMENT ON COLUMN role_data_scope_rules.scope IS 'all/dept/self/custom';
COMMENT ON COLUMN role_data_scope_rules.deptcodes IS 'custom 时的部门编码列表(JSON)';
ALTER TABLE role_data_scope_rules ADD CONSTRAINT uk_role UNIQUE (role);
COMMENT ON COLUMN dict_item_i18n.lang IS 'zh-CN/en-US/...';
ALTER TABLE dict_item_i18n ADD CONSTRAINT uk_item_lang UNIQUE (dictitemid, lang);

-- ===== db-extend-platform.sql =====

-- ============================================================================
-- 平台化能力扩展表（工作流 / 表单设计 / 报表 / 多租户 / 套餐 / 合规 / 集成）
-- 全部幂等，可重复执行；导入务必带 --default-character-set=utf8mb4
-- ============================================================================

-- ---------- 1. 工作流引擎 ----------
CREATE TABLE IF NOT EXISTS workflow_definitions (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  description VARCHAR(500) DEFAULT '',
  nodes TEXT NOT NULL,
  edges TEXT DEFAULT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  version INT NOT NULL DEFAULT 1,
  createdBy VARCHAR(64) DEFAULT '',
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS workflow_instances (
  id INT PRIMARY KEY IDENTITY(1,1),
  defCode VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  initiator VARCHAR(64) NOT NULL,
  businessKey VARCHAR(128) DEFAULT NULL,
  formData TEXT DEFAULT NULL,
  currentNode VARCHAR(64) DEFAULT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'running',
  startedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  endedAt TIMESTAMP DEFAULT NULL
);
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @has_idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='workflow_instances' AND INDEX_NAME='idx_wf_inst_status');
-- SET @sql = IF(@has_idx=0, 'CREATE INDEX idx_wf_inst_status ON workflow_instances(status, initiator)', 'SELECT 1');
-- PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS workflow_tasks (
  id INT PRIMARY KEY IDENTITY(1,1),
  instanceId INT NOT NULL,
  nodeId VARCHAR(64) NOT NULL,
  assignee VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  comment VARCHAR(500) DEFAULT '',
  handledAt TIMESTAMP DEFAULT NULL,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 dameng 方言
-- SET @has_idx2 = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='workflow_tasks' AND INDEX_NAME='idx_wf_task_assignee');
-- SET @sql2 = IF(@has_idx2=0, 'CREATE INDEX idx_wf_task_assignee ON workflow_tasks(assignee, status)', 'SELECT 1');
-- PREPARE stmt2 FROM @sql2; EXECUTE stmt2; DEALLOCATE PREPARE stmt2;

-- ---------- 2. 表单设计器 ----------
CREATE TABLE IF NOT EXISTS form_schemas (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  schemaData TEXT NOT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ---------- 3. 报表 / BI ----------
CREATE TABLE IF NOT EXISTS report_definitions (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'chart',
  chartType VARCHAR(20) DEFAULT 'bar',
  sqlTemplate TEXT NOT NULL,
  description VARCHAR(500) DEFAULT '',
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- 3.1 数据大屏 ----------
CREATE TABLE IF NOT EXISTS screen_configs (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  title VARCHAR(200) DEFAULT '',
  theme VARCHAR(32) DEFAULT 'tech-dark',
  width INT DEFAULT 1920,
  height INT DEFAULT 1080,
  refreshMs INT DEFAULT 1000,
  status INT DEFAULT 1,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS screen_widgets (
  id INT PRIMARY KEY IDENTITY(1,1),
  screenCode VARCHAR(64) NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'kpi',
  title VARCHAR(128) DEFAULT '',
  reportCode VARCHAR(64) NOT NULL,
  x INT DEFAULT 0,
  y INT DEFAULT 0,
  w INT DEFAULT 6,
  h INT DEFAULT 4,
  options TEXT,
  sort INT DEFAULT 0,
  status INT DEFAULT 1,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- 4. 多租户 ----------
CREATE TABLE IF NOT EXISTS tenants (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  planId INT DEFAULT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  config TEXT DEFAULT NULL,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS plans (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  limits TEXT NOT NULL,
  price DECIMAL(10,2) DEFAULT 0,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 用户-租户关联（字段级隔离用）
CREATE TABLE IF NOT EXISTS user_tenants (
  id INT PRIMARY KEY IDENTITY(1,1),
  username VARCHAR(64) NOT NULL,
  tenantId INT NOT NULL,
  roleInTenant VARCHAR(32) DEFAULT 'member'
);

-- ---------- 5. 安全合规 ----------
-- 字段分级分类策略
CREATE TABLE IF NOT EXISTS data_classification (
  id INT PRIMARY KEY IDENTITY(1,1),
  tableName VARCHAR(64) NOT NULL,
  columnName VARCHAR(64) NOT NULL,
  level VARCHAR(20) NOT NULL,
  maskRule VARCHAR(32) DEFAULT NULL,
  encrypt SMALLINT NOT NULL DEFAULT 0
);

-- 委托授权（代理审批/代办）
CREATE TABLE IF NOT EXISTS delegations (
  id INT PRIMARY KEY IDENTITY(1,1),
  fromUser VARCHAR(64) NOT NULL,
  toUser VARCHAR(64) NOT NULL,
  reason VARCHAR(200) DEFAULT '',
  startTime TIMESTAMP NOT NULL,
  endTime TIMESTAMP NOT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- 6. 事件订阅 / Webhook ----------
CREATE TABLE IF NOT EXISTS event_subscriptions (
  id INT PRIMARY KEY IDENTITY(1,1),
  eventKey VARCHAR(64) NOT NULL,
  targetUrl VARCHAR(500) NOT NULL,
  secret VARCHAR(128) DEFAULT NULL,
  enabled SMALLINT NOT NULL DEFAULT 1,
  lastTriggerAt TIMESTAMP DEFAULT NULL,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- 7. 数据集成 / ETL ----------
CREATE TABLE IF NOT EXISTS etl_pipelines (
  id INT PRIMARY KEY IDENTITY(1,1),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  sourceType VARCHAR(32) NOT NULL,
  sourceConfig TEXT NOT NULL,
  targetTable VARCHAR(64) NOT NULL,
  fieldMap TEXT NOT NULL,
  cron VARCHAR(64) DEFAULT NULL,
  status SMALLINT NOT NULL DEFAULT 0,
  lastRunAt TIMESTAMP DEFAULT NULL,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- 8. 开放平台 API 密钥 ----------
CREATE TABLE IF NOT EXISTS api_keys (
  id INT PRIMARY KEY IDENTITY(1,1),
  appName VARCHAR(128) NOT NULL,
  accessKey VARCHAR(64) NOT NULL UNIQUE,
  secretHash VARCHAR(128) NOT NULL,
  scopeList TEXT DEFAULT NULL,
  expiresAt TIMESTAMP DEFAULT NULL,
  status SMALLINT NOT NULL DEFAULT 1,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ---------- 9. 智能巡检规则 ----------
CREATE TABLE IF NOT EXISTS ai_inspect_rules (
  id INT PRIMARY KEY IDENTITY(1,1),
  name VARCHAR(128) NOT NULL,
  ruleType VARCHAR(32) NOT NULL,
  config TEXT NOT NULL,
  enabled SMALLINT NOT NULL DEFAULT 1,
  createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- 演示数据（INSERT IGNORE，可重复执行）
-- ============================================================================
INSERT IGNORE INTO plans (code, name, limits, price) VALUES
('free', '免费版', JSON_OBJECT('maxUsers', 10, 'maxStorageMb', 100, 'modules', JSON_ARRAY('dashboard','users')), 0),
('pro', '专业版', JSON_OBJECT('maxUsers', 100, 'maxStorageMb', 1024, 'modules', JSON_ARRAY('dashboard','users','workflow','report')), 299.00),
('enterprise', '企业版', JSON_OBJECT('maxUsers', 9999, 'maxStorageMb', 10240, 'modules', JSON_ARRAY('*')), 1999.00);

INSERT IGNORE INTO tenants (code, name, planId, config) VALUES
('default', '默认租户', 1, JSON_OBJECT('theme', 'purple'));

INSERT IGNORE INTO workflow_definitions (code, name, description, nodes, edges, createdBy) VALUES
('leave', '请假审批', '演示流程：提交→部门经理审批→结束',
 JSON_ARRAY(JSON_OBJECT('id','start','name','开始','type','start'), JSON_OBJECT('id','mgr','name','部门经理审批','type','approve','approvers',JSON_ARRAY('admin')), JSON_OBJECT('id','end','name','结束','type','end')),
 JSON_ARRAY(JSON_OBJECT('from','start','to','mgr'), JSON_OBJECT('from','mgr','to','end')), 'system');

INSERT IGNORE INTO form_schemas (code, name, schemaData) VALUES
('leave_form', '请假申请表单', JSON_ARRAY(
  JSON_OBJECT('prop','days','label','请假天数','type','number','required',TRUE),
  JSON_OBJECT('prop','reason','label','请假事由','type','textarea','required',TRUE),
  JSON_OBJECT('prop','urgent','label','是否紧急','type','switch','required',FALSE)
));

INSERT IGNORE INTO report_definitions (code, name, type, chartType, sqlTemplate, description) VALUES
('login_trend', '登录趋势', 'chart', 'line', 'SELECT DATE(createdAt) d, COUNT(*) c FROM operation_logs WHERE action=\'login\' GROUP BY DATE(createdAt) ORDER BY d', '按天统计登录次数'),
('action_dist', '操作类型分布', 'chart', 'pie', 'SELECT action, COUNT(*) c FROM operation_logs GROUP BY action ORDER BY c DESC', '操作动作占比');

INSERT IGNORE INTO data_classification (tableName, columnName, level, maskRule, encrypt) VALUES
('users','password','secret','none',1),
('employees','phone','sensitive','phone',0),
('employees','idCard','sensitive','idcard',0),
('employees','email','internal','email',0);

INSERT IGNORE INTO ai_inspect_rules (name, ruleType, config) VALUES
('登录失败突增', 'log', JSON_OBJECT('action','login_fail','threshold',10,'windowMinutes',5)),
('慢接口堆积', 'anomaly', JSON_OBJECT('metric','slow_request','threshold',20,'windowMinutes',10));

SELECT 'db-extend-platform.sql applied' AS result;

-- ===== dameng 索引/约束/注释 =====
COMMENT ON COLUMN workflow_definitions.code IS '流程编码，如 leave/expense';
COMMENT ON COLUMN workflow_definitions.name IS '流程名称';
COMMENT ON COLUMN workflow_definitions.nodes IS '节点定义 [{id,name,type,assignee,approvers}]';
COMMENT ON COLUMN workflow_definitions.edges IS '连线定义 [{from,to,condition}]';
COMMENT ON COLUMN workflow_definitions.status IS '1启用 0停用';
COMMENT ON COLUMN workflow_instances.businesskey IS '关联业务单据ID';
COMMENT ON COLUMN workflow_instances.formdata IS '提交的表单数据快照';
COMMENT ON COLUMN workflow_instances.status IS 'running/approved/rejected/cancelled';
COMMENT ON COLUMN workflow_tasks.assignee IS '待办人用户名';
COMMENT ON COLUMN workflow_tasks.status IS 'pending/approved/rejected/skipped';
COMMENT ON COLUMN form_schemas.schemadata IS '字段配置数组';
COMMENT ON COLUMN report_definitions.type IS 'chart/table';
COMMENT ON COLUMN report_definitions.charttype IS 'bar/line/pie';
COMMENT ON COLUMN report_definitions.sqltemplate IS '只读查询SQL模板（平台校验仅允许SELECT）';
COMMENT ON COLUMN tenants.config IS '租户级配置覆盖';
COMMENT ON COLUMN plans.limits IS '配额 {maxUsers,maxStorageMb,modules:[]}';
ALTER TABLE user_tenants ADD CONSTRAINT uk_user_tenant UNIQUE (username, tenantid);
COMMENT ON COLUMN data_classification.level IS 'public/internal/sensitive/secret';
COMMENT ON COLUMN data_classification.maskrule IS 'phone/idcard/email/name/none';
COMMENT ON COLUMN data_classification.encrypt IS '是否加密存储';
ALTER TABLE data_classification ADD CONSTRAINT uk_table_col UNIQUE (tablename, columnname);
COMMENT ON COLUMN event_subscriptions.eventkey IS '领域事件，如 audit.danger';
COMMENT ON COLUMN event_subscriptions.targeturl IS '回调地址';
COMMENT ON COLUMN event_subscriptions.secret IS '签名密钥（加密存储）';
COMMENT ON COLUMN etl_pipelines.sourcetype IS 'mysql/csv/api';
COMMENT ON COLUMN api_keys.secrethash IS 'secret 的哈希，不明文存储';
COMMENT ON COLUMN api_keys.scopelist IS '授权范围，如 ["read:users","write:workflow"]';
COMMENT ON COLUMN ai_inspect_rules.ruletype IS 'log/anomaly/usage';
COMMENT ON COLUMN ai_inspect_rules.config IS '检测规则';

-- ===== db-extend-signature.sql =====

-- ============================================================
-- 电子签名 / 盖章扩展（2026-11-26）
-- 文档摘要 + HMAC 签章 + 验签 + 撤销记录；与工作流实例关联
-- 依赖：platform 扩展的工作流实例表（非强依赖）
-- ============================================================

CREATE TABLE IF NOT EXISTS signatures (
  id BIGINT NOT NULL IDENTITY(1,1),
  docId VARCHAR(128) NOT NULL,
  docType VARCHAR(64) NOT NULL DEFAULT 'contract',
  docHash CHAR(64) NOT NULL,
  signer VARCHAR(64) NOT NULL,
  signerName VARCHAR(128) NOT NULL DEFAULT '',
  sealId VARCHAR(64) NOT NULL DEFAULT '',
  signature CHAR(64) NOT NULL,
  signedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ip VARCHAR(64) DEFAULT '',
  userAgent VARCHAR(255) DEFAULT '',
  status SMALLINT NOT NULL DEFAULT 1,
  revokedAt TIMESTAMP DEFAULT NULL,
  revokedBy VARCHAR(64) DEFAULT '',
  reason VARCHAR(255) DEFAULT '',
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);

CREATE TABLE IF NOT EXISTS seals (
  id VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  owner VARCHAR(64) NOT NULL,
  color VARCHAR(32) DEFAULT '#dc2626',
  imgData LONGTEXT,
  status SMALLINT NOT NULL DEFAULT 1,
  createdBy VARCHAR(64) DEFAULT '',
  createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
);

-- ===== dameng 索引/约束/注释 =====
COMMENT ON COLUMN signatures.docid IS '业务文档标识（如 workflow_instances.id 或合同号）';
COMMENT ON COLUMN signatures.doctype IS '文档类型：contract/workflow/other';
COMMENT ON COLUMN signatures.dochash IS '文档内容 SHA-256 摘要（Hex）';
COMMENT ON COLUMN signatures.signer IS '签署人用户名';
COMMENT ON COLUMN signatures.signername IS '签署人显示名';
COMMENT ON COLUMN signatures.sealid IS '印章标识';
COMMENT ON COLUMN signatures.signature IS 'HMAC-SHA256 签名（64位Hex），对 docHash+signer+sealId+signedAt 签名';
COMMENT ON COLUMN signatures.ip IS '签署 IP';
COMMENT ON COLUMN signatures.useragent IS '签署 UA';
COMMENT ON COLUMN signatures.status IS '1有效 0已撤销';
COMMENT ON COLUMN signatures.reason IS '撤销原因';
CREATE INDEX idx_sig_doc ON signatures (docid, status);
CREATE INDEX idx_sig_signer ON signatures (signer, signedat);
COMMENT ON COLUMN seals.id IS '印章标识（UUID）';
COMMENT ON COLUMN seals.name IS '印章名称';
COMMENT ON COLUMN seals.owner IS '所属人/部门';
COMMENT ON COLUMN seals.color IS '显示颜色';
COMMENT ON COLUMN seals.imgdata IS '印章图片 base64（可选）';
COMMENT ON COLUMN seals.status IS '1启用 0停用';
CREATE INDEX idx_seal_owner ON seals (owner, status);

-- ===== db-extend-data-security.sql =====

-- ============================================================
-- 数据安全扩展：查询出口分级管控（导出审批单）
-- 依赖：db.sql（基础库）
-- 说明：本文件已注册到 scripts/sql-files.mjs，bundle-sql 会自动合入 db-all.sql
-- ============================================================

CREATE TABLE IF NOT EXISTS data_export_approvals (
  id INT PRIMARY KEY IDENTITY(1,1),
  requestNo VARCHAR(32) NOT NULL,
  schemaKey VARCHAR(64) NOT NULL,
  tableName VARCHAR(64) NOT NULL,
  riskLevel VARCHAR(16) NOT NULL,
  requestedBy VARCHAR(64) NOT NULL,
  requestedAt TIMESTAMP NOT NULL,
  reason VARCHAR(500),
  rowLimit INT NOT NULL DEFAULT 10000,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  approvedBy VARCHAR(64),
  approvedAt TIMESTAMP,
  expiresAt TIMESTAMP NOT NULL,
  createdAt TIMESTAMP NOT NULL,
  updatedAt TIMESTAMP NOT NULL
);

-- ===== dameng 索引/约束/注释 =====
COMMENT ON COLUMN data_export_approvals.requestno IS '申请单号 EXP+时间戳+随机码';
COMMENT ON COLUMN data_export_approvals.schemakey IS '导出模板 key';
COMMENT ON COLUMN data_export_approvals.tablename IS '数据表';
COMMENT ON COLUMN data_export_approvals.risklevel IS '风险等级 low/medium/high';
COMMENT ON COLUMN data_export_approvals.requestedby IS '申请人';
COMMENT ON COLUMN data_export_approvals.reason IS '导出用途';
COMMENT ON COLUMN data_export_approvals.rowlimit IS '批准行数上限';
COMMENT ON COLUMN data_export_approvals.status IS 'pending/approved/rejected/expired/used';
COMMENT ON COLUMN data_export_approvals.approvedby IS '审批人（auto=低风险自动放行）';
COMMENT ON COLUMN data_export_approvals.expiresat IS '审批单有效期';
ALTER TABLE data_export_approvals ADD CONSTRAINT uk_export_request UNIQUE (requestno);
CREATE INDEX idx_export_status ON data_export_approvals (status);
CREATE INDEX idx_export_requester ON data_export_approvals (requestedby);

-- ===== db-extend-capabilities.sql =====

-- ============================================================
-- 新增能力扩展：操作快照 / 配置变更审计 / 归档记录
-- 依赖：db.sql（基础库）
-- 说明：本文件已注册到 scripts/sql-files.mjs，bundle-sql 会自动合入 db-all.sql
-- ============================================================

-- 高危操作上下文快照：用于事后「回放」某资源的操作链
CREATE TABLE IF NOT EXISTS audit_snapshots (
  id BIGINT NOT NULL IDENTITY(1,1),
  user_id VARCHAR(64) NOT NULL DEFAULT '',
  username VARCHAR(128) NOT NULL DEFAULT '',
  action VARCHAR(128) NOT NULL DEFAULT '',
  resource VARCHAR(128) NOT NULL DEFAULT '',
  resource_id VARCHAR(128) NOT NULL DEFAULT '',
  method VARCHAR(16) NOT NULL DEFAULT '',
  path VARCHAR(512) NOT NULL DEFAULT '',
  ip VARCHAR(64) NOT NULL DEFAULT '',
  user_agent VARCHAR(512) NOT NULL DEFAULT '',
  snapshot_json TEXT NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_snap_user (user_id),
  KEY idx_snap_action (action),
  KEY idx_snap_resource (resource, resource_id),
  KEY idx_snap_time (created_at)
);

-- 配置变更审计：运行时配置的每次修改都留痕，支持回滚
CREATE TABLE IF NOT EXISTS config_audit (
  id BIGINT NOT NULL IDENTITY(1,1),
  config_key VARCHAR(191) NOT NULL,
  old_value TEXT,
  new_value TEXT,
  operator VARCHAR(128) NOT NULL DEFAULT '',
  reason VARCHAR(512) NOT NULL DEFAULT '',
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_config_audit_key (config_key, id)
);

-- 归档运行记录：每次冷热分层归档的文件、行数与校验和
CREATE TABLE IF NOT EXISTS audit_archive_runs (
  id BIGINT NOT NULL IDENTITY(1,1),
  file_name VARCHAR(128) NOT NULL,
  rows INT NOT NULL DEFAULT 0,
  from_time TIMESTAMP(3) DEFAULT NULL,
  to_time TIMESTAMP(3) DEFAULT NULL,
  sha256 CHAR(64) NOT NULL,
  purged INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_archive_file (file_name)
);

-- ===== dameng 索引/约束/注释 =====
