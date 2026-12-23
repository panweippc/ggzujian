import { createRouter, createWebHistory } from 'vue-router';
import { useUserStore } from './stores/user';
import LoginView from './views/LoginView.vue';
import MainLayout from './layout/MainLayout.vue';
import HomeView from './views/HomeView.vue';
import SystemManagementView from './views/SystemManagementView.vue';
import OperationLogView from './views/OperationLogView.vue';
import ProfileView from './views/ProfileView.vue';
import ChangePasswordView from './views/ChangePasswordView.vue';
import SecuritySettingsView from './views/SecuritySettingsView.vue';
import SecurityAlertView from './views/SecurityAlertView.vue';
import MessageCenterView from './views/MessageCenterView.vue';
import NotificationRulesView from './views/NotificationRulesView.vue';
import ComponentsView from './views/ComponentsView.vue';
import MonitorView from './views/MonitorView.vue';
import ConfigView from './views/ConfigView.vue';
import TaskView from './views/TaskView.vue';
import ApiDocsView from './views/ApiDocsView.vue';
import FileServiceView from './views/FileServiceView.vue';
import MessageChannelView from './views/MessageChannelView.vue';
import BaseDataView from './views/BaseDataView.vue';
import ComponentDocsView from './views/ComponentDocsView.vue';
import WorkflowView from './views/WorkflowView.vue';
import PlatformView from './views/PlatformView.vue';
import AIOpsView from './views/AIOpsView.vue';
import LowCodeView from './views/LowCodeView.vue';
import SecurityCheckView from './views/SecurityCheckView.vue';
import AuditChainView from './views/AuditChainView.vue';
import ExportCenterView from './views/ExportCenterView.vue';
import ScreenView from './views/ScreenView.vue';
import ScreenManageView from './views/ScreenManageView.vue';
import CapabilityUsageView from './views/CapabilityUsageView.vue';
import ApprovalCenterView from './views/ApprovalCenterView.vue';
import AnnouncementView from './views/AnnouncementView.vue';
import ContactsView from './views/ContactsView.vue';
import CalendarView from './views/CalendarView.vue';
import LogSearchView from './views/LogSearchView.vue';
import TraceView from './views/TraceView.vue';
import HealthDashboardView from './views/HealthDashboardView.vue';
import ReportDesignerView from './views/ReportDesignerView.vue';
import DataSourceView from './views/DataSourceView.vue';
import DataArchiveView from './views/DataArchiveView.vue';
import KeyRotationView from './views/KeyRotationView.vue';
import MfaPolicyView from './views/MfaPolicyView.vue';
import AuditTimelineView from './views/AuditTimelineView.vue';
import AccessRequestView from './views/AccessRequestView.vue';
import ThemeEditorView from './views/ThemeEditorView.vue';
import HomeCardsView from './views/HomeCardsView.vue';

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: LoginView },
    // 数据大屏：独立全屏页，不进 MainLayout；仍需登录但跳过菜单权限校验
    { path: '/screen/:code', name: 'screen', component: ScreenView, meta: { requiresAuth: true, title: '数据大屏' } },
    {
      path: '/',
      component: MainLayout,
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'home', component: HomeView, meta: { title: '工作台' } },
        { path: 'system', name: 'system', component: SystemManagementView, meta: { title: '系统管理' } },
        { path: 'system/users', redirect: '/system' },
        { path: 'logs', name: 'logs', component: OperationLogView, meta: { title: '操作日志' } },
        { path: 'profile', name: 'profile', component: ProfileView, meta: { title: '个人中心' } },
        { path: 'change-password', name: 'changePassword', component: ChangePasswordView, meta: { title: '修改密码' } },
        { path: 'security', name: 'security', component: SecuritySettingsView, meta: { title: '安全设置' } },
        { path: 'security-alerts', name: 'securityAlerts', component: SecurityAlertView, meta: { title: '安全事件监控' } },
        { path: 'messages', name: 'messages', component: MessageCenterView, meta: { title: '消息中心' } },
        { path: 'notification-rules', name: 'notificationRules', component: NotificationRulesView, meta: { title: '通知规则' } },
        { path: 'components', name: 'components', component: ComponentsView, meta: { title: '公共组件' } },
        { path: 'monitor', name: 'monitor', component: MonitorView, meta: { title: '系统监控' } },
        { path: 'config', name: 'config', component: ConfigView, meta: { title: '配置中心' } },
        { path: 'tasks', name: 'tasks', component: TaskView, meta: { title: '定时任务' } },
        { path: 'api-docs', name: 'apiDocs', component: ApiDocsView, meta: { title: '接口文档' } },
        { path: 'files', name: 'files', component: FileServiceView, meta: { title: '文件服务' } },
        { path: 'message-channels', name: 'messageChannels', component: MessageChannelView, meta: { title: '消息通道' } },
        { path: 'base-data', name: 'baseData', component: BaseDataView, meta: { title: '基础数据' } },
        { path: 'component-docs', name: 'componentDocs', component: ComponentDocsView, meta: { title: '组件与接口文档' } },
        { path: 'workflow', name: 'workflow', component: WorkflowView, meta: { title: '工作流' } },
        { path: 'platform', name: 'platform', component: PlatformView, meta: { title: '平台能力' } },
        { path: 'ai-ops', name: 'aiOps', component: AIOpsView, meta: { title: 'AI 运维' } },
        { path: 'low-code', name: 'lowCode', component: LowCodeView, meta: { title: '低代码搭建' } },
        { path: 'security-check', name: 'securityCheck', component: SecurityCheckView, meta: { title: '安全自检' } },
        { path: 'audit-chain', name: 'auditChain', component: AuditChainView, meta: { title: '审计链看板' } },
        { path: 'export-center', name: 'exportCenter', component: ExportCenterView, meta: { title: '导出任务中心' } },
        { path: 'screen-manage', name: 'screenManage', component: ScreenManageView, meta: { title: '数据大屏配置' } },
        { path: 'capability-usage', name: 'capabilityUsage', component: CapabilityUsageView, meta: { title: '能力使用看板' } },
        { path: 'approval-center', name: 'approvalCenter', component: ApprovalCenterView, meta: { title: '审批中心' } },
        { path: 'announcements', name: 'announcements', component: AnnouncementView, meta: { title: '公告管理' } },
        { path: 'contacts', name: 'contacts', component: ContactsView, meta: { title: '组织通讯录' } },
        { path: 'calendar', name: 'calendar', component: CalendarView, meta: { title: '日程日历' } },
        { path: 'log-search', name: 'logSearch', component: LogSearchView, meta: { title: '日志检索' } },
        { path: 'traces', name: 'traces', component: TraceView, meta: { title: '链路追踪' } },
        { path: 'health-dashboard', name: 'healthDashboard', component: HealthDashboardView, meta: { title: '服务健康聚合' } },
        { path: 'report-designer', name: 'reportDesigner', component: ReportDesignerView, meta: { title: '报表设计器' } },
        { path: 'datasources', name: 'datasources', component: DataSourceView, meta: { title: '数据库连接管理' } },
        { path: 'data-archive', name: 'dataArchive', component: DataArchiveView, meta: { title: '数据归档管理' } },
        { path: 'key-rotation', name: 'keyRotation', component: KeyRotationView, meta: { title: '密钥轮换看板' } },
        { path: 'mfa-policy', name: 'mfaPolicy', component: MfaPolicyView, meta: { title: '双因素策略' } },
        { path: 'audit-timeline', name: 'auditTimeline', component: AuditTimelineView, meta: { title: '审计时间线回放' } },
        { path: 'access-request', name: 'accessRequest', component: AccessRequestView, meta: { title: '权限申请审批' } },
        { path: 'theme-editor', name: 'themeEditor', component: ThemeEditorView, meta: { title: '主题编辑器' } },
        { path: 'home-cards', name: 'homeCards', component: HomeCardsView, meta: { title: '首页卡片编排' } },
      ]
    }
  ]
});

// 无需菜单权限的路由（个人相关 + 大屏投屏），避免把用户自己锁在外面
const PUBLIC_AUTH_PATHS = ['/', '/profile', '/change-password'];
const isPublicAuthPath = (path: string) =>
  PUBLIC_AUTH_PATHS.includes(path) || path.startsWith('/screen/');

router.beforeEach(async (to, from, next) => {
  const token = localStorage.getItem('token');
  if (to.meta.requiresAuth && !token) return next('/login');
  // 密码策略：首次改密/密码过期未完成时只能访问改密页
  const pwdChangeRequired = localStorage.getItem('passwordChangeRequired') === '1';
  if (token && pwdChangeRequired && to.path !== '/change-password') return next('/change-password');
  if (to.path === '/login' && token) return next(pwdChangeRequired ? '/change-password' : '/');
  if (!token) return next();

  // RBAC：按角色菜单权限过滤（admin 全放行，见 userStore.canVisit）
  if (!isPublicAuthPath(to.path)) {
    const userStore = useUserStore();
    await userStore.loadPermissions();
    if (!userStore.canVisit(to.path)) return next('/');
    // 能力开关不在这里阻塞：侧栏已按 enabled 过滤（点不到已关闭能力），
    // 守卫里再 await 一次接口会让每次菜单点击都等网络，表现为"点了没反应"。
    // 直接输 URL 进入已关闭能力由后端接口鉴权兜底，无需前端拦截。
  }
  next();
});

export default router;
