#!/usr/bin/env node
/**
 * 行级数据权限门禁（零依赖静态核验）：
 *  1) 作用域连接池 + AsyncLocalStorage 自动注入（业务接口零手写过滤）
 *  2) fail-closed / 管理员放行 / JOIN 多表参数补齐 / 导出继承
 *  3) 组织绑定 + 业务表 orgId 约定（SQL 表定义）
 *  4) 单测覆盖；真实村镇数据归属与跨村审批流标 manual
 *
 * 用法：node scripts/check-row-level-scope.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });
const has = (src, re) => re.test(src || '');
const read = (p) => readOr(path.join(SERVER, p));

const sq = read('services/scope-query.js');
const os = read('services/org-scope.js');
const serverSrc = read('server.js');
const exportQ = read('services/export-queue.js');
const sql = read('db-extend-common.sql');
const test = read('tests/scope-query.test.js');

if (fs.existsSync(path.join(SERVER, 'services', 'scope-query.js'))) add('pass', '作用域查询服务存在', 'server/services/scope-query.js');
else add('critical', '作用域查询服务缺失', 'server/services/scope-query.js');

if (has(sq, /AsyncLocalStorage/) && has(sq, /scopeStorage\.run/)) add('pass', 'AsyncLocalStorage 承载请求作用域（并发不串号）', 'server/services/scope-query.js');
else add('critical', '缺少异步上下文隔离，并发请求可能串数据', 'server/services/scope-query.js');

if (has(sq, /aliases\.flatMap\(\(\) => safeCodes\)/)) add('pass', 'JOIN 多表组织参数按占位符补齐', 'server/services/scope-query.js');
else add('critical', 'JOIN 多表时参数数量不匹配（SQL 问号与参数对不上）', 'server/services/scope-query.js');

if (has(sq, /__NO_ORG__/) && has(sq, /scope\.admin/)) add('pass', 'fail-closed 恒空 + 管理员放行已实现', 'server/services/scope-query.js');
else add('critical', 'fail-closed 或管理员放行缺失', 'server/services/scope-query.js');

if (has(serverSrc, /wrapPoolWithScope/) && has(serverSrc, /app\.locals\.pool = wrapPoolWithScope/)) add('pass', '作用域连接池已替换 app.locals.pool（业务接口零改动）', 'server/server.js');
else add('critical', '作用域连接池未接线到业务路由入口', 'server/server.js');

if (has(os, /runWithScope/) && has(serverSrc, /orgScope\.middleware/)) add('pass', '组织中间件在异步上下文注入作用域', 'server/services/org-scope.js');
else add('critical', '组织中间件未承载作用域', 'server/services/org-scope.js');

if (has(exportQ, /scopeSnapshot/) && has(exportQ, /scopeStorage\.run/)) add('pass', '异步导出继承提交时作用域（D3 防绕过）', 'server/services/export-queue.js');
else add('critical', '导出未继承行级作用域，存在"列表过滤、导出全量"绕过', 'server/services/export-queue.js');

if (has(sql, /CREATE TABLE IF NOT EXISTS scope_demo_records/) && has(sql, /orgId VARCHAR\(64\)/)) add('pass', '业务表 orgId 约定与示例表已定义', 'server/db-extend-common.sql');
else add('critical', '缺少业务表 orgId 约定', 'server/db-extend-common.sql');

if (has(test, /JOIN 多张/) && has(test, /并发请求作用域互不串号/) && has(test, /fail-closed/)) add('pass', '注入/并发/fail-closed 单测覆盖', 'server/tests/scope-query.test.js');
else add('warn', '行级权限单测覆盖不足', 'server/tests/scope-query.test.js');

add('manual', '项目业务表需逐表加 orgId 并登记 ORG_SCOPED_TABLES；真实数据归属核验需人工');
add('manual', '跨村查询授权审批流与村/镇组织名录导入需项目侧确认');

finish('行级数据权限门禁', {
  autoInject: has(serverSrc, /app\.locals\.pool = wrapPoolWithScope/),
  exportInherited: has(exportQ, /scopeSnapshot/),
}, findings, args);
