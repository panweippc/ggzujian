<template>
  <el-drawer v-model="visible" title="布局与主题设置" size="320px" :with-header="true">
    <div class="settings-body">
      <div class="setting-section">
        <h4>主题风格</h4>
        <div class="theme-grid">
          <button
            v-for="t in themes"
            :key="t.key"
            class="theme-card"
            :class="{ active: current === t.key }"
            @click="setTheme(t.key)"
          >
            <span class="theme-ico">{{ t.icon }}</span>
            <span class="theme-name">{{ t.name }}</span>
            <span v-if="current === t.key" class="theme-check">✓</span>
          </button>
        </div>
      </div>

      <el-divider />

      <div class="setting-section">
        <h4>布局模式</h4>
        <el-radio-group v-model="layoutMode" class="mode-group" @change="(v:any)=>updateLayout({layoutMode:v})">
          <el-radio-button value="immersive">沉浸式</el-radio-button>
          <el-radio-button value="classic">经典</el-radio-button>
        </el-radio-group>
        <p class="mode-hint">沉浸式：侧栏常驻；完整顶栏只在首页显示，进入菜单后由页面自带工具栏充当顶部。经典：所有页面都显示完整顶栏与标签栏。</p>
      </div>

      <el-divider />

      <div class="setting-section">
        <h4>布局选项</h4>
        <div class="setting-row">
          <span>显示多标签页导航</span>
          <el-switch v-model="showTabs" @change="(v:boolean)=>updateLayout({showTabs:v})" />
        </div>
        <div class="setting-row">
          <span>紧凑模式</span>
          <el-switch v-model="compact" @change="(v:boolean)=>updateLayout({compact:v})" />
        </div>
        <div class="setting-row">
          <span>收起侧边栏</span>
          <el-switch v-model="sidebarCollapsed" @change="(v:boolean)=>updateLayout({sidebarCollapsed:v})" />
        </div>
      </div>

      <el-divider />

      <div class="setting-section">
        <h4>能力开关 <span class="cap-count">{{ enabledCount }}/{{ caps.length }}</span></h4>
        <p class="cap-hint">关闭可选能力可精简菜单；底座核心能力不可关闭。改动实时生效并同步给全站。</p>
        <div v-if="!isAdmin" class="cap-readonly">仅管理员可调整能力开关</div>
        <div v-else class="cap-list">
          <div v-for="c in caps" :key="c.id" class="cap-row">
            <span class="cap-info">
              <span class="cap-name">{{ c.name }}</span>
              <span class="cap-cat">{{ c.category }}</span>
            </span>
            <el-switch
              :model-value="c.enabled"
              :disabled="c.core"
              size="small"
              @change="(v:any)=>onToggleCap(c, v)"
            />
          </div>
        </div>
        <el-button v-if="isAdmin" link size="small" class="cap-more" @click="openCapBoard">打开能力使用看板 →</el-button>
      </div>

      <div class="settings-tip">
        <p>布局设置保存在本地；能力开关保存在服务端，全站生效。</p>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { useTheme } from '../composables/useTheme';
import { useCapabilities, type Capability } from '../composables/useCapabilities';
import { useUserStore } from '../stores/user';

const visible = defineModel<boolean>('visible', { default: false });
const { current, themes, setTheme, layout, updateLayout } = useTheme();
const router = useRouter();
const userStore = useUserStore();
const { capabilities: caps, load: loadCaps, toggle: toggleCap } = useCapabilities();
const isAdmin = computed(() => userStore.isAdmin);
const enabledCount = computed(() => caps.value.filter((c) => c.enabled).length);

watch(visible, (v) => { if (v) loadCaps(); });

async function onToggleCap(c: Capability, val: boolean) {
  const r = await toggleCap(c.id, val);
  if (r.ok) ElMessage.success(`${c.name}已${val ? '启用' : '关闭'}`);
  else { ElMessage.error(r.message || '切换失败'); c.enabled = !val; }
}

function openCapBoard() {
  visible.value = false;
  router.push('/capability-usage');
}

const showTabs = ref(layout.value.showTabs);
const compact = ref(layout.value.compact);
const sidebarCollapsed = ref(layout.value.sidebarCollapsed);
const layoutMode = ref(layout.value.layoutMode);
watch(() => layout.value, (l) => {
  showTabs.value = l.showTabs; compact.value = l.compact;
  sidebarCollapsed.value = l.sidebarCollapsed; layoutMode.value = l.layoutMode;
}, { deep: true });
</script>

<style scoped>
.settings-body { padding: 4px 6px; }
.setting-section h4 { margin: 0 0 14px; font-size: 14px; color: var(--text-color); }
.theme-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.theme-card {
  position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px;
  padding: 16px 8px; border: 2px solid var(--border-color); border-radius: 10px;
  background: var(--card-bg); cursor: pointer; transition: all .2s; font-family: inherit;
}
.theme-card:hover { border-color: var(--primary-color); }
.theme-card.active { border-color: var(--primary-color); background: rgba(24, 95, 165,.06); }
.theme-ico { font-size: 26px; }
.theme-name { font-size: 12px; color: var(--text-color); }
.theme-check { position: absolute; top: 4px; right: 8px; color: var(--primary-color); font-weight: 700; }
.setting-row { display: flex; align-items: center; justify-content: space-between; padding: 10px 0; font-size: 14px; color: var(--text-color); }
.mode-group { display: flex; width: 100%; }
.mode-group :deep(.el-radio-button) { flex: 1; }
.mode-group :deep(.el-radio-button__inner) { width: 100%; }
.mode-hint { margin: 10px 0 0; font-size: 12px; line-height: 1.6; color: var(--text-secondary); }
.settings-tip { margin-top: 24px; padding: 12px; background: var(--hover-bg); border-radius: 8px; font-size: 12px; color: var(--text-secondary); }
.settings-tip p { margin: 0; }
.cap-count { float: right; font-size: 12px; font-weight: 400; color: var(--text-secondary); }
.cap-hint { margin: -6px 0 10px; font-size: 12px; line-height: 1.6; color: var(--text-secondary); }
.cap-readonly { padding: 10px; font-size: 12px; color: var(--text-secondary); background: var(--hover-bg); border-radius: 6px; }
.cap-list { max-height: 320px; overflow-y: auto; }
.cap-row { display: flex; align-items: center; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--border-color); }
.cap-row:last-child { border-bottom: none; }
.cap-info { display: flex; flex-direction: column; gap: 2px; }
.cap-name { font-size: 13px; color: var(--text-color); }
.cap-cat { font-size: 11px; color: var(--text-secondary); }
.cap-more { margin-top: 10px; }
</style>
