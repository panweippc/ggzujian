<template>
  <aside class="sidebar" :class="{ collapsed }">
    <div class="side-brand">
      <span class="side-logo">{{ BRAND.logo }}</span>
      <span class="side-title">{{ BRAND.shortName }}</span>
    </div>
    <nav class="nav">
      <div v-for="g in visibleGroups" :key="g.key" class="side-group" :class="{ open: openSet.has(g.key) }">
        <!-- 一级分组头：箭头 + 蓝色方图标 + 粗体标题 + 底部分隔线 -->
        <div class="group-head" @click="toggle(g.key)" :title="g.name">
          <svg class="arrow" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6z" />
          </svg>
          <span class="group-icon" v-html="svgOf(g.icon)"></span>
          <span class="group-title">{{ g.name }}</span>
        </div>
        <!-- 二级功能项：缩进 + 蓝色小图标 + 激活指示条 -->
        <div class="group-items">
          <router-link v-for="m in g.items" :key="m.id" :to="m.path || '/'" class="side-item sub"
            active-class="router-link-active" :title="m.name">
            <span class="sub-icon" v-html="svgOf(m.icon)"></span>
            <span class="sub-label">{{ m.name }}</span>
          </router-link>
        </div>
      </div>
    </nav>
    <!-- 底部常驻设置入口：不受顶栏显隐影响，沉浸式/经典、首页/内页均可打开 -->
    <button type="button" class="side-settings" title="布局与主题设置" @click="emit('open-settings')">
      <span class="set-icon" v-html="svgOf('setting')"></span>
      <span class="set-label">设置</span>
    </button>
  </aside>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { BRAND, SIDE_MENUS, MENU_GROUPS } from '../config';
import { useUserStore } from '../stores/user';
import { useCapabilities } from '../composables/useCapabilities';

const userStore = useUserStore();
const { load: loadCapabilities, isPathEnabled } = useCapabilities();
// RBAC（角色权限）+ 能力开关（可选启停）双重过滤；admin 全放行但能力关闭仍隐藏
const menus = computed(() => SIDE_MENUS.filter(
  (m) => userStore.canVisit(m.path || '/') && isPathEnabled(m.path || '/')
));

// 线性 SVG 图标表（仿企业管理蓝色图标风格），避免 emoji 在窄栏里错位
const ICONS: Record<string, string> = {
  folder: '<path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/>',
  setting: '<path d="M19.14 12.94l2.03-1.58a.5.5 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96a7.03 7.03 0 0 0-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87a.5.5 0 0 0 .12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.5.5 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .43-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.5.5 0 0 0-.12-.61l-2.03-1.58c.05-.3.07-.62.07-.94s-.02-.64-.07-.94zM12 15.6a3.6 3.6 0 1 1 0-7.2 3.6 3.6 0 0 1 0 7.2z"/>',
  monitor: '<path d="M19 3H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 13H5V5h14v11zM8 21h8v-2H8z"/>',
  shield: '<path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/>',
  database: '<path d="M12 3C7.03 3 3 4.34 3 6s4.03 3 9 3 9-1.34 9-3-4.03-3-9-3zm-9 5v6c0 1.66 4.03 3 9 3s9-1.34 9-3V8c0 1.66-4.03 3-9 3s-9-1.34-9-3zm0 8v3c0 1.66 4.03 3 9 3s9-1.34 9-3v-3c0 1.66-4.03 3-9 3s-9-1.34-9-3z"/>',
  grid: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/>',
  home: '<path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/>',
  clipboard: '<path d="M19 3h-4.18A3 3 0 0 0 12 1.2 3 3 0 0 0 9.18 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-7 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm7 17H5V5h2v2h10V5h2v15z"/>',
  users: '<path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5C15 14.17 10.33 13 8 13zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/>',
  'bar-chart': '<path d="M3 3v18h18M7 10v8M12 6v12M17 13v5"/>',
  key: '<path d="M12.65 10A5.99 5.99 0 0 0 7 6a6 6 0 1 0 5.65 8H17v4h3v-4h2v-4h-9.35zM7 10a2 2 0 1 1 0-4 2 2 0 0 1 0 4z"/>',
  file: '<path d="M20 2H4a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-6-6zm-6 2v5h5l-5-5zM6 12h12v2H6zm0 4h9v2H6z"/>',
  alert: '<path d="M12 3l9 16H3zM12 9v4M12 16v.5"/>',
  email: '<path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4l-8 5-8-5V6l8 5 8-5z"/>',
  search: '<path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"/>',
  palette: '<circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0 0 0 20 3 3 0 0 0 0-6 2 2 0 0 1 0-4h4a4 4 0 0 0 4-4 6 6 0 0 0-6-6z"/>',
  book: '<path d="M18 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 4h5v8l-2.5-1.5L6 12V4z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  sliders: '<path d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7z"/>',
  quality: '<path d="M12 2l2.4 7.4H22l-6.2 4.5 2.4 7.4L12 16.8l-6.2 4.5 2.4-7.4L2 9.4h7.6z"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
};
const svgOf = (k?: string) => `<svg viewBox="0 0 24 24" fill="currentColor">${(k && ICONS[k]) || ICONS.file}</svg>`;

// 按 MENU_GROUPS 归组；未归组的新菜单自动进「其他」兜底，避免二开漏配导致菜单消失
const visibleGroups = computed(() => {
  const allowed = menus.value;
  const grouped = new Set<number>();
  const groups = MENU_GROUPS.map((g) => {
    const items = allowed.filter((m) => g.ids.includes(m.id));
    items.forEach((m) => grouped.add(m.id));
    return { key: g.key, name: g.name, icon: g.icon, defaultOpen: g.defaultOpen, items };
  }).filter((g) => g.items.length);
  const rest = allowed.filter((m) => !grouped.has(m.id));
  if (rest.length) groups.push({ key: 'other', name: '其他', icon: 'folder', defaultOpen: false, items: rest });
  return groups;
});

const openSet = ref<Set<string>>(new Set());
const props = defineProps<{ collapsed?: boolean }>();
const emit = defineEmits<{ 'open-settings': [] }>();

function toggle(key: string) {
  const s = new Set(openSet.value);
  s.has(key) ? s.delete(key) : s.add(key);
  openSet.value = s;
}

onMounted(async () => {
  await Promise.all([userStore.loadPermissions(), loadCapabilities()]);
  // 能力开关加载完成后按 defaultOpen 重算展开分组（visibleGroups 是 computed，会随 capsLoaded 变化）
  const open = new Set<string>();
  for (const g of visibleGroups.value) if (g.defaultOpen) open.add(g.key);
  openSet.value = open;
});
</script>

<style scoped>
/* 侧边栏：仿企业管理分组卡片式，白底 + 蓝色图标 */
.sidebar {
  width: var(--sidebar-width, 240px);
  background: #fff;
  border-right: 1px solid rgba(30, 90, 168, 0.28);
  padding: 0;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overflow-x: hidden;
  /* 细滚动条：透明轨道，仅 hover 显拇指，避免挤压内容区 */
  scrollbar-width: thin;
  scrollbar-color: rgba(30, 90, 168, 0.22) transparent;
}
.sidebar::-webkit-scrollbar { width: 4px; }
.sidebar::-webkit-scrollbar-track { background: transparent; }
.sidebar::-webkit-scrollbar-thumb { background: rgba(30, 90, 168, 0.22); border-radius: 4px; }
.sidebar:hover::-webkit-scrollbar-thumb { background: rgba(30, 90, 168, 0.4); }
.side-brand {
  height: 56px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 18px;
  border-bottom: 1px solid rgba(30, 90, 168, 0.14);
  flex-shrink: 0;
}
.side-logo { font-size: 20px; color: #1E5AA8; }
.side-title {
  font-weight: 700; font-size: 16px; letter-spacing: 1px;
  background: linear-gradient(135deg, #1E5AA8, #5B8FC9);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent;
  background-clip: text;
}

.nav { padding: 6px 0; flex: 1; }
.side-group { border-bottom: 1px solid rgba(30, 90, 168, 0.12); }

/* 一级分组头 */
.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  cursor: pointer;
  user-select: none;
  color: #3d4654;
  transition: background 0.2s;
}
.group-head:hover { background: rgba(30, 90, 168, 0.07); }
.group-head .arrow {
  width: 14px; height: 14px; color: #9aa3b2; flex-shrink: 0;
  transition: transform 0.25s ease;
}
.side-group.open .group-head .arrow { transform: rotate(90deg); }
.group-icon {
  width: 22px; height: 22px; border-radius: 6px;
  background: #1E5AA8; color: #fff;
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.group-icon :deep(svg) { width: 14px; height: 14px; }
.group-title { font-size: 14px; font-weight: 700; letter-spacing: 0.5px; }

/* 二级功能项 */
.group-items { display: none; padding: 2px 0 8px; }
.side-group.open .group-items { display: block; }
.side-item.sub {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 12px 8px 38px;
  color: #5c6675;
  text-decoration: none;
  font-size: 13px;
  position: relative;
  transition: background 0.2s, color 0.2s;
}
.side-item.sub:hover,
.side-item.sub.router-link-active {
  background: rgba(30, 90, 168, 0.18);
  color: #1E5AA8;
  font-weight: 600;
}
.side-item.sub.router-link-active::before,
.side-item.sub:hover::before {
  content: '';
  position: absolute;
  left: 0; top: 18%; height: 64%; width: 3px;
  background: #1E5AA8;
  border-radius: 0 2px 2px 0;
}
.sub-icon {
  width: 22px; height: 22px; border-radius: 5px;
  background: #1E5AA8; color: #fff;
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.sub-icon :deep(svg) { width: 13px; height: 13px; }
.sub-label { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* 底部设置入口：贴在菜单栏底部，与顶部 brand 分隔开 */
.side-settings {
  margin-top: auto;
  width: 100%;
  border: none;
  border-top: 1px solid rgba(30, 90, 168, 0.14);
  background: #fbfbfe;
  font-family: inherit;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 12px 14px;
  color: #5c6675;
  font-size: 13px;
  cursor: pointer;
  flex-shrink: 0;
}
.side-settings:hover { background: rgba(30, 90, 168, 0.10); color: #1E5AA8; }
.set-icon {
  width: 22px; height: 22px; border-radius: 5px;
  background: #1E5AA8; color: #fff;
  display: flex; align-items: center; justify-content: center; flex-shrink: 0;
}
.set-icon :deep(svg) { width: 13px; height: 13px; }
.set-label { flex: 1; text-align: left; }

/* 折叠态：只显示分组图标 */
.sidebar.collapsed { --sidebar-width: 64px; }
.sidebar.collapsed .side-title,
.sidebar.collapsed .group-head .arrow,
.sidebar.collapsed .group-title,
.sidebar.collapsed .group-items,
.sidebar.collapsed .set-label { display: none; }
.sidebar.collapsed .group-head,
.sidebar.collapsed .side-settings { justify-content: center; padding-left: 0; padding-right: 0; }
.sidebar.collapsed .side-brand { justify-content: center; padding-left: 0; padding-right: 0; }
</style>
