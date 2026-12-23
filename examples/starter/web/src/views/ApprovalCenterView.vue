<template>
  <div class="ac-page">
    <PageHeaderBar title="审批中心">
      <template #actions>
        <div class="ac-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="ac-body">
      <div class="ac-tip">待办工作台：聚合我的工作流审批任务与结果回传待办。复用 /api/workflows/tasks/mine 与通知结果回传接口。</div>
      <div class="ac-stats">
        <div class="ac-stat"><span class="ac-val">{{ tasks.length }}</span><span class="ac-label">我的待办</span></div>
        <div class="ac-stat"><span class="ac-val">{{ pendingResults.length }}</span><span class="ac-label">结果回传待办</span></div>
        <div class="ac-stat"><span class="ac-val">{{ doneCount }}</span><span class="ac-label">已处理</span></div>
      </div>
      <el-tabs v-model="tab" type="border-card">
        <el-tab-pane label="工作流待办" name="tasks">
          <el-table :data="tasks" v-loading="loading" size="small" border stripe max-height="420">
            <el-table-column prop="id" label="ID" width="80" />
            <el-table-column prop="title" label="标题" min-width="180" show-overflow-tooltip />
            <el-table-column prop="workflowName" label="流程" width="140" />
            <el-table-column prop="status" label="状态" width="100">
              <template #default="{ row }"><el-tag size="small" :type="row.status === 'pending' ? 'warning' : 'info'">{{ row.status || 'pending' }}</el-tag></template>
            </el-table-column>
            <el-table-column prop="createdAt" label="创建时间" width="165" />
            <el-table-column label="操作" width="170" fixed="right" align="center">
              <template #default="{ row }">
                <el-button size="small" link type="success" @click="handle(row, 'approve')">通过</el-button>
                <el-button size="small" link type="danger" @click="handle(row, 'reject')">驳回</el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="!tasks.length && !loading" description="暂无待办任务" :image-size="55" />
        </el-tab-pane>
        <el-tab-pane label="结果回传待办" name="results">
          <el-table :data="pendingResults" size="small" border stripe max-height="420">
            <el-table-column prop="id" label="ID" width="80" />
            <el-table-column prop="title" label="通知标题" min-width="180" show-overflow-tooltip />
            <el-table-column prop="bizId" label="业务ID" width="130" />
            <el-table-column prop="originator" label="发起人" width="120" />
            <el-table-column prop="expectResult" label="需回传" width="90" />
            <el-table-column prop="createdAt" label="时间" width="165" />
          </el-table>
          <el-empty v-if="!pendingResults.length" description="暂无结果回传待办" :image-size="55" />
        </el-tab-pane>
      </el-tabs>
      <el-dialog v-model="dialog" title="处理审批" width="480px">
        <el-form :model="form" label-width="80px" size="small">
          <el-form-item label="意见"><el-input v-model="form.comment" type="textarea" :rows="3" placeholder="审批意见（选填）" /></el-form-item>
        </el-form>
        <template #footer>
          <el-button size="small" @click="dialog = false">取消</el-button>
          <el-button size="small" type="primary" @click="submit">提交</el-button>
        </template>
      </el-dialog>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { platformApi, getPendingResults } from '../services/api';

const tasks = ref<any[]>([]);
const pendingResults = ref<any[]>([]);
const loading = ref(false);
const tab = ref('tasks');
const dialog = ref(false);
const form = reactive({ comment: '' });
const current = ref<any>(null);
const action = ref('approve');
const doneCount = ref(0);

function norm(r: any, fallback: string[] = []) {
  if (Array.isArray(r?.data)) return r.data;
  if (Array.isArray(r)) return r;
  for (const k of fallback) if (Array.isArray(r?.[k])) return r[k];
  return [];
}
async function load() {
  loading.value = true;
  try { tasks.value = norm(await platformApi.myTasks()); } catch { tasks.value = []; }
  try { pendingResults.value = norm(await getPendingResults()); } catch { pendingResults.value = []; }
  loading.value = false;
}
function handle(row: any, act: string) {
  current.value = row; action.value = act; form.comment = ''; dialog.value = true;
}
async function submit() {
  if (!current.value) return;
  try {
    await platformApi.handleTask(current.value.id, { decision: action.value, comment: form.comment });
    ElMessage.success(action.value === 'approve' ? '已通过' : '已驳回');
    doneCount.value++;
    dialog.value = false;
    await load();
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '处理失败'); }
}
onMounted(load);
</script>
<style scoped>
.ac-page { min-height: 100%; }
.ac-actions { display: flex; gap: 8px; }
.ac-body { padding: 20px 24px; }
.ac-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.ac-stats { display: flex; gap: 16px; margin-bottom: 18px; }
.ac-stat { background: linear-gradient(135deg, #f5f7ff, #eef1ff); border: 1px solid rgba(24, 95, 165,.18); border-radius: 10px; padding: 14px 24px; display: flex; flex-direction: column; gap: 4px; }
.ac-val { font-size: 24px; font-weight: 700; color: #185fa5; }
.ac-label { font-size: 12px; color: #909399; }
</style>
