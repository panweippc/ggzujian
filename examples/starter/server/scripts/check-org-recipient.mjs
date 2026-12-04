#!/usr/bin/env node
/**
 * 消息按辖区分发门禁（零依赖静态核验）：
 *  1) 辖区收件人表达式（role@org / user@org）+ 事件组织上下文传递
 *  2) fail-closed：无组织上下文/无成员不广播、不误发 admin
 *  3) 组织归属列（employees/user_roles/notifications）幂等补列
 *  4) 单测覆盖；真实角色名录与超期策略配置标 manual
 *
 * 用法：node scripts/check-org-recipient.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });
const has = (src, re) => re.test(src || '');
const read = (p) => readOr(path.join(SERVER, p));

const resolver = read('services/recipient-resolver.js');
const bridge = read('services/notification-bridge.js');
const sql = read('db-extend-common.sql');
const test = read('tests/recipient-resolver.test.js');

if (fs.existsSync(path.join(SERVER, 'services', 'recipient-resolver.js'))) add('pass', '辖区收件人解析服务存在', 'server/services/recipient-resolver.js');
else add('critical', '辖区收件人解析服务缺失', 'server/services/recipient-resolver.js');

if (has(resolver, /role:[^']+@org:/) && has(resolver, /@org:\{data\}/)) add('pass', 'role@org 与 {data} 动态表达式已实现', 'server/services/recipient-resolver.js');
else add('critical', '缺少按数据组织动态解析的表达式', 'server/services/recipient-resolver.js');

if (has(resolver, /user:[^']+@org:/) && has(resolver, /不属于该组织/)) add('pass', 'user@org 校验用户归属，防跨辖区误发', 'server/services/recipient-resolver.js');
else add('warn', 'user@org 归属校验缺失', 'server/services/recipient-resolver.js');

if (has(resolver, /缺少事件组织上下文/) && has(resolver, /按 fail-closed 跳过/)) add('pass', '缺少组织上下文时 fail-closed 跳过', 'server/services/recipient-resolver.js');
else add('critical', '辖区表达式在上下文缺失时未 fail-closed（可能误发全员）', 'server/services/recipient-resolver.js');

if (has(bridge, /resolveEventOrg/) && has(bridge, /orgScope: req\?\.orgScope/)) add('pass', '审计事件传递组织上下文到通知桥接器', 'server/services/notification-bridge.js');
else add('critical', '通知桥接器未拿到事件组织上下文', 'server/services/notification-bridge.js');

if (has(bridge, /skipped: 'no_recipient', reason/) && !has(bridge, /users\.add\('admin'\)/)) add('pass', '桥接器无收件人时跳过（不在桥接层兜底 admin）', 'server/services/notification-bridge.js');
else add('warn', '需复核桥接器无收件人兜底策略', 'server/services/notification-bridge.js');

for (const table of ['employees', 'user_roles', 'notifications']) {
  if (has(sql, new RegExp(`TABLE_NAME='${table}' AND COLUMN_NAME='orgId'`))) add('pass', `${table}.orgId 幂等补列已定义`, 'server/db-extend-common.sql');
  else add('warn', `${table}.orgId 补列未见`, 'server/db-extend-common.sql');
}

if (has(test, /只发给该组织的网格员/) && has(test, /fail-closed/) && has(test, /跨组织不加入/)) add('pass', '辖区解析/校验/fail-closed 单测覆盖', 'server/tests/recipient-resolver.test.js');
else add('warn', '辖区收件人单测覆盖不足', 'server/tests/recipient-resolver.test.js');

add('manual', '真实网格员/村书记角色名录与组织归属需项目侧导入核验');
add('manual', '超期自动通知村书记等业务规则需项目配置触发条件与规则行');

finish('消息按辖区分发门禁', {
  dynamicRecipient: has(resolver, /@org:\{data\}/),
  failClosed: has(resolver, /按 fail-closed 跳过/),
}, findings, args);
