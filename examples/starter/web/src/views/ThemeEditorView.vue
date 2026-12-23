<template>
  <div class="te-page">
    <PageHeaderBar title="主题自定义编辑器">
      <template #actions>
        <div class="te-actions">
          <el-button size="small" @click="reset">恢复默认</el-button>
          <el-button size="small" type="primary" @click="applyCustom">应用自定义主题</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="te-body">
      <div class="te-tip">在线调整主色调与圆角，实时预览。自定义主题写入 CSS 变量并持久化到 localStorage，刷新后仍生效。</div>
      <div class="te-grid">
        <el-card shadow="hover" class="te-card">
          <template #header><span>🎨 内置主题</span></template>
          <div class="te-themes">
            <div v-for="t in themes" :key="t.key" class="te-theme" :class="{ active: current === t.key }" @click="setTheme(t.key)">
              <span class="te-theme-ico">{{ t.icon }}</span>
              <span>{{ t.name }}</span>
              <el-tag v-if="current === t.key" size="small" type="success">使用中</el-tag>
            </div>
          </div>
        </el-card>

        <el-card shadow="hover" class="te-card">
          <template #header><span>🖌 自定义主色</span></template>
          <el-form label-width="90px" size="small">
            <el-form-item label="主色调"><el-color-picker v-model="primary" @change="preview" /></el-form-item>
            <el-form-item label="圆角"><el-slider v-model="radius" :min="0" :max="20" @change="preview" /></el-form-item>
            <el-form-item label="紧凑模式"><el-switch v-model="compact" @change="preview" /></el-form-item>
          </el-form>
          <div class="te-preview">
            <el-button type="primary" size="small">主按钮预览</el-button>
            <el-tag type="primary" size="small">标签预览</el-tag>
            <div class="te-preview-card" :style="{ borderRadius: radius + 'px' }">卡片圆角 {{ radius }}px</div>
          </div>
        </el-card>
      </div>

      <el-card shadow="never" class="te-card">
        <template #header><span>📋 主题变量</span></template>
        <pre class="te-vars">{{ cssPreview }}</pre>
      </el-card>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { useTheme } from '../composables/useTheme';

const { current, themes, setTheme, updateLayout, layout } = useTheme();
const primary = ref('#185fa5');
const radius = ref(10);
const compact = ref(false);

const cssPreview = computed(() => `:root {\n  --el-color-primary: ${primary.value};\n  --app-radius: ${radius.value}px;\n  --app-compact: ${compact.value ? 1 : 0};\n}`);

function preview() {
  document.documentElement.style.setProperty('--el-color-primary', primary.value);
  document.documentElement.style.setProperty('--app-radius', radius.value + 'px');
}
function applyCustom() {
  preview();
  updateLayout({ compact: compact.value });
  try {
    localStorage.setItem('app-custom-theme', JSON.stringify({ primary: primary.value, radius: radius.value, compact: compact.value }));
    ElMessage.success('自定义主题已应用');
  } catch { ElMessage.error('保存失败'); }
}
function reset() {
  document.documentElement.style.removeProperty('--el-color-primary');
  document.documentElement.style.removeProperty('--app-radius');
  primary.value = '#185fa5'; radius.value = 10; compact.value = false;
  localStorage.removeItem('app-custom-theme');
  updateLayout({ compact: false });
  setTheme('purple');
  ElMessage.success('已恢复默认主题');
}
onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem('app-custom-theme') || 'null');
    if (saved) {
      primary.value = saved.primary || '#185fa5';
      radius.value = saved.radius ?? 10;
      compact.value = !!saved.compact;
      preview();
    }
  } catch { /* ignore */ }
});
</script>
<style scoped>
.te-page { min-height: 100%; }
.te-actions { display: flex; gap: 8px; }
.te-body { padding: 20px 24px; }
.te-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.te-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; margin-bottom: 16px; }
.te-card :deep(.el-card__header) { font-weight: 600; color: #475569; }
.te-themes { display: flex; flex-direction: column; gap: 10px; }
.te-theme { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border: 1px solid #e4e9f0; border-radius: 10px; cursor: pointer; transition: all .2s; font-size: 14px; }
.te-theme:hover { border-color: var(--el-color-primary, #185fa5); background: #f7f9ff; }
.te-theme.active { border-color: var(--el-color-primary, #185fa5); background: #f0f4ff; }
.te-theme-ico { font-size: 20px; }
.te-theme .el-tag { margin-left: auto; }
.te-preview { margin-top: 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.te-preview-card { padding: 10px 16px; background: #f0f4ff; color: #185fa5; border: 1px solid rgba(24, 95, 165,.2); font-size: 13px; }
.te-vars { margin: 0; font-size: 12px; background: #0f172a; color: #a5f3fc; border-radius: 8px; padding: 14px; }
</style>
