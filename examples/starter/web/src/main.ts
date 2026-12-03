import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import './assets/styles/variables.css';
import './assets/styles/themes.css';
import './assets/styles/responsive.css';
import { startIdleDetector } from '@panweippc/admin-ui/utils';
import App from './App.vue';
import router from './router';
import { useUserStore } from './stores/user';
import { tokenStore } from './services/api';
import { setLocale, locale } from './i18n';
import { registerPWA } from './pwa';
import { bootstrapMicroFrontend } from './micro';

// token/axios/401 统一由 services/api.ts 提供，这里只复用同一个 store 做空闲登出
// 空闲阈值可由 VITE_SESSION_IDLE_MINUTES 配置（等保三级要求可设定会话超时策略），默认 30 分钟。
const configuredIdleMinutes = Number(import.meta.env.VITE_SESSION_IDLE_MINUTES);
const idleMinutes = Number.isFinite(configuredIdleMinutes) && configuredIdleMinutes > 0 ? configuredIdleMinutes : 30;
startIdleDetector({
  timeout: idleMinutes * 60 * 1000,
  loginPath: '/login',
  onTimeout: () => tokenStore.clear()
});

const app = createApp(App);
const pinia = createPinia();
app.use(pinia).use(router).use(ElementPlus, { locale: zhCn });

// v-perm 按钮级权限指令：无权限则移除元素（admin 全放行）
app.directive('perm', {
  mounted(el, binding) {
    if (binding.value && !useUserStore(pinia).can(binding.value)) el.parentNode?.removeChild(el);
  }
});

// i18n：初始化语言（偏好已在 i18n 模块从 localStorage 读取）
setLocale(locale.value);
document.documentElement.lang = locale.value;

// 微前端基座：注册子应用后才会真正启用（零依赖预留，未接入 qiankun 时不影响主应用）
bootstrapMicroFrontend();

// PWA：仅生产环境注册 Service Worker（开发期跳过以免干扰 HMR）
registerPWA();

app.mount('#app');
