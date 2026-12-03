#!/usr/bin/env node
/**
 * 审计留存 ≥180 天一致性门禁（零依赖）
 *
 * 核验等保三级「审计记录留存不少于 180 天」是否真正落地：
 *   1. .env.example 声明 AUDIT_RETENTION_DAYS 且 ≥180
 *   2. audit-retention 服务存在且复用 audit-archive（先归档后 purge）
 *   3. server.js 启动定时器并挂载到能力路由
 *   4. 前端审计链看板展示留存策略与手动执行入口
 *
 * 用法：node scripts/check-audit-retention.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, finish, readOr, rel, SERVER, ROOT } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file, line) => findings.push({ level, message, file, line });

const envExample = readOr(path.join(SERVER, '.env.example'));
const retentionMatch = envExample.match(/^\s*AUDIT_RETENTION_DAYS\s*=\s*(\d+)/m);
if (!retentionMatch) {
  add('critical', '.env.example 未声明 AUDIT_RETENTION_DAYS', 'server/.env.example');
} else if (Number(retentionMatch[1]) < 180) {
  add('critical', `AUDIT_RETENTION_DAYS=${retentionMatch[1]} < 180，不满足等保三级`, 'server/.env.example');
} else {
  add('pass', `AUDIT_RETENTION_DAYS=${retentionMatch[1]}（≥180）`, 'server/.env.example');
}
for (const key of ['AUDIT_RETENTION_ENABLED', 'AUDIT_RETENTION_INTERVAL_MS']) {
  if (new RegExp('^\\s*' + key + '\\s*=', 'm').test(envExample)) add('pass', `${key} 已声明`, 'server/.env.example');
  else add('warn', `${key} 未声明（将使用默认值）`, 'server/.env.example');
}

const servicePath = path.join(SERVER, 'services', 'audit-retention.js');
const service = readOr(servicePath);
if (!service) {
  add('critical', '缺少 services/audit-retention.js', 'server/services/audit-retention.js');
} else {
  add('pass', 'audit-retention 服务存在', 'server/services/audit-retention.js');
  if (/auditArchiveService\.archive\s*\(/.test(service) && /purge\s*:\s*!dryRun/.test(service)) {
    add('pass', '复用 audit-archive：先写 gzip/manifest 后 purge），dryRun 不删除', 'server/services/audit-retention.js');
  } else {
    add('critical', '未确认复用 audit-archive 的安全归档顺序', 'server/services/audit-retention.js');
  }
  if (/\.unref\?\.\(\)/.test(service)) {
    add('pass', '定时器 unref，不阻止进程退出', 'server/services/audit-retention.js');
  } else {
    add('warn', '未确认定时器 unref', 'server/services/audit-retention.js');
  }
}

const serverJs = readOr(path.join(SERVER, 'server.js'));
if (/createAuditRetentionService\s*\(/.test(serverJs) && /auditRetention\.start\(\)/.test(serverJs)) {
  add('pass', 'server.js 创建并启动留存定时器', 'server/server.js');
} else {
  add('critical', 'server.js 未创建/启动留存定时器', 'server/server.js');
}
if (/auditRetention/.test(readOr(path.join(SERVER, 'routes', 'capabilities.js')))) {
  add('pass', '能力路由已挂载留存策略查询与执行端点', 'server/routes/capabilities.js');
} else {
  add('critical', '能力路由缺少留存端点', 'server/routes/capabilities.js');
}

const compliance = readOr(path.join(SERVER, 'scripts', 'check-compliance.mjs'));
if (/AUDIT_RETENTION_DAYS.*audit-retention|createAuditRetentionService/.test(compliance)) {
  add('pass', '等保自查识别审计留存为自动核验项', 'server/scripts/check-compliance.mjs');
} else {
  add('critical', '等保自查未识别审计留存实现', 'server/scripts/check-compliance.mjs');
}

const chainView = readOr(path.join(ROOT, 'web', 'src', 'views', 'AuditChainView.vue'));
if (/auditRetention\s*\(/.test(chainView) && /runAuditRetention\s*\(/.test(chainView)) {
  add('pass', '前端审计链看板展示留存策略并提供手动执行', 'web/src/views/AuditChainView.vue');
} else {
  add('warn', '前端未展示留存策略（功能可用但不可视）', 'web/src/views/AuditChainView.vue');
}

// 测试文件存在性（有单测才算可回归）
if (fs.existsSync(path.join(SERVER, 'tests', 'audit-retention.test.js'))) {
  add('pass', '审计留存单测存在', 'server/tests/audit-retention.test.js');
} else {
  add('warn', '缺少审计留存单测', 'server/tests/audit-retention.test.js');
}

add('manual', '生产环境定时归档实际执行结果需真机核验（归档文件、manifest、主表清除量）', 'server/services/audit-retention.js');

finish('审计留存≥180天一致性门禁', {
  retentionDays: retentionMatch ? Number(retentionMatch[1]) : null,
}, findings, args);
