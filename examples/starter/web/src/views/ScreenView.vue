<script setup lang="ts">
/**
 * 数据大屏展示页（独立路由，不进 MainLayout）
 * - 1920×1080 基准画布等比缩放铺满视口
 * - 首屏一次拉全，后续走 SSE 'screen' 事件秒级刷新；SSE 断线降级为轮询
 * - 通过 /sse/screen-subscribe 告知后端本屏有人看，才开始跑 SQL
 * - 主题由 screen_configs.theme 驱动（tech-dark / neon-purple / light-business）
 */
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { screenApi } from '../services/api';
import ScreenWidget from '../components/screen/ScreenWidget.vue';
import '../assets/screen-theme.css';

const route = useRoute();
const router = useRouter();
const code = computed(() => String(route.params.code || 'demo-overview'));

const cfg = ref<any>(null);
const payload = ref<any>(null);
const fatal = ref('');
const connected = ref(false);
const screens = ref<any[]>([]);
const now = ref(new Date());

const THEME_LABELS: Record<string, string> = {
  'tech-dark': '深空科技蓝',
  'neon-purple': '暗夜霓虹紫',
  'light-business': '浅色商务',
};
const theme = computed(() => THEME_LABELS[cfg.value?.theme] ? cfg.value.theme : 'tech-dark');

let es: EventSource | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let subscribeTimer: ReturnType<typeof setInterval> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let clockTimer: ReturnType<typeof setInterval> | null = null;
let stopped = false;
let loadSeq = 0;

const clockDate = computed(() => now.value.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long' }));
const clockTime = computed(() => now.value.toLocaleTimeString('zh-CN', { hour12: false }));

const stageStyle = computed(() => {
  const w = Number(cfg.value?.width) || 1920;
  const h = Number(cfg.value?.height) || 1080;
  return { width: `${w}px`, height: `${h}px` };
});

const scale = ref(1);
function fitStage() {
  const w = Number(cfg.value?.width) || 1920;
  const h = Number(cfg.value?.height) || 1080;
  scale.value = Math.min(window.innerWidth / w, window.innerHeight / h);
}

const widgets = computed<any[]>(() => {
  const list = cfg.value?.widgets || [];
  return [...list].filter((w: any) => w.status !== 0).sort((a: any, b: any) => (a.sort || 0) - (b.sort || 0));
});

function widgetStyle(w: any) {
  return {
    gridColumn: `${Number(w.x) + 1} / span ${Math.max(1, Number(w.w) || 6)}`,
    gridRow: `${Number(w.y) + 1} / span ${Math.max(1, Number(w.h) || 4)}`,
    animationDelay: `${Math.min((Number(w.sort) || 0) * 60, 600)}ms`,
  };
}

function dataOf(w: any) {
  return payload.value?.data?.[w.reportCode] || { rows: [], columns: [] };
}

async function loadScreens() {
  try {
    const res = await screenApi.list();
    if (res?.success) screens.value = (res.data || []).filter((s: any) => s.status !== 0);
  } catch { /* 切换下拉可缺失，不影响主流程 */ }
}

async function loadConfig() {
  const seq = ++loadSeq;
  try {
    const res = await screenApi.get(code.value);
    if (!res?.success) { fatal.value = res?.message || '大屏不存在'; return; }
    if (seq !== loadSeq) return;
    cfg.value = res.data;
    document.title = res.data?.title || res.data?.name || '数据大屏';
    payload.value = null;
    fitStage();
    await loadData();
  } catch (e: any) {
    fatal.value = e?.response?.data?.message || e?.message || '加载大屏配置失败';
  }
}

async function loadData() {
  try {
    const res = await screenApi.data(code.value);
    if (res?.success && res.data) payload.value = res.data;
  } catch { /* 静默，等下一次推送 */ }
}

async function subscribe() {
  try { await screenApi.subscribe(code.value); } catch { /* SSE 连接本身仍会尝试 */ }
}

function connectSSE() {
  const token = localStorage.getItem('token');
  if (!token || typeof EventSource === 'undefined') { startPolling(); return; }
  try {
    const esUrl = `/api/sse/notifications?token=${encodeURIComponent(token)}`;
    es = new EventSource(esUrl);
    es.addEventListener('connected', () => {
      connected.value = true;
      stopPolling();
      subscribe();
    });
    es.addEventListener('screen', (ev: any) => {
      try {
        const p = JSON.parse(ev.data);
        if (p?.code === code.value) payload.value = p;
      } catch { /* 忽略坏包 */ }
    });
    es.onerror = () => {
      connected.value = false;
      es?.close(); es = null;
      startPolling();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => { if (!stopped && !es) connectSSE(); }, 10_000);
    };
  } catch { startPolling(); }
}

function startPolling() {
  if (pollTimer) return;
  const ms = Math.max(1000, Number(cfg.value?.refreshMs) || 1000);
  pollTimer = setInterval(() => { loadData(); subscribe(); }, ms);
}
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

function startSubscribeHeartbeat() {
  if (subscribeTimer) return;
  const ms = Math.max(1000, Math.min((Number(cfg.value?.refreshMs) || 1000) / 2, 30_000));
  subscribeTimer = setInterval(subscribe, ms);
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.();
}

function switchScreen(e: Event) {
  const next = (e.target as HTMLSelectElement).value;
  if (next && next !== code.value) router.push(`/screen/${next}`);
}

onMounted(async () => {
  clockTimer = setInterval(() => { now.value = new Date(); }, 1000);
  await Promise.all([loadConfig(), loadScreens()]);
  subscribe();
  connectSSE();
  startSubscribeHeartbeat();
  window.addEventListener('resize', fitStage);
});

onBeforeUnmount(() => {
  stopped = true;
  es?.close(); es = null;
  stopPolling();
  if (subscribeTimer) { clearInterval(subscribeTimer); subscribeTimer = null; }
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
  window.removeEventListener('resize', fitStage);
});

watch(code, () => { stopped = true; es?.close(); es = null; loadConfig(); });
</script>

<template>
  <div class="screen-root" :data-theme="theme">
    <div v-if="fatal" class="screen-fatal">{{ fatal }}</div>
    <template v-else-if="cfg">
      <div class="screen-toolbar">
        <select :value="code" @change="switchScreen" title="切换大屏">
          <option v-for="s in screens" :key="s.code" :value="s.code">{{ s.name }}</option>
        </select>
        <button @click="toggleFullscreen">全屏</button>
        <button @click="$router.push('/')">返回后台</button>
      </div>
      <div class="screen-header">
        <div class="screen-header-inner">
          <span class="screen-header-wing"></span>
          <h1>{{ cfg.title || cfg.name }}</h1>
          <span class="screen-header-wing flip"></span>
          <span class="screen-subtitle">{{ THEME_LABELS[theme] }} · {{ code }} · 秒级实时</span>
        </div>
      </div>
      <div class="screen-clock">{{ clockDate }}<b>{{ clockTime }}</b></div>
      <div class="screen-stage-wrap">
        <div class="screen-stage" :style="stageStyle">
          <ScreenWidget
            v-for="w in widgets"
            :key="w.id || w.reportCode + w.type"
            :widget="w"
            :data="dataOf(w)"
            :theme="theme"
            :style="widgetStyle(w)"
          />
        </div>
      </div>
      <div class="screen-status">
        <span class="dot" :class="{ off: !connected }"></span>
        {{ connected ? '实时推送中' : '轮询模式' }} · {{ code }}
      </div>
    </template>
    <div v-else class="screen-loading">大屏加载中…</div>
  </div>
</template>

<style scoped>
.screen-stage { transform: scale(v-bind(scale)); }
</style>
