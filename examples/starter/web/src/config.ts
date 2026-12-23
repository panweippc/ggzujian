/**
 * ★★★ 新项目只改这一个文件 ★★★
 *
 * 这是"科技风管理后台骨架"的唯一配置入口。
 * 品牌、登录页导览、侧边栏菜单、表格字段、日志筛选项全部集中在此。
 * UI 组件（登录页/布局/系统管理/操作日志）从此处读配置，不用改组件源码。
 */

// ============ 品牌 ============
export const BRAND = {
  title: '我的管理系统',          // 登录页大标题 / 顶栏名称
  shortName: '管理系统',          // 侧边栏简称
  subtitle: '科技赋能 · 智慧管理', // 登录页副标题
  logo: '⚡',                     // Logo 文字（图片请改组件 slot）
  primaryColor: '#1E5AA8',        // 主题主色
  adminContactName: '系统管理员', // 忘记密码弹窗里的联系人
};

// ============ 登录页左侧「平台能力」导览 ============
// 图标为内联 SVG 字符串；换成自己的业务模块即可
const ICON = (path: string, color: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

export const LOGIN_MODULES = [
  { name: '用户管理', bg: 'rgba(74,168,255,.14)', icon: ICON('<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M17 11a3 3 0 1 0 0-6"/>', '#1E5AA8') },
  { name: '角色权限', bg: 'rgba(139,92,246,.14)', icon: ICON('<circle cx="12" cy="8" r="3.2"/><path d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6"/>', '#7c3aed') },
  { name: '操作审计', bg: 'rgba(251,146,60,.15)', icon: ICON('<path d="M4 4h16v16H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>', '#ea580c') },
  { name: '数据统计', bg: 'rgba(52,211,153,.15)', icon: ICON('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', '#0f9d76') },
  { name: '系统配置', bg: 'rgba(251,191,36,.16)', icon: ICON('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.88 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.9a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.88.34H9.1a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.88v.09a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z"/>', '#c28706') },
  { name: '安全告警', bg: 'rgba(239,68,68,.14)', icon: ICON('<path d="M12 3l9 16H3z"/><path d="M12 9v4M12 16v.5"/>', '#dc2626') },
  { name: '工作流', bg: 'rgba(37,99,235,.14)', icon: ICON('<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M5 8v4a2 2 0 0 0 2 2h3M19 8v4a2 2 0 0 1-2 2h-3"/>', '#2563eb') },
  { name: '平台能力', bg: 'rgba(139,92,246,.14)', icon: ICON('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', '#7c3aed') },
  { name: 'AI 运维', bg: 'rgba(8,145,178,.15)', icon: ICON('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 14h.01M15 14h.01M9 17h6"/>', '#0891b2') },
  { name: '低代码搭建', bg: 'rgba(219,39,119,.14)', icon: ICON('<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4z"/><path d="M16 13v8M12 17h8"/>', '#db2777') },
  { name: '安全自检', bg: 'rgba(100,116,139,.15)', icon: ICON('<path d="M12 3l8 3v6c0 4.4-3.2 7.9-8 9-4.8-1.1-8-4.6-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>', '#475569') },
  { name: '审计链看板', bg: 'rgba(20,184,166,.15)', icon: ICON('<path d="M4 7h16M4 12h16M4 17h10"/><circle cx="18" cy="17" r="2"/><path d="M18 15v-2"/>', '#0d9488') },
  { name: '导出任务中心', bg: 'rgba(249,115,22,.15)', icon: ICON('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 19h16"/>', '#ea580c') },
  { name: '数据大屏配置', bg: 'rgba(56,189,248,.15)', icon: ICON('<path d="M3 20V10M9 20V4M15 20v-7M21 20H2"/>', '#38bdf8') },
  { name: '通知规则', bg: 'rgba(239,68,68,.14)', icon: ICON('<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>', '#dc2626') },
  { name: '能力使用看板', bg: 'rgba(16,185,129,.15)', icon: ICON('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 9h6v6H9zM3 9h2M3 15h2M19 9h2M19 15h2M9 3v2M15 3v2M9 19v2M15 19v2"/>', '#10b981') },
  // —— 第二批 16 项功能导览 ——
  { name: '审批中心', bg: 'rgba(34,197,94,.14)', icon: ICON('<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>', '#16a34a') },
  { name: '公告管理', bg: 'rgba(234,179,8,.15)', icon: ICON('<path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>', '#ca8a04') },
  { name: '组织通讯录', bg: 'rgba(59,130,246,.14)', icon: ICON('<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>', '#2563eb') },
  { name: '日程日历', bg: 'rgba(20,184,166,.14)', icon: ICON('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>', '#0d9488') },
  { name: '日志检索', bg: 'rgba(100,116,139,.15)', icon: ICON('<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>', '#475569') },
  { name: '链路追踪', bg: 'rgba(139,92,246,.14)', icon: ICON('<circle cx="5" cy="12" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 12h4l3-6h3M7 12l4 6h6"/>', '#7c3aed') },
  { name: '服务健康聚合', bg: 'rgba(16,185,129,.15)', icon: ICON('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>', '#059669') },
  { name: '报表设计器', bg: 'rgba(56,189,248,.15)', icon: ICON('<path d="M3 3v18h18"/><rect x="7" y="10" width="3" height="8"/><rect x="12" y="6" width="3" height="12"/><rect x="17" y="13" width="3" height="5"/>', '#0284c7') },
  { name: '数据库连接管理', bg: 'rgba(30,90,168,.15)', icon: ICON('<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5M3 12c0 1.66 4 3 9 3s9-1.34 9-3"/>', '#1E5AA8') },
  { name: '数据归档管理', bg: 'rgba(217,119,6,.14)', icon: ICON('<path d="M21 8v13H3V3h11l7 5z"/><path d="M3 8h7l2 3h9"/>', '#b45309') },
  { name: '密钥轮换看板', bg: 'rgba(239,68,68,.14)', icon: ICON('<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>', '#dc2626') },
  { name: '双因素策略', bg: 'rgba(79,70,229,.14)', icon: ICON('<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', '#4f46e5') },
  { name: '审计时间线回放', bg: 'rgba(15,118,110,.15)', icon: ICON('<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', '#0f766e') },
  { name: '权限申请审批', bg: 'rgba(190,24,93,.14)', icon: ICON('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>', '#be185d') },
  { name: '主题编辑器', bg: 'rgba(219,39,119,.14)', icon: ICON('<circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0 0 0 20 3 3 0 0 0 0-6 2 2 0 0 1 0-4h4a4 4 0 0 0 4-4 6 6 0 0 0-6-6z"/>', '#db2777') },
  { name: '首页卡片编排', bg: 'rgba(245,158,11,.15)', icon: ICON('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', '#d97706') },
];

// ============ 登录页每日寄语（按年内天数取模轮播）============
export const DAILY_QUOTES = [
  '把简单的事做到极致，就是不简单。',
  '今天的努力，是明天的实力。',
  '认真工作的人，运气都不会太差。',
  '每一步都算数，每一天都值得。',
  '与其担心未来，不如现在努力。',
  '成功来自坚持，坚持造就非凡。',
  '把小事做好，把大事做细。',
  '心中有目标，脚下有力量。',
  '细节决定成败，态度决定高度。',
  '保持热爱，奔赴山海。',
  '星光不问赶路人，时光不负有心人。',
  '行胜于言，实干为本。',
];

// ============ 侧边栏菜单 ============
// path 对应 router.ts 中的路由；icon 用 emoji（可在组件 ICONS 表扩展）
export const SIDE_MENUS = [
  { id: 1, name: '工作台', path: '/', icon: 'home' },
  { id: 2, name: '消息中心', path: '/messages', icon: 'email' },
  { id: 3, name: '操作日志', path: '/logs', icon: 'clipboard' },
  { id: 4, name: '系统管理', path: '/system', icon: 'setting' },
  { id: 5, name: '安全设置', path: '/security', icon: 'key' },
  { id: 6, name: '公共组件', path: '/components', icon: 'quality' },
  { id: 7, name: '系统监控', path: '/monitor', icon: 'monitor' },
  { id: 8, name: '配置中心', path: '/config', icon: 'sliders' },
  { id: 9, name: '定时任务', path: '/tasks', icon: 'clock' },
  { id: 10, name: '接口文档', path: '/api-docs', icon: 'book' },
  { id: 11, name: '文件服务', path: '/files', icon: 'folder' },
  { id: 12, name: '消息通道', path: '/message-channels', icon: 'bell' },
  { id: 13, name: '基础数据', path: '/base-data', icon: 'database' },
  { id: 14, name: '组件文档', path: '/component-docs', icon: 'book' },
  { id: 15, name: '工作流', path: '/workflow', icon: 'quality' },
  { id: 16, name: '平台能力', path: '/platform', icon: 'setting' },
  { id: 17, name: 'AI 运维', path: '/ai-ops', icon: 'monitor' },
  { id: 18, name: '低代码搭建', path: '/low-code', icon: 'palette' },
  { id: 19, name: '安全自检', path: '/security-check', icon: 'key' },
  { id: 20, name: '审计链看板', path: '/audit-chain', icon: 'clipboard' },
  { id: 21, name: '导出任务中心', path: '/export-center', icon: 'folder' },
  { id: 22, name: '数据大屏配置', path: '/screen-manage', icon: 'bar-chart' },
  { id: 23, name: '通知规则', path: '/notification-rules', icon: 'bell' },
  { id: 24, name: '能力使用看板', path: '/capability-usage', icon: 'monitor' },
  // —— 第二批 16 项功能（业务/运维/数据/安全/体验）——
  { id: 25, name: '审批中心', path: '/approval-center', icon: 'quality' },
  { id: 26, name: '公告管理', path: '/announcements', icon: 'bell' },
  { id: 27, name: '组织通讯录', path: '/contacts', icon: 'email' },
  { id: 28, name: '日程日历', path: '/calendar', icon: 'clock' },
  { id: 29, name: '日志检索', path: '/log-search', icon: 'clipboard' },
  { id: 30, name: '链路追踪', path: '/traces', icon: 'monitor' },
  { id: 31, name: '服务健康聚合', path: '/health-dashboard', icon: 'monitor' },
  { id: 32, name: '报表设计器', path: '/report-designer', icon: 'bar-chart' },
  { id: 33, name: '数据库连接管理', path: '/datasources', icon: 'database' },
  { id: 34, name: '数据归档管理', path: '/data-archive', icon: 'folder' },
  { id: 35, name: '密钥轮换看板', path: '/key-rotation', icon: 'key' },
  { id: 36, name: '双因素策略', path: '/mfa-policy', icon: 'key' },
  { id: 37, name: '审计时间线回放', path: '/audit-timeline', icon: 'clipboard' },
  { id: 38, name: '权限申请审批', path: '/access-request', icon: 'setting' },
  { id: 39, name: '主题编辑器', path: '/theme-editor', icon: 'palette' },
  { id: 40, name: '首页卡片编排', path: '/home-cards', icon: 'quality' },
];

// ============ 侧边栏一级分组（仿企业管理分组卡片式）============
// SIDE_MENUS 保持扁平（一致性自检只扫顶层对象）；此处按 id 归组，
// 二开新增菜单时把 id 加进对应分组即可，未归组的菜单会自动进「其他」分组兜底。
export const MENU_GROUPS = [
  { key: 'office', name: '日常办公', icon: 'folder', defaultOpen: true, ids: [1, 2, 25, 26, 27, 28] },
  { key: 'system', name: '系统管理', icon: 'setting', defaultOpen: true, ids: [4, 5, 8, 13, 11, 12, 23, 9] },
  { key: 'ops', name: '运维监控', icon: 'monitor', defaultOpen: false, ids: [7, 29, 30, 31, 21] },
  { key: 'security', name: '安全合规', icon: 'shield', defaultOpen: false, ids: [19, 20, 37, 35, 36, 38, 3] },
  { key: 'data', name: '数据与报表', icon: 'database', defaultOpen: false, ids: [32, 33, 34, 22] },
  { key: 'platform', name: '平台与开发', icon: 'grid', defaultOpen: false, ids: [15, 16, 17, 18, 24, 6, 10, 14, 39, 40] },
];

// ============ 系统管理 - Tab 配置 ============
// 结构照搬 qygl（角色/用户/菜单/权限/备份）。
// implemented=true 的 tab 会渲染真实表格；false 的 tab 显示"待接后端"骨架。
// 新项目接入时：改这里 + 在组件里加对应分支即可。
export const SYSTEM_TABS = [
  { name: 'roles', label: '角色管理', icon: '👥', implemented: true },
  { name: 'users', label: '用户管理', icon: '👤', implemented: true },
  { name: 'menus', label: '菜单管理', icon: '📋', implemented: true },
  { name: 'permissions', label: '权限管理', icon: '🔐', implemented: true },
  { name: 'backup', label: '数据备份', icon: '💾', implemented: true },
];

// 系统管理页头部文案（照搬 qygl 的标题+副标题结构）
export const SYSTEM_PAGE = {
  title: '系统管理',
  subtitle: '角色管理、用户管理与权限配置中心',
};

// ============ 系统管理 - 用户表格列 ============
// 字段对应后端 GET /api/users 返回的列（id / username / role）
export const USER_COLUMNS = [
  { prop: 'id', label: '编号', width: '90' },
  { prop: 'username', label: '用户名' },
  {
    prop: 'role', label: '角色',
    formatter: (v: string) => ({ admin: '管理员', user: '普通用户' } as Record<string, string>)[v] || v,
  },
];

// ============ 操作日志 - 映射表（照搬 qygl）============
// 后端存英文枚举，这里映射成中文显示。新项目按自己后端枚举补充即可。
export const ACTION_LABELS: Record<string, string> = {
  create: '创建', update: '更新', delete: '删除', soft_delete: '删除', login: '登录',
  login_fail: '登录失败', login_new_ip: '新IP登录', logout: '退出',
  approve: '审批通过', reject: '驳回', submit: '提交', withdraw: '撤回',
  upload: '上传', download: '下载', export: '导出', import: '导入',
  change_password: '修改密码', create_user: '创建用户', assign: '分配权限',
};
export const MODULE_LABELS: Record<string, string> = {
  auth: '登录认证', user: '用户管理', system: '系统管理',
  operation_log: '操作日志', file: '文件管理', notification: '消息通知',
};
export const FIELD_LABELS: Record<string, string> = {
  id: '编号', username: '用户名', role: '角色', status: '状态', name: '姓名',
};
// el-tag 类型映射（科技蓝主题下用 success/primary/danger/warning/info）
export const ACTION_TAGS: Record<string, string> = {
  create: 'success', create_user: 'success', update: 'primary',
  delete: 'danger', soft_delete: 'danger', login_fail: 'danger',
  login: 'info', logout: 'info', export: 'warning', import: 'warning',
  change_password: 'warning', assign: 'primary',
};

// ============ 操作日志 - 筛选项 ============
// 对应后端 GET /api/logs 的 module / action 字段（支持 startDate/endDate）
export const LOG_FILTERS = {
  modules: [
    { label: '登录认证', value: 'auth' },
    { label: '用户管理', value: 'user' },
    { label: '系统管理', value: 'system' },
    { label: '操作日志', value: 'operation_log' },
  ],
  actions: [
    { label: '登录', value: 'login' },
    { label: '创建', value: 'create' },
    { label: '更新', value: 'update' },
    { label: '删除', value: 'delete' },
    { label: '创建用户', value: 'create_user' },
  ],
  // 是否显示日期区间筛选（后端 /api/logs 目前忽略日期，默认关闭；接好日期后可打开）
  showDateRange: false,
};

// 日志表格列（结构照搬 qygl：时间/操作人/操作/模块/操作对象/详情/IP）
export const LOG_COLUMNS = [
  { prop: 'createdAt', label: '时间', width: '175' },
  { prop: 'username', label: '操作人', width: '120' },
  { prop: 'action', label: '操作', width: '120' },
  { prop: 'module', label: '模块', width: '120' },
  { prop: 'targetName', label: '操作对象', minWidth: '140' },
  { prop: 'detail', label: '详情', minWidth: '200' },
  { prop: 'ipAddress', label: 'IP', width: '130' },
];

// ============ 天气（登录页左侧，公开 API，失败不影响登录）============
export const WEATHER = {
  enabled: true,
  latitude: 40.8424,   // 默认呼和浩特，改成你的城市
  longitude: 111.7490,
};

// ============ 消息通知中心 - 类型映射 ============
// 后端 notifications.type 存英文枚举，这里映射成图标/颜色/文案。
// 新项目加通知类型：后端插入时换 type 值 + 这里加一条即可。
export const NOTIFICATION_TYPES: Record<string, { label: string; icon: string; color: string }> = {
  system:   { label: '系统',   icon: '⚙', color: '#185fa5' },
  backup:   { label: '备份',   icon: '💾', color: '#0f9d76' },
  user:     { label: '用户',   icon: '👤', color: '#7c3aed' },
  security: { label: '安全',   icon: '🔐', color: '#dc2626' },
  approve:  { label: '审批',   icon: '✅', color: '#ea580c' },
  announcement: { label: '公告', icon: '📢', color: '#0891b2' },
  result:   { label: '结果',   icon: '📤', color: '#16a34a' },
};
export const NOTIFICATION_DEFAULT = { label: '通知', icon: '🔔', color: '#909399' };
