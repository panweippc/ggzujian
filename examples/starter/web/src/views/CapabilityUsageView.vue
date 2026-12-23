<template>
  <div class="page">
    <PageHeaderBar title="能力使用看板" />

    <div class="cap-body">
      <el-alert type="info" :closable="false" show-icon class="cap-intro"
        title="看清底座能力：哪些在用、哪些没用、哪些可以关" />
      <div class="cap-toolbar">
        <el-button size="small" type="primary" @click="load">刷新数据</el-button>
        <el-tag size="small" type="info">能力 {{ rows.length }} 项</el-tag>
        <el-tag size="small" type="success">启用 {{ enabledCount }}</el-tag>
        <el-tag size="small" type="warning">可关闭未用 {{ idleCount }}</el-tag>
        <span v-if="windowNote" class="cap-note">{{ windowNote }}</span>
      </div>

      <el-table :data="rows" size="small" border v-loading="loading" row-key="id">
        <el-table-column prop="name" label="能力" min-width="150">
          <template #default="{ row }">
            <span class="cap-name">{{ row.name }}</span>
            <span class="cap-id">{{ row.id }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="category" label="分类" width="90" />
        <el-table-column label="开关" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.core ? 'danger' : (row.enabled ? 'success' : 'info')" size="small">
              {{ row.core ? '核心' : (row.enabled ? '启用' : '关闭') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="运行时命中" width="110" align="right">
          <template #default="{ row }">
            <span :class="{ 'hit-zero': !row.hits?.count }">{{ row.hits?.count || 0 }}</span>
            <span class="hit-unit">次</span>
          </template>
        </el-table-column>
        <el-table-column label="平均耗时" width="100" align="right">
          <template #default="{ row }">{{ row.hits?.avgMs || 0 }} ms</template>
        </el-table-column>
        <el-table-column label="使用判定" min-width="170">
          <template #default="{ row }">
            <el-tag v-if="row.core" size="small" type="danger">底座核心 · 不可关</el-tag>
            <el-tag v-else-if="row.hits?.count > 0" size="small" type="success">在用</el-tag>
            <el-tag v-else-if="row.enabled" size="small" type="warning">启用但近期无调用</el-tag>
            <el-tag v-else size="small" type="info">已关闭</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90" align="center">
          <template #default="{ row }">
            <el-button v-if="!row.core" size="small" link type="primary" @click="toggle(row)">
              {{ row.enabled ? '关闭' : '启用' }}
            </el-button>
            <span v-else class="cap-lock">—</span>
          </template>
        </el-table-column>
      </el-table>

      <el-alert type="warning" :closable="false" show-icon class="cap-foot"
        title="运行时命中量来自网关内存滚动窗口（重启清零，仅近期信号）。完整静态接线证据请运行 npm run cap:report。" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { opsApi } from '../services/api';
import { useCapabilities } from '../composables/useCapabilities';

const loading = ref(false);
const rows = ref<any[]>([]);
const windowNote = ref('');
const { toggle: toggleCap } = useCapabilities();

const enabledCount = computed(() => rows.value.filter((r) => r.enabled).length);
const idleCount = computed(() => rows.value.filter((r) => r.optional && r.enabled && !(r.hits?.count > 0)).length);

async function load() {
  loading.value = true;
  try {
    const res: any = await opsApi.capabilityUsage();
    const data = res?.data || res || {};
    rows.value = Array.isArray(data.capabilities) ? data.capabilities : [];
    windowNote.value = data.windowNote || '';
  } catch (e: any) {
    ElMessage.error(e?.response?.data?.message || e?.message || '加载失败');
  } finally {
    loading.value = false;
  }
}

async function toggle(row: any) {
  const next = !row.enabled;
  const r = await toggleCap(row.id, next);
  if (r.ok) { ElMessage.success(`${row.name}已${next ? '启用' : '关闭'}`); await load(); }
  else ElMessage.error(r.message || '切换失败');
}

onMounted(load);
</script>

<style scoped>
.page { display: flex; flex-direction: column; gap: 0; }
.cap-body { padding: 16px; }
.cap-intro { margin-bottom: 12px; }
.cap-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; flex-wrap: wrap; }
.cap-note { font-size: 12px; color: var(--text-secondary); flex: 1; min-width: 200px; }
.cap-name { font-weight: 600; color: var(--text-color); }
.cap-id { display: block; font-size: 11px; color: var(--text-secondary); }
.hit-zero { color: var(--text-secondary); }
.hit-unit { font-size: 11px; color: var(--text-secondary); margin-left: 2px; }
.cap-lock { color: var(--text-secondary); }
.cap-foot { margin-top: 14px; }
</style>
