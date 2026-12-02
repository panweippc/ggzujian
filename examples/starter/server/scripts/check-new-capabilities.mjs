/**
 * 新增能力一致性门禁（零依赖）：
 * 校验 11 项新能力（6/7/15/16/17/18/19/20/21/22/23）的服务、路由、SQL、前端页面与菜单导览是否接线完整。
 * 防止「服务写了但没挂载」「菜单加了但导览没同步」这类回退。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, finish, SERVER, WEB, rel, readOr } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const has = (file, needle, label, level = 'critical') => {
  const text = readOr(file);
  if (!text) findings.push({ level, file: rel(file), message: `${label}：文件缺失` });
  else if (!text.includes(needle)) findings.push({ level, file: rel(file), message: `${label}：缺少「${needle}」` });
  else findings.push({ level: 'pass', file: rel(file), message: label });
};

// 1. 后端服务模块
const services = {
  'audit-snapshot.js': '6 操作快照',
  'root-cause.js': '7 根因归因',
  'audit-archive.js': '15 审计归档',
  'dialect-ddl.js': '17 SQL 方言',
  'config-audit.js': '20 配置回滚',
  'export-queue.js': '23 导出队列',
};
for (const [file, label] of Object.entries(services)) {
  has(path.join(SERVER, 'services', file), 'export ', `${label}服务模块`);
}

// 2. 后端挂载与自动快照
has(path.join(SERVER, 'server.js'), 'createCapabilitiesRouter', '能力路由挂载');
has(path.join(SERVER, 'server.js'), 'app.locals.auditSnapshot', '快照服务注入 locals');
has(path.join(SERVER, 'server.js'), 'exportQueue.startWorker', '导出 worker 启动');
has(path.join(SERVER, 'middleware', 'auto-audit.js'), 'snapshotSvc.capture', '高危操作自动快照');
has(path.join(SERVER, 'routes', 'gateway-ext.js'), '/api/api-docs.json', '16 OpenAPI 公开文档路由');

// 3. SQL 表
const allSql = readOr(path.join(SERVER, 'db-all.sql'));
for (const [table, label] of [['audit_snapshots', '快照表'], ['config_audit', '配置审计表'], ['audit_archive_runs', '归档记录表']]) {
  findings.push(allSql.includes(table)
    ? { level: 'pass', file: 'server/db-all.sql', message: `${label}已合入` }
    : { level: 'critical', file: 'server/db-all.sql', message: `${label}缺失` });
}

// 4. 前端页面与 API
has(path.join(WEB, 'src', 'services', 'api.ts'), 'capabilitiesApi', '前端 API 契约');
has(path.join(WEB, 'src', 'views', 'ApiDocsView.vue'), 'api-docs.json', '16 接口文档接真实 OpenAPI');
has(path.join(WEB, 'src', 'views', 'OnboardingView.vue'), 'getConfigs', '18 引导页配置化');
has(path.join(WEB, 'src', 'views', 'SecurityCheckView.vue'), 'security_check_history', '19 自检报告快照与对比');
has(path.join(WEB, 'src', 'views', 'AuditChainView.vue'), 'verify-chain', '21 审计链看板');
has(path.join(WEB, 'src', 'views', 'AIOpsView.vue'), 'diagnoseRootCause', '7 根因归因 UI');
has(path.join(WEB, 'src', 'views', 'AIOpsView.vue'), 'cacheStats', '22 趋势采样');
has(path.join(WEB, 'src', 'views', 'ExportCenterView.vue'), 'submitExport', '23 导出任务中心 UI');
has(path.join(WEB, 'src', 'views', 'ConfigView.vue'), 'configHistory', '20 配置回滚 UI');

// 5. 菜单与导览一致性（用户约定：新增菜单必须同步 LOGIN_MODULES）
const config = readOr(path.join(WEB, 'src', 'config.ts'));
const router = readOr(path.join(WEB, 'src', 'router.ts'));
for (const [name, p] of [['审计链看板', '/audit-chain'], ['导出任务中心', '/export-center']]) {
  const inSide = config.includes(`path: '${p}'`);
  const inLogin = config.includes(`name: '${name}'`);
  const inRouter = router.includes(`path: '${p.slice(1)}'`);
  findings.push(inSide ? { level: 'pass', message: `${name}：侧边菜单` } : { level: 'critical', message: `${name}：侧边菜单缺失` });
  findings.push(inLogin ? { level: 'pass', message: `${name}：登录页导览` } : { level: 'critical', message: `${name}：登录页导览未同步` });
  findings.push(inRouter ? { level: 'pass', message: `${name}：路由` } : { level: 'critical', message: `${name}：路由缺失` });
}

// 6. 环境配合项：PG 真机迁移与告警平台需人工，显式标注不静默通过
findings.push({ level: 'manual', message: 'PG 迁移执行路径需安装 pg 并准备 PostgreSQL 实例后人工验证（本地 dry-run 已通过）' });
findings.push({ level: 'manual', message: 'Prometheus Alertmanager 需单独部署并配置接收渠道（规则文件已就位）' });

finish('新增能力一致性', '服务/路由/SQL/前端/菜单导览接线检查', findings, args);
