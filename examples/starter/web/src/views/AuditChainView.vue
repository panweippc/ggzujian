<template>
  <div class="audit-chain">
    <PageHeaderBar title="审计链完整性看板">
      <template #actions>
        <el-button size="small" :loading="chainLoading" @click="loadChain">重新校验</el-button>
      </template>
    </PageHeaderBar>

    <div class="ac-body">
      <el-tabs v-model="activeTab" type="border-card" @tab-change="onTabChange">
        <!-- 1 哈希链校验 -->
        <el-tab-pane label="哈希链校验" name="chain">
          <div v-loading="chainLoading">
            <el-descriptions :column="3" border size="small">
              <el-descriptions-item label="校验结果">
                <el-tag size="small" :type="chain.ok ? 'success' : 'danger'">{{ chain.ok ? '链完整' : '存在断点' }}</el-tag>
              </el-descriptions-item>
              <el-descriptions-item label="断点数量">{{ chain.ok ? 0 : 1 }}</el-descriptions-item>
              <el-descriptions-item label="最后校验时间">{{ checkedAt || '—' }}</el-descriptions-item>
              <el-descriptions-item label="已校验行数">{{ chain.checked ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="审计日志总数">{{ auditStats.total ?? 0 }}</el-descriptions-item>
              <el-descriptions-item label="首个断点 ID">{{ chain.ok ? '—' : (chain.brokenAt ?? '—') }}</el-descriptions-item>
            </el-descriptions>

            <el-alert v-if="!chain.ok" type="error" :closable="false" class="ac-alert"
              title="哈希链校验失败：检测到记录被篡改或链断裂，请核查异常明细" show-icon />
            <h4 class="ac-subtitle">异常明细</h4>
            <el-table v-if="!chain.ok" :data="chainIssues" size="small" border>
              <el-table-column prop="id" label="断点记录 ID" width="140" />
              <el-table-column prop="type" label="异常类型" width="140" />
              <el-table-column prop="detail" label="说明" min-width="320" />
            </el-table>
            <el-empty v-else description="校验通过，无异常明细" :image-size="60" />
          </div>
        </el-tab-pane>

        <!-- 2 操作快照回放 -->
        <el-tab-pane label="操作快照回放" name="snapshot">
          <div class="filter-bar">
            <el-input v-model="snapshotFilters.user" size="small" placeholder="操作人" clearable style="width:160px" />
            <el-input v-model="snapshotFilters.action" size="small" placeholder="动作" clearable style="width:160px" />
            <el-button size="small" type="primary" @click="loadSnapshots">查询</el-button>
            <el-button size="small" @click="snapshotFilters.user = ''; snapshotFilters.action = ''; snapshotPage = 1; loadSnapshots()">重置</el-button>
            <span class="muted">共 {{ snapshotTotal }} 条快照 · 敏感字段已脱敏</span>
          </div>
          <el-table :data="snapshotRows" v-loading="snapshotLoading" size="small" border>
            <el-table-column prop="id" label="ID" width="90" />
            <el-table-column prop="username" label="操作人" width="120" />
            <el-table-column prop="action" label="动作" width="140" />
            <el-table-column prop="resource" label="资源" width="130" />
            <el-table-column prop="method" label="方法" width="80" />
            <el-table-column prop="path" label="路径" min-width="200" show-overflow-tooltip />
            <el-table-column prop="created_at" label="时间" width="170" />
            <el-table-column label="操作" width="90" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="openReplay(row)">回放</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div class="pagination-bar" v-if="snapshotTotal > 0">
            <el-pagination layout="total, prev, pager, next" background small
              :total="snapshotTotal" :page-size="10" v-model:current-page="snapshotPage" @current-change="loadSnapshots" />
          </div>
        </el-tab-pane>

        <!-- 3 归档管理 -->
        <el-tab-pane label="归档管理" name="archive">
          <div v-loading="archiveLoading">
            <h4 class="ac-subtitle">留存策略（等保三级 ≥180 天）</h4>
            <div class="retention-bar">
              <div class="retention-item">
                <span class="retention-label">保留天数</span>
                <span class="retention-value">{{ retention.retentionDays ?? '—' }} 天</span>
              </div>
              <div class="retention-item">
                <span class="retention-label">定时执行</span>
                <el-tag :type="retention.scheduled ? 'success' : 'info'" size="small">
                  {{ retention.scheduled ? '已启用' : '未启用' }}
                </el-tag>
              </div>
              <div class="retention-item">
                <span class="retention-label">当前截止</span>
                <span class="retention-value">{{ retention.cutoff || '—' }}</span>
              </div>
              <div class="retention-item">
                <span class="retention-label">上次执行</span>
                <span class="retention-value">
                  {{ retention.lastRun?.finishedAt || '尚未执行' }}
                  <template v-if="retention.lastRun">
                    · 归档 {{ retention.lastRun.rows }} / 清除 {{ retention.lastRun.purged }} 条
                    <el-tag v-if="retention.lastRun.error" type="danger" size="small">失败</el-tag>
                  </template>
                </span>
              </div>
            </div>
            <div class="filter-bar">
              <el-button size="small" :loading="archiveLoading" @click="loadRetention">刷新策略</el-button>
              <el-button size="small" :loading="archiveLoading" @click="runRetention(true)">立即执行（仅统计）</el-button>
              <el-button size="small" type="primary" :loading="archiveLoading" @click="runRetention(false)">立即执行（归档）</el-button>
              <span class="muted">到期记录先写 gzip + sha256 manifest，成功后才从主表删除；归档文件长期保留。</span>
            </div>
            <div v-if="retentionResult" class="result-box"><pre>{{ pretty(retentionResult) }}</pre></div>

            <h4 class="ac-subtitle">已归档文件</h4>
            <el-table :data="archiveRows" size="small" border max-height="260">
              <el-table-column prop="file" label="文件" width="220" show-overflow-tooltip />
              <el-table-column prop="rows" label="记录数" width="90" />
              <el-table-column prop="from" label="起始" width="170" />
              <el-table-column prop="to" label="结束" width="170" />
              <el-table-column prop="createdAt" label="归档时间" width="170" />
              <el-table-column prop="purged" label="已清除" width="80" />
              <el-table-column prop="sha256" label="SHA256" min-width="200" show-overflow-tooltip />
              <el-table-column prop="error" label="异常" width="140" />
            </el-table>
            <el-empty v-if="!archiveRows.length" description="暂无归档文件" :image-size="50" />

            <h4 class="ac-subtitle">执行归档</h4>
            <el-form :inline="true" size="small" class="archive-form">
              <el-form-item label="截止日期">
                <el-date-picker v-model="archiveForm.beforeDate" type="datetime" placeholder="归档此时间之前的记录"
                  value-format="YYYY-MM-DD HH:mm:ss" style="width:230px" />
              </el-form-item>
              <el-form-item label="dryRun"><el-switch v-model="archiveForm.dryRun" /></el-form-item>
              <el-form-item label="purge"><el-switch v-model="archiveForm.purge" /></el-form-item>
              <el-form-item>
                <el-button type="primary" size="small" :loading="archiveLoading" @click="submitArchive">执行归档</el-button>
              </el-form-item>
            </el-form>
            <div class="tip-bar">dryRun 默认开启（只统计不写文件）；关闭 dryRun 才会真正落盘；purge 仅在归档文件成功后清除主表数据。</div>
            <div v-if="runResult" class="result-box"><pre>{{ pretty(runResult) }}</pre></div>

            <h4 class="ac-subtitle">搜索归档内容</h4>
            <div class="filter-bar">
              <el-input v-model="archiveQuery.keyword" size="small" placeholder="关键词" clearable style="width:220px" />
              <el-button size="small" type="primary" @click="queryArchives">查询</el-button>
              <span class="muted">共 {{ archiveQueryRows.length }} 条结果</span>
            </div>
            <el-table :data="archiveQueryRows" size="small" border max-height="320">
              <el-table-column type="expand">
                <template #default="{ row }"><pre class="json-box">{{ pretty(row) }}</pre></template>
              </el-table-column>
              <el-table-column prop="created_at" label="时间" width="180" />
              <el-table-column prop="action" label="动作" width="140" />
              <el-table-column prop="username" label="操作人" width="120" />
              <el-table-column prop="resource" label="资源" width="140" />
              <el-table-column prop="traceId" label="Trace ID" min-width="180" show-overflow-tooltip />
            </el-table>

            <h4 class="ac-subtitle">审计库归档日志</h4>
            <el-table :data="auditArchiveRows" size="small" border max-height="260">
              <el-table-column prop="username" label="操作人" width="120" />
              <el-table-column prop="module" label="模块" width="120" />
              <el-table-column prop="action" label="动作" width="140" />
              <el-table-column prop="targetName" label="对象" min-width="160" show-overflow-tooltip />
              <el-table-column prop="createdAt" label="时间" width="180" />
            </el-table>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog v-model="replayVisible" title="操作快照回放" width="860px">
      <p class="muted">{{ replayTitle }} · 敏感字段已由后端脱敏</p>
      <pre class="json-box">{{ replayJson }}</pre>
      <template #footer><el-button @click="replayVisible = false">关闭</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, capabilitiesApi } from '../services/api';
import { useRequest } from '../composables/useRequest';
import { useConfirm } from '../composables/useConfirm';
import PageHeaderBar from '../components/PageHeaderBar.vue';

const { loading: chainLoading, run: requestChain } = useRequest();
const { loading: snapshotLoading, run: requestSnapshots } = useRequest();
const { loading: archiveLoading, run: requestArchive } = useRequest();
const { confirmAction } = useConfirm();

const activeTab = ref('chain');
const loaded = reactive({ chain: false, snapshot: false, archive: false });

function ensureData<T = any>(res: any, fallback: string): T {
  if (!res || res.success === false) throw new Error(res?.message || fallback);
  return res.data as T;
}
const pretty = (v: unknown) => { try { return JSON.stringify(v, null, 2) || '—'; } catch { return String(v); } };

// ---- 1 哈希链校验 ----
const chain = ref<{ ok?: boolean; checked?: number; brokenAt?: number | string }>({});
const checkedAt = ref('');
const auditStats = ref<{ total?: number }>({});
const chainIssues = computed(() => chain.value.ok ? [] : [{
  id: chain.value.brokenAt ?? '—',
  type: '哈希不匹配',
  detail: `第 ${chain.value.brokenAt ?? '?'} 行记录的 rowHash 与重新计算值不一致，该行及之后的链不可信`,
}]);

async function loadChain() {
  const res = await requestChain(() => api.get('/audit/verify-chain'), { silent: true });
  if (!res) return;
  try { chain.value = ensureData(res, '哈希链校验失败'); }
  catch (e: any) { chain.value = { ok: false }; ElMessage.error(e?.message || '哈希链校验失败'); }
  checkedAt.value = new Date().toLocaleString('zh-CN');
  loaded.chain = true;
}
async function loadStats() {
  const res = await requestChain(() => api.get('/audit/stats'), { silent: true });
  if (res) auditStats.value = ensureData(res, '审计统计加载失败') || {};
}

// ---- 2 操作快照回放 ----
const snapshotFilters = reactive({ user: '', action: '' });
const snapshotPage = ref(1);
const snapshotTotal = ref(0);
const snapshotRows = ref<any[]>([]);
const replayVisible = ref(false);
const replayJson = ref('');
const replayTitle = ref('');

async function loadSnapshots() {
  const res = await requestSnapshots(() => capabilitiesApi.listSnapshots({
    user: snapshotFilters.user || undefined,
    action: snapshotFilters.action || undefined,
    page: snapshotPage.value,
    pageSize: 10,
  }), { silent: true });
  if (!res) return;
  try {
    const data = ensureData<{ items?: any[]; total?: number }>(res, '快照列表加载失败');
    snapshotRows.value = data?.items || [];
    snapshotTotal.value = data?.total || 0;
  } catch (e: any) { ElMessage.error(e?.message || '快照列表加载失败'); }
  loaded.snapshot = true;
}
async function openReplay(row: any) {
  const res = await requestSnapshots(() => capabilitiesApi.replaySnapshot(row.id));
  if (!res) return;
  try {
    replayJson.value = pretty(ensureData(res, '快照回放失败'));
    replayTitle.value = `#${row.id} · ${row.username || '-'} · ${row.action || '-'}`;
    replayVisible.value = true;
  } catch (e: any) { ElMessage.error(e?.message || '快照回放失败'); }
}

// ---- 3 归档管理 ----
const archiveForm = reactive({
  beforeDate: new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 19).replace('T', ' '),
  dryRun: true,
  purge: false,
});
const archiveRows = ref<any[]>([]);
const auditArchiveRows = ref<any[]>([]);
const runResult = ref<any>(null);
const archiveQuery = reactive({ keyword: '' });
const archiveQueryRows = ref<any[]>([]);
const retention = ref<any>({});
const retentionResult = ref<any>(null);

async function loadRetention() {
  const res = await requestArchive(() => capabilitiesApi.auditRetention(), { silent: true });
  if (!res) return;
  try { retention.value = ensureData(res, '留存策略加载失败') || {}; }
  catch (e: any) { ElMessage.error(e?.message || '留存策略加载失败'); }
}
async function runRetention(dryRun: boolean) {
  if (!dryRun) {
    const ok = await confirmAction('确认执行归档并清除超过保留期的主表数据？归档文件会保留，此操作不可恢复。', '留存归档确认');
    if (!ok) return;
  }
  const res = await requestArchive(() => capabilitiesApi.runAuditRetention(dryRun));
  if (!res) return;
  try {
    retentionResult.value = ensureData(res, '留存归档执行失败');
    await loadRetention();
    await loadArchives();
  } catch (e: any) { ElMessage.error(e?.message || '留存归档执行失败'); }
}

async function loadArchives() {
  const res = await requestArchive(() => capabilitiesApi.listArchives(), { silent: true });
  if (!res) return;
  try { archiveRows.value = ensureData<any[]>(res, '归档列表加载失败') || []; }
  catch (e: any) { ElMessage.error(e?.message || '归档列表加载失败'); }
}
async function loadAuditArchives() {
  const res = await requestArchive(() => api.get('/audit/archives', { params: { pageSize: 20 } }), { silent: true });
  if (!res) return;
  try { auditArchiveRows.value = ensureData<any[]>(res, '审计归档日志加载失败') || []; }
  catch { /* 审计库归档表可能尚未建好，不阻断页面 */ }
}
async function submitArchive() {
  if (!archiveForm.beforeDate) { ElMessage.warning('请选择截止日期'); return; }
  if (archiveForm.purge && !archiveForm.dryRun) {
    const ok = await confirmAction('确认真实归档并清除主表数据？此操作不可恢复。', '归档确认');
    if (!ok) return;
  }
  const res = await requestArchive(() => capabilitiesApi.runArchive({
    beforeDate: archiveForm.beforeDate,
    dryRun: archiveForm.dryRun,
    purge: archiveForm.purge,
  }));
  if (!res) return;
  try {
    runResult.value = ensureData(res, '归档执行失败');
    await loadArchives();
  } catch (e: any) { ElMessage.error(e?.message || '归档执行失败'); }
}
async function queryArchives() {
  const res = await requestArchive(() => capabilitiesApi.queryArchive({ keyword: archiveQuery.keyword || undefined }), { silent: true });
  if (!res) return;
  try { archiveQueryRows.value = ensureData<any[]>(res, '归档内容查询失败') || []; }
  catch (e: any) { ElMessage.error(e?.message || '归档内容查询失败'); }
}

function onTabChange(name: string | number) {
  if (name === 'chain' && !loaded.chain) { loadChain(); loadStats(); }
  if (name === 'snapshot' && !loaded.snapshot) loadSnapshots();
  if (name === 'archive' && !loaded.archive) {
    loaded.archive = true;
    loadArchives();
    loadAuditArchives();
    loadRetention();
  }
}

onMounted(() => { loadChain(); loadStats(); });
</script>

<style scoped>
.audit-chain { min-height: 100%; display: flex; flex-direction: column; }
.ac-body { padding: 20px 24px; flex: 1; }
.ac-subtitle { margin: 20px 0 10px; font-size: 14px; color: var(--text-color); }
.ac-alert { margin-top: 14px; }
.filter-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.pagination-bar { display: flex; justify-content: flex-end; margin-top: 12px; }
.tip-bar { background: rgba(102,126,234,.06); border: 1px solid rgba(102,126,234,.2); border-radius: 8px; padding: 8px 12px; font-size: 12px; color: var(--primary-color); margin: 10px 0; }
.archive-form { margin-top: 10px; }
.retention-bar { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; background: var(--hover-bg); border-radius: 8px; padding: 10px 14px; font-size: 12px; }
.retention-item { display: flex; align-items: center; gap: 6px; }
.retention-label { color: #909399; }
.retention-value { color: var(--text-color); }
.result-box { background: var(--hover-bg); border-radius: 6px; padding: 10px; }
.json-box { max-height: 460px; overflow: auto; background: var(--hover-bg); border-radius: 6px; padding: 12px; font-size: 12px; line-height: 1.6; white-space: pre-wrap; word-break: break-all; }
.muted { font-size: 12px; color: #909399; }
</style>
