<template>
  <div class="tv-page">
    <PageHeaderBar title="链路追踪">
      <template #actions>
        <div class="tv-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
          <el-button size="small" @click="loadSampling">采样策略</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="tv-body">
      <div class="tv-tip">查看最近请求的全链路 Trace（span 耗时、上下游、错误），并可查看/调整采样率。Trace ID 通过 x-request-id 贯穿。</div>
      <div class="tv-stats">
        <div class="tv-stat"><span class="tv-val">{{ traces.length }}</span><span class="tv-label">已采集 Trace</span></div>
        <div class="tv-stat"><span class="tv-val">{{ errorCount }}</span><span class="tv-label">含错误</span></div>
        <div class="tv-stat"><span class="tv-val">{{ avgMs }}ms</span><span class="tv-label">平均耗时</span></div>
        <div class="tv-stat"><span class="tv-val">{{ sampling?.rate ?? '—' }}</span><span class="tv-label">采样率</span></div>
      </div>
      <el-table :data="traces" v-loading="loading" size="small" border stripe max-height="460" row-key="traceId">
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="tv-spans">
              <div v-for="(s, i) in (row.spans || [])" :key="i" class="tv-span">
                <span class="tv-span-name">{{ s.name || s.operation || `span-${i}` }}</span>
                <span class="tv-span-bar" :style="{ width: spanWidth(s, row) + '%' }"></span>
                <span class="tv-span-ms">{{ s.durationMs ?? s.duration ?? '—' }}ms</span>
              </div>
              <pre v-if="row.error" class="tv-err">{{ row.error }}</pre>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="traceId" label="TraceID" width="180" show-overflow-tooltip />
        <el-table-column prop="method" label="方法" width="80" />
        <el-table-column prop="path" label="路径" min-width="200" show-overflow-tooltip />
        <el-table-column prop="status" label="状态" width="80" />
        <el-table-column prop="durationMs" label="耗时(ms)" width="100" />
        <el-table-column prop="timestamp" label="时间" width="170" />
      </el-table>
      <el-empty v-if="!traces.length && !loading" description="暂无 Trace 数据" :image-size="55" />

      <el-dialog v-model="samplingDialog" title="采样策略" width="520px">
        <pre class="tv-json">{{ sampling ? JSON.stringify(sampling, null, 2) : '暂无采样配置' }}</pre>
        <template #footer><el-button size="small" type="primary" @click="samplingDialog = false">关闭</el-button></template>
      </el-dialog>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { opsApi } from '../services/api';

const traces = ref<any[]>([]);
const sampling = ref<any>(null);
const loading = ref(false);
const samplingDialog = ref(false);
const errorCount = computed(() => traces.value.filter((t) => t.error || Number(t.status) >= 500).length);
const avgMs = computed(() => {
  const vals = traces.value.map((t) => Number(t.durationMs || 0)).filter((n) => !isNaN(n));
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
});
function spanWidth(span: any, row: any) {
  const total = Number(row.durationMs || 0) || 1;
  return Math.max(4, Math.min(100, Math.round(Number(span.durationMs ?? span.duration ?? 0) / total * 100)));
}
async function load() {
  loading.value = true;
  try {
    const r: any = await opsApi.traces();
    traces.value = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : []);
  } catch { ElMessage.error('加载 Trace 失败'); }
  finally { loading.value = false; }
}
async function loadSampling() {
  try { sampling.value = await opsApi.sampling() as any; samplingDialog.value = true; }
  catch { ElMessage.error('读取采样策略失败'); }
}
onMounted(load);
</script>
<style scoped>
.tv-page { min-height: 100%; }
.tv-actions { display: flex; gap: 8px; }
.tv-body { padding: 20px 24px; }
.tv-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.tv-stats { display: flex; gap: 16px; margin-bottom: 18px; flex-wrap: wrap; }
.tv-stat { background: linear-gradient(135deg, #f5f7ff, #eef1ff); border: 1px solid rgba(24, 95, 165,.18); border-radius: 10px; padding: 14px 22px; min-width: 130px; display: flex; flex-direction: column; gap: 4px; }
.tv-val { font-size: 22px; font-weight: 700; color: #185fa5; }
.tv-label { font-size: 12px; color: #909399; }
.tv-spans { padding: 10px 20px; background: #fafbfe; }
.tv-span { display: flex; align-items: center; gap: 10px; margin: 5px 0; font-size: 12px; }
.tv-span-name { width: 160px; color: #475569; }
.tv-span-bar { height: 10px; background: linear-gradient(90deg, #185fa5, #144c86); border-radius: 4px; min-width: 3px; }
.tv-span-ms { color: #909399; }
.tv-err { background: #fef2f2; color: #dc2626; padding: 8px; border-radius: 6px; font-size: 12px; white-space: pre-wrap; }
.tv-json { background: #f7f9fc; border: 1px solid #e4e9f0; border-radius: 8px; padding: 14px; font-size: 12px; max-height: 400px; overflow: auto; }
</style>
