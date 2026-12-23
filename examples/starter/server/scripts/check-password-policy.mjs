#!/usr/bin/env node
/**
 * 密码生命周期策略自动化核验（零依赖）：
 *   首次强制改密 / 有效期 / 历史密码 / 复杂度 / 默认口令移除 / 前后端拦截闭环
 *
 * 用法：node scripts/check-password-policy.mjs [--json] [--strict]
 * 退出码：critical 失败=1；--strict 时 warn/manual 也失败。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, finish, readOr, SERVER, ROOT } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });

const read = (p) => readOr(path.join(SERVER, p));
const files = {
  service: read('services/password-policy.js'),
  server: read('server.js'),
  system: read('routes/system.js'),
  sql: read('db-extend-password-policy.sql'),
  bundle: read('db-all.sql'),
  env: read('.env.example'),
  compliance: read('scripts/check-compliance.mjs'),
  securityKit: readOr(path.resolve(ROOT, '../../packages/auth-kit/src/security.js')),
  login: readOr(path.join(ROOT, 'web/src/views/LoginView.vue')),
  router: readOr(path.join(ROOT, 'web/src/router.ts')),
  api: readOr(path.join(ROOT, 'web/src/services/api.ts')),
  changePwd: readOr(path.join(ROOT, 'web/src/views/ChangePasswordView.vue')),
  readme: readOr(path.join(ROOT, 'README.md')),
  assistant: readOr(path.join(ROOT, 'web/src/components/AiAssistant.vue')),
  initAdmin: read('scripts/init-admin.mjs'),
};

const expect = (name, file, re, msg) => {
  if (!re.test(file)) add('critical', `${name}：未检出（${msg}）`);
  else add('pass', `${name}：已检出`);
};

// 1. 策略服务与数据模型
expect('策略服务存在', files.service, /ensurePasswordPolicySchema|getPasswordStatus/, 'services/password-policy.js');
// 回归防护：hasColumn 必须限定当前库（table_schema = DATABASE()），
// 且 SHOW COLUMNS 分支不得用 ? 占位符（MySQL 下必抛 ER_PARSE_ERROR 导致跨库误判、静默跳过补列）
if (/table_schema\s*=\s*DATABASE\(\)/.test(files.service)) add('pass', '列探测限定当前库（table_schema = DATABASE()）');
else add('critical', '列探测缺少 table_schema = DATABASE()，同实例多库会误判列已存在', 'services/password-policy.js');
if (/SHOW COLUMNS FROM users LIKE \?/.test(files.service)) add('critical', 'SHOW COLUMNS ... LIKE ? 占位符在 MySQL 下必抛错', 'services/password-policy.js');
else add('pass', 'SHOW COLUMNS 分支未使用非法 ? 占位符');
expect('首次强制改密字段', files.sql, /must_change_password/, 'db-extend-password-policy.sql');
expect('改密时间字段', files.sql, /password_changed_at/, 'db-extend-password-policy.sql');
expect('历史密码表', files.sql, /CREATE TABLE IF NOT EXISTS password_history/, 'db-extend-password-policy.sql');
expect('合集 SQL 已同步', files.bundle, /password_history/, 'db-all.sql 需重新生成（npm run sql:bundle）');
if (['PASSWORD_MAX_AGE_DAYS', 'PASSWORD_HISTORY_COUNT', 'PASSWORD_FORCE_FIRST_CHANGE'].every((k) => new RegExp('^\\s*' + k + '\\s*=', 'm').test(files.env))) add('pass', '策略配置项齐全');
else add('critical', '密码策略配置项缺失（.env.example）');

// 2. 后端闭环
expect('服务启动时自动迁移', files.server, /ensurePasswordPolicySchema\(pool/, 'server.js');
expect('登录返回改密标记', files.server, /mustChangePassword:/, 'server.js /api/login');
expect('服务端强制拦截', files.server, /createPasswordPolicyGuard\(pool\)/, 'server.js 全局网关');
expect('改密校验历史密码', files.system, /assertPasswordNotReused/, 'routes/system.js');
expect('改密写入历史并清标记', files.system, /recordPasswordChange/, 'routes/system.js');
expect('重置密码强制首次改密', files.system, /markPasswordChangeRequired/, 'routes/system.js 重置路由');
expect('管理员初始化走完整复杂度', files.initAdmin, /validatePassword\(PASSWORD/, 'scripts/init-admin.mjs');
expect('复杂度校验实现', files.securityKit, /requireSpecial/, 'auth-kit validatePassword');

// 3. 前端闭环
expect('登录跳转强制改密', files.login, /mustChangePassword[\s\S]{0,200}change-password/, 'LoginView.vue');
expect('路由守卫拦截', files.router, /passwordChangeRequired[\s\S]{0,120}change-password/, 'router.ts beforeEach');
expect('API 403 兜底跳转', files.api, /PASSWORD_CHANGE_REQUIRED/, 'services/api.ts 响应拦截器');
expect('改密页强制模式', files.changePwd, /forceChange/, 'ChangePasswordView.vue');

// 4. 默认口令移除
const demoPwd = new RegExp('Admin@2026' + 'pass|admin123|默认账号\\s*admin');
if (demoPwd.test(files.readme) || demoPwd.test(files.assistant)) add('critical', '文档/UI 仍含演示口令或默认账号说明', 'README.md / AiAssistant.vue');
else add('pass', '演示口令已从文档与 UI 移除');

// 5. 等保自查项覆盖
expect('等保自查纳入密码策略', files.compliance, /首次登录强制改密[\s\S]{0,500}历史口令不可复用/, 'check-compliance.mjs');

finish('password-policy', '密码生命周期策略闭环核验', findings, args);
