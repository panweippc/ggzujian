/**
 * 第二批 16 项功能接线核验（零依赖）
 *
 * 逐项校验每个功能在四处接线齐全：
 *   1) 能力注册表 capabilities.json 含该 id
 *   2) 前端 view 文件存在
 *   3) router.ts 注册了对应 routeName
 *   4) config.ts 的 SIDE_MENUS 与 LOGIN_MODULES 均含对应 path / 名称
 *   5) view 真的发起数据请求（xxxApi / api.get / fetch / 导入函数 / GenericModuleView），
 *      杜绝"只有前端壳子、点击报错"；纯本地能力（theme-editor）列入白名单例外
 * 另核验通用 module-data 后端路由存在且已注册进 server.js，
 * 以及 api.ts 暴露 moduleDataApi。
 *
 * 用法：
 *   node scripts/check-new-modules.mjs            表格报告
 *   node scripts/check-new-modules.mjs --json     JSON
 *   node scripts/check-new-modules.mjs --strict   接线断裂阻断
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, finish, readOr, ROOT, WEB, SERVER, rel } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];

// 16 项功能：id / view / routeName / menuPath / 导览名称 / apiPrefix（至少一个在源码出现）
const MODULES = [
  { id: 'approval-center', view: 'ApprovalCenterView.vue', route: 'approvalCenter', path: '/approval-center', guide: '审批中心' },
  { id: 'announcement', view: 'AnnouncementView.vue', route: 'announcements', path: '/announcements', guide: '公告管理' },
  { id: 'contacts', view: 'ContactsView.vue', route: 'contacts', path: '/contacts', guide: '组织通讯录' },
  { id: 'calendar', view: 'CalendarView.vue', route: 'calendar', path: '/calendar', guide: '日程日历' },
  { id: 'log-search', view: 'LogSearchView.vue', route: 'logSearch', path: '/log-search', guide: '日志检索' },
  { id: 'trace-explorer', view: 'TraceView.vue', route: 'traces', path: '/traces', guide: '链路追踪' },
  { id: 'health-dashboard', view: 'HealthDashboardView.vue', route: 'healthDashboard', path: '/health-dashboard', guide: '服务健康聚合' },
  { id: 'report-designer', view: 'ReportDesignerView.vue', route: 'reportDesigner', path: '/report-designer', guide: '报表设计器' },
  { id: 'datasource', view: 'DataSourceView.vue', route: 'datasources', path: '/datasources', guide: '数据库连接管理' },
  { id: 'data-archive', view: 'DataArchiveView.vue', route: 'dataArchive', path: '/data-archive', guide: '数据归档管理' },
  { id: 'key-rotation', view: 'KeyRotationView.vue', route: 'keyRotation', path: '/key-rotation', guide: '密钥轮换看板' },
  { id: 'mfa-policy', view: 'MfaPolicyView.vue', route: 'mfaPolicy', path: '/mfa-policy', guide: '双因素策略' },
  { id: 'audit-timeline', view: 'AuditTimelineView.vue', route: 'auditTimeline', path: '/audit-timeline', guide: '审计时间线回放' },
  { id: 'access-request', view: 'AccessRequestView.vue', route: 'accessRequest', path: '/access-request', guide: '权限申请审批' },
  { id: 'theme-editor', view: 'ThemeEditorView.vue', route: 'themeEditor', path: '/theme-editor', guide: '主题编辑器' },
  { id: 'home-cards', view: 'HomeCardsView.vue', route: 'homeCards', path: '/home-cards', guide: '首页卡片编排' },
];

const registrySrc = readOr(path.join(ROOT, 'shared', 'capabilities.json'));
const routerSrc = readOr(path.join(WEB, 'src', 'router.ts'));
const configSrc = readOr(path.join(WEB, 'src', 'config.ts'));
const apiSrc = readOr(path.join(WEB, 'src', 'services', 'api.ts'));
const serverSrc = readOr(path.join(SERVER, 'server.js'));
const modulesRouteSrc = readOr(path.join(SERVER, 'routes', 'modules-data.js'));

let registry = null;
try { registry = JSON.parse(registrySrc); } catch (e) { findings.push({ level: 'critical', message: `能力注册表解析失败：${e.message}` }); }
const capIds = new Set(registry?.capabilities?.map((c) => c.id) || []);

// 纯本地能力（无后端交互）的合理例外：主题编辑器本身就是前端 CSS 变量 + localStorage
const LOCAL_ONLY_ALLOWED = new Set(['theme-editor']);

/**
 * 判断 view 是否真的和后端交互（防"只有前端壳子"）：
 * 覆盖 4 种真实调用写法 —— xxxApi.method() / api.get|post() / 直接导入函数 getXxx() / fetch()
 * 以及复用 GenericModuleView（其 onMounted 必调 moduleDataApi）。
 */
function hasRealDataCall(src) {
  if (/GenericModuleView/.test(src)) return true;
  if (/\b\w+Api\.\w+\s*\(/.test(src)) return true;                       // opsApi.chat(...) / moduleDataApi.list(...)
  if (/\bapi\.(get|post|put|delete)\s*\(/.test(src)) return true;        // api.get('/employees')
  if (/\bfetch\s*\(\s*['"`]/.test(src)) return true;                     // fetch('/api/...')
  if (/\bget[A-Z]\w*\s*\([^)]*\)\s*\.then|await\s+get[A-Z]\w*\s*\(/.test(src)) return true; // await getTotpStatus()
  return false;
}

const results = [];
for (const m of MODULES) {
  const viewPath = path.join(WEB, 'src', 'views', m.view);
  const viewSrc = fs.existsSync(viewPath) ? fs.readFileSync(viewPath, 'utf8') : '';
  const dataCall = hasRealDataCall(viewSrc);
  const checks = {
    registry: capIds.has(m.id),
    view: !!viewSrc,
    router: new RegExp(`name:\\s*['"]${m.route}['"]`).test(routerSrc),
    menu: configSrc.includes(`'${m.path}'`) || configSrc.includes(`"${m.path}"`),
    guide: configSrc.includes(`name: '${m.guide}'`) || configSrc.includes(`name: "${m.guide}"`),
    data: dataCall || LOCAL_ONLY_ALLOWED.has(m.id),
  };
  const ok = Object.values(checks).every(Boolean);
  results.push({ ...m, ...checks, ok, pureLocal: !dataCall });
  if (ok) findings.push({ level: 'pass', message: `${m.id}: 接线完整（注册表/view/路由/菜单/导览/数据调用${!dataCall ? '/本地例外' : ''}）` });
  else findings.push({
    level: args.strict ? 'critical' : 'warn',
    message: `${m.id}: 接线断裂 ${JSON.stringify(checks)}`,
  });
}

// 后端基座接线
const backend = {
  routeFile: !!modulesRouteSrc,
  registered: /createModulesRouter/.test(serverSrc) && /createModulesRouter\(\)/.test(serverSrc),
  apiClient: /moduleDataApi/.test(apiSrc),
  modulesWhitelist: (modulesRouteSrc.match(/'[\w-]+',?\s*\/\//g) || []).length >= 7,
};
const backendOk = Object.values(backend).every(Boolean);
if (backendOk) findings.push({ level: 'pass', message: '通用 module-data 后端基座接线完整（路由/注册/API 客户端/白名单）' });
else findings.push({ level: args.strict ? 'critical' : 'warn', message: `通用 module-data 后端基座接线断裂 ${JSON.stringify(backend)}` });

const wired = results.filter((r) => r.ok).length;
const pureLocal = results.filter((r) => r.pureLocal).map((r) => r.id);
const summary = `第二批功能 ${results.length} 项：接线完整 ${wired} / 断裂 ${results.length - wired}；后端基座 ${backendOk ? '完整' : '断裂'}；纯本地能力 ${pureLocal.length ? pureLocal.join(',') : '无'}`;
finish('第二批功能接线核验', summary, findings, args, { results, backend, pureLocal });
