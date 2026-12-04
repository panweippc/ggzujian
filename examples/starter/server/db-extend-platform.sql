-- ============================================================================
-- 平台化能力扩展表（工作流 / 表单设计 / 报表 / 多租户 / 套餐 / 合规 / 集成）
-- 全部幂等，可重复执行；导入务必带 --default-character-set=utf8mb4
-- ============================================================================

-- ---------- 1. 工作流引擎 ----------
CREATE TABLE IF NOT EXISTS workflow_definitions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE COMMENT '流程编码，如 leave/expense',
  name VARCHAR(128) NOT NULL COMMENT '流程名称',
  description VARCHAR(500) DEFAULT '',
  nodes JSON NOT NULL COMMENT '节点定义 [{id,name,type,assignee,approvers}]',
  edges JSON DEFAULT NULL COMMENT '连线定义 [{from,to,condition}]',
  status TINYINT NOT NULL DEFAULT 1 COMMENT '1启用 0停用',
  version INT NOT NULL DEFAULT 1,
  createdBy VARCHAR(64) DEFAULT '',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS workflow_instances (
  id INT AUTO_INCREMENT PRIMARY KEY,
  defCode VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  initiator VARCHAR(64) NOT NULL,
  businessKey VARCHAR(128) DEFAULT NULL COMMENT '关联业务单据ID',
  formData JSON DEFAULT NULL COMMENT '提交的表单数据快照',
  currentNode VARCHAR(64) DEFAULT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'running' COMMENT 'running/approved/rejected/cancelled',
  startedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  endedAt DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SET @has_idx = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='workflow_instances' AND INDEX_NAME='idx_wf_inst_status');
SET @sql = IF(@has_idx=0, 'CREATE INDEX idx_wf_inst_status ON workflow_instances(status, initiator)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS workflow_tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  instanceId INT NOT NULL,
  nodeId VARCHAR(64) NOT NULL,
  assignee VARCHAR(64) NOT NULL COMMENT '待办人用户名',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected/skipped',
  comment VARCHAR(500) DEFAULT '',
  handledAt DATETIME DEFAULT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
SET @has_idx2 = (SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='workflow_tasks' AND INDEX_NAME='idx_wf_task_assignee');
SET @sql2 = IF(@has_idx2=0, 'CREATE INDEX idx_wf_task_assignee ON workflow_tasks(assignee, status)', 'SELECT 1');
PREPARE stmt2 FROM @sql2; EXECUTE stmt2; DEALLOCATE PREPARE stmt2;

-- ---------- 2. 表单设计器 ----------
CREATE TABLE IF NOT EXISTS form_schemas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  schemaData JSON NOT NULL COMMENT '字段配置数组',
  status TINYINT NOT NULL DEFAULT 1,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 3. 报表 / BI ----------
CREATE TABLE IF NOT EXISTS report_definitions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'chart' COMMENT 'chart/table',
  chartType VARCHAR(20) DEFAULT 'bar' COMMENT 'bar/line/pie',
  sqlTemplate TEXT NOT NULL COMMENT '只读查询SQL模板（平台校验仅允许SELECT）',
  description VARCHAR(500) DEFAULT '',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 4. 多租户 ----------
CREATE TABLE IF NOT EXISTS tenants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  planId INT DEFAULT NULL,
  status TINYINT NOT NULL DEFAULT 1,
  config JSON DEFAULT NULL COMMENT '租户级配置覆盖',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  limits JSON NOT NULL COMMENT '配额 {maxUsers,maxStorageMb,modules:[]}',
  price DECIMAL(10,2) DEFAULT 0,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 用户-租户关联（字段级隔离用）
CREATE TABLE IF NOT EXISTS user_tenants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(64) NOT NULL,
  tenantId INT NOT NULL,
  roleInTenant VARCHAR(32) DEFAULT 'member',
  UNIQUE KEY uk_user_tenant (username, tenantId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 5. 安全合规 ----------
-- 字段分级分类策略
CREATE TABLE IF NOT EXISTS data_classification (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tableName VARCHAR(64) NOT NULL,
  columnName VARCHAR(64) NOT NULL,
  level VARCHAR(20) NOT NULL COMMENT 'public/internal/sensitive/secret',
  maskRule VARCHAR(32) DEFAULT NULL COMMENT 'phone/idcard/email/name/none',
  encrypt TINYINT NOT NULL DEFAULT 0 COMMENT '是否加密存储',
  UNIQUE KEY uk_table_col (tableName, columnName)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 委托授权（代理审批/代办）
CREATE TABLE IF NOT EXISTS delegations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  fromUser VARCHAR(64) NOT NULL,
  toUser VARCHAR(64) NOT NULL,
  reason VARCHAR(200) DEFAULT '',
  startTime DATETIME NOT NULL,
  endTime DATETIME NOT NULL,
  status TINYINT NOT NULL DEFAULT 1,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 6. 事件订阅 / Webhook ----------
CREATE TABLE IF NOT EXISTS event_subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  eventKey VARCHAR(64) NOT NULL COMMENT '领域事件，如 audit.danger',
  targetUrl VARCHAR(500) NOT NULL COMMENT '回调地址',
  secret VARCHAR(128) DEFAULT NULL COMMENT '签名密钥（加密存储）',
  enabled TINYINT NOT NULL DEFAULT 1,
  lastTriggerAt DATETIME DEFAULT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 7. 数据集成 / ETL ----------
CREATE TABLE IF NOT EXISTS etl_pipelines (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(128) NOT NULL,
  sourceType VARCHAR(32) NOT NULL COMMENT 'mysql/csv/api',
  sourceConfig JSON NOT NULL,
  targetTable VARCHAR(64) NOT NULL,
  fieldMap JSON NOT NULL,
  cron VARCHAR(64) DEFAULT NULL,
  status TINYINT NOT NULL DEFAULT 0,
  lastRunAt DATETIME DEFAULT NULL,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 8. 开放平台 API 密钥 ----------
CREATE TABLE IF NOT EXISTS api_keys (
  id INT AUTO_INCREMENT PRIMARY KEY,
  appName VARCHAR(128) NOT NULL,
  accessKey VARCHAR(64) NOT NULL UNIQUE,
  secretHash VARCHAR(128) NOT NULL COMMENT 'secret 的哈希，不明文存储',
  scopeList JSON DEFAULT NULL COMMENT '授权范围，如 ["read:users","write:workflow"]',
  expiresAt DATETIME DEFAULT NULL,
  status TINYINT NOT NULL DEFAULT 1,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------- 9. 智能巡检规则 ----------
CREATE TABLE IF NOT EXISTS ai_inspect_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(128) NOT NULL,
  ruleType VARCHAR(32) NOT NULL COMMENT 'log/anomaly/usage',
  config JSON NOT NULL COMMENT '检测规则',
  enabled TINYINT NOT NULL DEFAULT 1,
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

-- ---------- 数据大屏（配置驱动）----------
CREATE TABLE IF NOT EXISTS screen_configs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL UNIQUE COMMENT '大屏编码',
  name VARCHAR(128) NOT NULL COMMENT '大屏名称',
  title VARCHAR(200) DEFAULT '' COMMENT '屏顶标题',
  theme VARCHAR(32) DEFAULT 'tech-dark' COMMENT '主题',
  width INT DEFAULT 1920 COMMENT '基准画布宽',
  height INT DEFAULT 1080 COMMENT '基准画布高',
  refreshMs INT DEFAULT 1000 COMMENT '刷新间隔毫秒',
  status TINYINT DEFAULT 1 COMMENT '1启用 0停用',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS screen_widgets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  screenCode VARCHAR(64) NOT NULL COMMENT '所属大屏编码',
  type VARCHAR(20) NOT NULL DEFAULT 'kpi' COMMENT 'kpi/line/bar/pie/table',
  title VARCHAR(128) DEFAULT '' COMMENT '组件标题',
  reportCode VARCHAR(64) NOT NULL COMMENT '绑定的报表定义编码',
  x INT DEFAULT 0 COMMENT '栅格起始列(0-23)',
  y INT DEFAULT 0 COMMENT '栅格起始行',
  w INT DEFAULT 6 COMMENT '占列数',
  h INT DEFAULT 4 COMMENT '占行数',
  options TEXT COMMENT 'JSON: {xField,yField,unit,color,precision,decimals}',
  sort INT DEFAULT 0 COMMENT '排序',
  status TINYINT DEFAULT 1 COMMENT '1显示 0隐藏',
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  KEY idx_screen_widgets_code (screenCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 示例大屏：复用底座报表，KPI 用两条只读计数报表
INSERT IGNORE INTO report_definitions (code, name, type, chartType, sqlTemplate, description) VALUES
('screen_user_total', '用户总数', 'chart', 'kpi', 'SELECT COUNT(*) value FROM users', '大屏KPI-用户数'),
('screen_log_total', '日志总数', 'chart', 'kpi', 'SELECT COUNT(*) value FROM operation_logs', '大屏KPI-日志数');

INSERT IGNORE INTO screen_configs (code, name, title, theme, width, height, refreshMs, status) VALUES
('demo-overview', '示例数据大屏', '运行总览 · 实时监控', 'tech-dark', 1920, 1080, 1000, 1);

INSERT IGNORE INTO screen_widgets (screenCode, type, title, reportCode, x, y, w, h, options, sort, status) VALUES
('demo-overview','kpi','用户总数','screen_user_total',0,0,6,4,'{"valueField":"value","unit":"人","color":"#38bdf8","trend":12.5}',1,1),
('demo-overview','kpi','日志总量','screen_log_total',6,0,6,4,'{"valueField":"value","unit":"条","color":"#a78bfa"}',2,1),
('demo-overview','kpi','在线会话','screen_online_now',12,0,6,4,'{"valueField":"value","unit":"个","color":"#34d399"}',3,1),
('demo-overview','kpi','今日操作','screen_action_today',18,0,6,4,'{"valueField":"value","unit":"次","color":"#fbbf24"}',4,1),
('demo-overview','line','登录趋势','login_trend',0,4,14,8,'{"xField":"d","yField":"c","color":"#38bdf8"}',5,1),
('demo-overview','pie','操作类型分布','action_dist',14,4,10,8,'{"xField":"action","yField":"c"}',6,1),
('demo-overview','bar','操作次数排行','action_dist',0,12,24,8,'{"xField":"action","yField":"c","color":"#818cf8"}',7,1);

-- ---------- 数据大屏：三套内置模板 ----------
-- 主题：tech-dark 深空科技蓝 / neon-purple 暗夜霓虹紫 / light-business 浅色商务
INSERT IGNORE INTO report_definitions (code, name, type, chartType, sqlTemplate, description) VALUES
('screen_user_new_today', '今日新增用户', 'chart', 'kpi', 'SELECT COUNT(*) value FROM users WHERE DATE(created_at)=CURDATE()', '大屏KPI-今日新用户'),
('screen_action_today', '今日操作', 'chart', 'kpi', 'SELECT COUNT(*) value FROM operation_logs WHERE DATE(createdAt)=CURDATE()', '大屏KPI-今日操作'),
('screen_online_now', '当前在线会话', 'chart', 'kpi', 'SELECT COUNT(*) value FROM user_sessions', '大屏KPI-在线会话'),
('screen_slow_api', '慢接口数', 'chart', 'kpi', 'SELECT COUNT(*) value FROM operation_logs WHERE durationMs>1000', '大屏KPI-慢接口'),
('screen_action_by_module', '模块操作分布', 'chart', 'bar', 'SELECT module, COUNT(*) c FROM operation_logs GROUP BY module ORDER BY c DESC', '按模块统计操作'),
('screen_user_growth', '用户增长趋势', 'chart', 'line', 'SELECT DATE(created_at) d, COUNT(*) c FROM users GROUP BY DATE(created_at) ORDER BY d', '按天累计新用户'),
('screen_action_hour', '今日操作时段', 'chart', 'bar', 'SELECT HOUR(createdAt) h, COUNT(*) c FROM operation_logs WHERE DATE(createdAt)=CURDATE() GROUP BY HOUR(createdAt) ORDER BY h', '按小时统计今日操作'),
('screen_login_user_dist', '登录用户排行', 'chart', 'pie', 'SELECT username, COUNT(*) c FROM operation_logs WHERE action=\'login\' GROUP BY username ORDER BY c DESC LIMIT 8', '登录活跃用户占比');

INSERT IGNORE INTO screen_configs (code, name, title, theme, width, height, refreshMs, status) VALUES
('demo-growth', '用户增长大屏', '用户增长 · 用户维度分析', 'neon-purple', 1920, 1080, 1000, 1),
('demo-monitor', '系统监控大屏', '系统监控 · 运行状态', 'light-business', 1920, 1080, 2000, 1);

INSERT IGNORE INTO screen_widgets (screenCode, type, title, reportCode, x, y, w, h, options, sort, status) VALUES
-- 用户增长（暗夜霓虹紫）
('demo-growth','kpi','用户总数','screen_user_total',0,0,6,4,'{"valueField":"value","unit":"人","color":"#c084fc","trend":12.5}',1,1),
('demo-growth','kpi','今日新增','screen_user_new_today',6,0,6,4,'{"valueField":"value","unit":"人","color":"#f472b6","trend":8.2}',2,1),
('demo-growth','kpi','今日登录','screen_action_today',12,0,6,4,'{"valueField":"value","unit":"次","color":"#22d3ee"}',3,1),
('demo-growth','kpi','在线会话','screen_online_now',18,0,6,4,'{"valueField":"value","unit":"个","color":"#34d399"}',4,1),
('demo-growth','line','用户增长趋势','screen_user_growth',0,4,16,8,'{"xField":"d","yField":"c","color":"#c084fc"}',5,1),
('demo-growth','pie','登录用户排行','screen_login_user_dist',16,4,8,8,'{"xField":"username","yField":"c"}',6,1),
('demo-growth','bar','模块操作分布','screen_action_by_module',0,12,24,8,'{"xField":"module","yField":"c","color":"#f472b6"}',7,1),
-- 系统监控（浅色商务）
('demo-monitor','kpi','今日操作','screen_action_today',0,0,6,4,'{"valueField":"value","unit":"次","color":"#2563eb"}',1,1),
('demo-monitor','kpi','在线会话','screen_online_now',6,0,6,4,'{"valueField":"value","unit":"个","color":"#0891b2"}',2,1),
('demo-monitor','kpi','慢接口','screen_slow_api',12,0,6,4,'{"valueField":"value","unit":"个","color":"#d97706"}',3,1),
('demo-monitor','kpi','日志总量','screen_log_total',18,0,6,4,'{"valueField":"value","unit":"条","color":"#059669"}',4,1),
('demo-monitor','bar','今日操作时段','screen_action_hour',0,4,14,8,'{"xField":"h","yField":"c","color":"#2563eb"}',5,1),
('demo-monitor','pie','操作类型分布','action_dist',14,4,10,8,'{"xField":"action","yField":"c"}',6,1),
('demo-monitor','line','登录趋势','login_trend',0,12,24,8,'{"xField":"d","yField":"c","color":"#0891b2"}',7,1);

SELECT 'db-extend-platform.sql applied' AS result;
