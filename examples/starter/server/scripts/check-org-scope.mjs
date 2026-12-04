#!/usr/bin/env node
/**
 * 组织作用域基座门禁（零依赖静态核验）：
 *  1) 绑定表与 base_data 组织树（镇/村展开）
 *  2) fail-closed 语义（无绑定不给通配、树失败只保留精确 code）
 *  3) 上下文中间件接线 + 管理 API
 *  4) 单测覆盖；真实组织名录/授权审批流标 manual
 *
 * 用法：node scripts/check-org-scope.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });
const has = (src, re) => re.test(src || '');
const read = (p) => readOr(path.join(SERVER, p));

const svc = read('services/org-scope.js');
const route = read('routes/org.js');
const serverSrc = read('server.js');
const sql = read('db-extend-common.sql');
const test = read('tests/org-scope.test.js');

if (fs.existsSync(path.join(SERVER, 'services', 'org-scope.js'))) add('pass', '组织作用域服务存在', 'server/services/org-scope.js');
else add('critical', '组织作用域服务缺失', 'server/services/org-scope.js');

if (has(sql, /CREATE TABLE IF NOT EXISTS user_org_bindings/) && has(sql, /uk_user_org/)) add('pass', '用户组织绑定表（可多绑=跨村授权）已定义', 'server/db-extend-common.sql');
else add('critical', '缺少 user_org_bindings 表或多绑唯一键', 'server/db-extend-common.sql');

if (has(svc, /expandTree/) && has(svc, /parentCode/)) add('pass', '组织树展开（自己+子孙）已实现', 'server/services/org-scope.js');
else add('critical', '缺少组织树展开逻辑', 'server/services/org-scope.js');

if (has(svc, /return \{ codes: \[\]/) && has(svc, /isAdmin\(req\)/)) add('pass', 'fail-closed + 管理员显式放行已实现', 'server/services/org-scope.js');
else add('critical', 'fail-closed 或管理员放行语义缺失', 'server/services/org-scope.js');

if (has(serverSrc, /orgScope\.middleware/) && has(serverSrc, /createOrgRouter/)) add('pass', '上下文中间件与管理路由已接线', 'server/server.js');
else add('critical', 'orgScope 未接线到 server.js', 'server/server.js');

if (has(route, /\/org\/my-scope/) && has(route, /adminOnly/)) add('pass', '自查接口与管理员绑定接口就绪', 'server/routes/org.js');
else add('critical', '组织绑定 API 不完整', 'server/routes/org.js');

if (has(test, /跨村授权/) && has(test, /fail-closed/)) add('pass', '树展开/跨村/fail-closed 单测覆盖', 'server/tests/org-scope.test.js');
else add('warn', '组织作用域单测覆盖不足', 'server/tests/org-scope.test.js');

add('manual', '真实村镇组织名录导入、跨村授权审批流与数据归属核验需项目侧确认');
add('manual', '行级过滤自动注入在第二批接入，当前仅提供基座（req.orgScope）');

finish('组织作用域基座门禁', {
  service: fs.existsSync(path.join(SERVER, 'services', 'org-scope.js')),
  middleware: has(serverSrc, /orgScope\.middleware/),
}, findings, args);
