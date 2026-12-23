<template>
  <div class="at-page">
    <PageHeaderBar title="审计时间线回放">
      <template #actions>
        <div class="at-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
          <el-button size="small" @click="loadStats">审计统计</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="at-body">
      <div class="at-tip">按时间轴回放高危操作快照与增强审计日志，可按操作人/动作筛选。快照敏感字段已脱敏，支持查看原始请求上下文。</div>
      <div class="at-filter">
        <el-input v-model="q.username" size="small" placeholder="操作人" clearable style="width:150px" />
        <el-input v-model="q.action" size="small" placeholder="动作" clearable style="width:150px" />
        <el-button size="small" type="primary" @click="loadSnapshots">查询快照</el-button>
        <el-button size="small" @click="loadLogs">查询审计日志</el-button>
      </div>

      <el-tabs v-model="tab" type="border-card">
        <el-tab-pane label="高危操作快照" name="snapshot">
          <el-timeline v-if="snapshots.length">
            <el-timeline-item v-for="s in snapshots" :key="s.id" :timestamp="s.created_at || s.createdAt" placement="top"
              :color="s.action === 'delete' ? '#dc2626' : '#185fa5'">
              <el-card shadow="never" size="small">
                <div class="at-item">
                  <el-tag size="small" type="primary">{{ s.username || 'system' }}</el-tag>
                  <el-tag size="small" type="warning">{{ s.action }}</el-tag>
                  <span class="at-res">{{ s.resource || s.path }}</span>
                  <el-button size="small" link type="primary" @click="openReplay(s)">回放</el-button>
                </div>
                <div class="at-detail">{{ s.detail || s.method + ' ' + s.path }}</div>
              </el-card>
            </el-timeline-item>
          </el-timeline>
          <el-empty v-else description="暂无快照" :image-size="55" />
        </el-tab-pane>

        <el-tab-pane label="增强审计日志" name="logs">
          <el-table :data="logs" size="small" border stripe max-height="440">
            <el-table-column prop="created_at" label="时间" width="170" />
            <el-table-column prop="username" label="操作人" width="120" />
            <el-table-column prop="action" label="动作" width="120" />
            <el-table-column prop="module" label="模块" width="120" />
            <el-table-column prop="ip" label="IP" width="130" />
            <el-table-column prop="detail" label="详情" min-width="240" show-overflow-tooltip />
          </el-table>
          <el-empty v-if="!logs.length" description="暂无审计日志" :image-size="55" />
        </el-tab-pane>
      </el-tabs>

      <el-dialog v-model="replayDialog" title="操作快照回放" width="620px">
        <pre class="at-json">{{ replay }}</pre>
        <template #footer><el-button size="small" type="primary" @click="replayDialog = false">关闭</el-button></template>
      </el-dialog>
      <el-dialog v-model="statsDialog" title="审计统计" width="520px">
        <pre class="at-json">{{ stats }}</pre>
        <template #footer><el-button size="small" type="primary" @click="statsDialog = false">关闭</el-button></template>
      </el-dialog>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { capabilitiesApi, api } from '../services/api';

const tab = ref('snapshot');
const loading = ref(false);
const snapshots = ref<any[]>([]);
const logs = ref<any[]>([]);
const replay = ref('');
const stats = ref<any>(null);
const replayDialog = ref(false);
const statsDialog = ref(false);
const q = reactive<any>({ username: '', action: '' });

async function loadSnapshots() {
  loading.value = true;
  try {
    const r: any = await capabilitiesApi.listSnapshots({ username: q.username, action: q.action });
    snapshots.value = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : []);
  } catch { ElMessage.error('加载快照失败'); }
  finally { loading.value = false; }
}
async function loadLogs() {
  loading.value = true;
  tab.value = 'logs';
  try {
    const res: any = await api.get('/audit/logs/enhanced', { params: { limit: 100 } });
    const r = res.data;
    logs.value = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : []);
  } catch { ElMessage.error('加载审计日志失败'); }
  finally { loading.value = false; }
}
async function load() { await loadSnapshots(); }
async function openReplay(s: any) {
  try {
    const r: any = await capabilitiesApi.getSnapshot(s.id);
    replay.value = JSON.stringify(r, null, 2);
    replayDialog.value = true;
  } catch { ElMessage.error('回放失败'); }
}
async function loadStats() {
  try {
    const res: any = await api.get('/audit/stats');
    stats.value = res.data;
    statsDialog.value = true;
  } catch { ElMessage.error('加载统计失败'); }
}
onMounted(load);
</script>
<style scoped>
.at-page { min-height: 100%; }
.at-actions { display: flex; gap: 8px; }
.at-body { padding: 20px 24px; }
.at-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.at-filter { display: flex; gap: 10px; align-items: center; margin-bottom: 16px; flex-wrap: wrap; }
.at-item { display: flex; align-items: center; gap: 8px; }
.at-res { font-family: monospace; color: #185fa5; }
.at-detail { color: #909399; font-size: 12px; margin-top: 6px; }
.at-json { background: #f7f9fc; border: 1px solid #e4e9f0; border-radius: 8px; padding: 14px; font-size: 12px; max-height: 440px; overflow: auto; white-space: pre-wrap; word-break: break-all; }
</style>
