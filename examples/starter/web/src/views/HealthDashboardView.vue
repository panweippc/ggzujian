<template>
  <div class="hd-page">
    <PageHeaderBar title="服务健康聚合">
      <template #actions>
        <div class="hd-actions"><el-button size="small" :loading="loading" @click="load">刷新</el-button></div>
      </template>
    </PageHeaderBar>
    <div class="hd-body">
      <div class="hd-tip">聚合平台状态、数据库健康、系统监控、熔断器与缓存统计，一屏掌握服务运行态。</div>

      <div class="hd-grid">
        <el-card shadow="hover" class="hd-card">
          <template #header><span>🏥 平台状态</span><el-tag :type="statusOk ? 'success' : 'danger'" size="small">{{ statusOk ? '正常' : '异常' }}</el-tag></template>
          <div class="hd-kv"><span>服务</span><b>{{ platform?.name || 'starter' }}</b></div>
          <div class="hd-kv"><span>版本</span><b>{{ platform?.version || '—' }}</b></div>
          <div class="hd-kv"><span>运行时间</span><b>{{ platform?.uptime || '—' }}</b></div>
          <div class="hd-kv"><span>环境</span><b>{{ platform?.env || 'dev' }}</b></div>
        </el-card>

        <el-card shadow="hover" class="hd-card">
          <template #header><span>🗄 数据库 / 健康</span><el-tag :type="dbOk ? 'success' : 'danger'" size="small">{{ dbOk ? 'UP' : 'DOWN' }}</el-tag></template>
          <div class="hd-kv"><span>健康接口</span><b>{{ healthRaw?.status || '—' }}</b></div>
          <div class="hd-kv"><span>数据库</span><b>{{ healthRaw?.db || '—' }}</b></div>
          <div class="hd-kv"><span>检查时间</span><b>{{ healthRaw?.timestamp || '—' }}</b></div>
        </el-card>

        <el-card shadow="hover" class="hd-card">
          <template #header><span>⚡ 熔断器</span><el-tag size="small">{{ Object.keys(circuit || {}).length }} 个</el-tag></template>
          <div v-for="(v, k) in circuit" :key="k" class="hd-kv"><span>{{ k }}</span>
            <el-tag :type="String(v).includes('open') ? 'danger' : 'success'" size="small">{{ v?.state || v }}</el-tag>
          </div>
          <el-empty v-if="!Object.keys(circuit || {}).length" description="无熔断记录" :image-size="40" />
        </el-card>

        <el-card shadow="hover" class="hd-card">
          <template #header><span>💾 缓存统计</span></template>
          <div class="hd-kv"><span>命中数</span><b>{{ cacheStats?.hits ?? '—' }}</b></div>
          <div class="hd-kv"><span>未命中</span><b>{{ cacheStats?.misses ?? '—' }}</b></div>
          <div class="hd-kv"><span>命中率</span><b>{{ cacheStats?.hitRate ?? '—' }}</b></div>
          <div class="hd-kv"><span>键数量</span><b>{{ cacheStats?.keys ?? '—' }}</b></div>
        </el-card>
      </div>

      <el-card shadow="never" class="hd-monitor">
        <template #header><span>📊 系统监控原始视图</span></template>
        <pre class="hd-json">{{ monitor ? JSON.stringify(monitor, null, 2) : '暂无监控数据' }}</pre>
      </el-card>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { opsApi, getMonitor, getHealth } from '../services/api';

const platform = ref<any>(null);
const healthRaw = ref<any>(null);
const monitor = ref<any>(null);
const circuit = ref<any>(null);
const cacheStats = ref<any>(null);
const loading = ref(false);
const statusOk = computed(() => !!(platform.value && !platform.value.error));
const dbOk = computed(() => String(healthRaw.value?.db || '').toLowerCase() === 'up');

async function load() {
  loading.value = true;
  const tasks = [
    opsApi.status().then((r: any) => platform.value = r?.data || r).catch(() => {}),
    getHealth().then((r: any) => healthRaw.value = r?.data || r).catch(() => {}),
    getMonitor().then((r: any) => monitor.value = r?.data || r).catch(() => {}),
    opsApi.circuit().then((r: any) => circuit.value = r?.data || r).catch(() => {}),
    opsApi.cacheStats().then((r: any) => cacheStats.value = r?.data || r).catch(() => {}),
  ];
  await Promise.all(tasks);
  loading.value = false;
}
onMounted(load);
</script>
<style scoped>
.hd-page { min-height: 100%; }
.hd-actions { display: flex; gap: 8px; }
.hd-body { padding: 20px 24px; }
.hd-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.hd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 16px; margin-bottom: 16px; }
.hd-card :deep(.el-card__header) { display: flex; justify-content: space-between; align-items: center; font-weight: 600; color: #475569; }
.hd-kv { display: flex; justify-content: space-between; align-items: center; padding: 7px 0; border-bottom: 1px dashed #eef1f6; font-size: 13px; }
.hd-kv:last-child { border-bottom: none; }
.hd-kv span { color: #909399; }
.hd-kv b { color: #334155; }
.hd-json { margin: 0; font-size: 12px; background: #f7f9fc; max-height: 300px; overflow: auto; white-space: pre-wrap; word-break: break-all; }
</style>
