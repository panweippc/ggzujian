<template>
  <div class="page">
    <PageHeaderBar title="导出任务中心" />

    <div class="section-title">新建导出任务</div>
    <el-form :inline="true" size="small" class="submit-form">
      <el-form-item label="导出类型">
        <el-select v-model="form.type" placeholder="请选择" style="width:160px">
          <el-option label="审计日志 (audit-log)" value="audit-log" />
          <el-option label="通用表格 (generic-table)" value="generic-table" />
        </el-select>
      </el-form-item>
      <template v-if="form.type === 'audit-log'">
        <el-form-item label="起始时间"><el-input v-model="form.params.from" placeholder="2026-01-01" style="width:150px" /></el-form-item>
        <el-form-item label="结束时间"><el-input v-model="form.params.to" placeholder="2026-12-31" style="width:150px" /></el-form-item>
        <el-form-item label="关键字"><el-input v-model="form.params.keyword" placeholder="可选" style="width:130px" /></el-form-item>
      </template>
      <template v-else-if="form.type === 'generic-table'">
        <el-form-item label="表名"><el-input v-model="form.params.table" placeholder="如 audit_logs" style="width:150px" /></el-form-item>
        <el-form-item label="起始时间"><el-input v-model="form.params.from" placeholder="可选" style="width:140px" /></el-form-item>
        <el-form-item label="结束时间"><el-input v-model="form.params.to" placeholder="可选" style="width:140px" /></el-form-item>
        <el-form-item label="WHERE"><el-input v-model="form.params.where" placeholder="可选条件" style="width:150px" /></el-form-item>
      </template>
      <el-form-item>
        <el-button type="primary" :loading="submitting" @click="submit">提交任务</el-button>
      </el-form-item>
    </el-form>

    <div class="section-title">导出任务列表</div>
    <el-table :data="jobs" size="small" border v-loading="listLoading">
      <el-table-column prop="jobId" label="任务 ID" min-width="180" show-overflow-tooltip />
      <el-table-column prop="type" label="类型" width="130" />
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <el-tag size="small" :type="statusTagType[row.status] || 'info'">{{ row.status }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="进度" width="150">
        <template #default="{ row }"><el-progress :percentage="row.progress || 0" :stroke-width="10" /></template>
      </el-table-column>
      <el-table-column prop="requestedBy" label="申请人" width="110" />
      <el-table-column prop="createdAt" label="创建时间" width="170" />
      <el-table-column prop="finishedAt" label="完成时间" width="170">
        <template #default="{ row }">{{ row.finishedAt || '-' }}</template>
      </el-table-column>
      <el-table-column label="操作" width="110" fixed="right">
        <template #default="{ row }">
          <el-button v-if="row.status === 'done'" type="primary" link size="small" @click="download(row.jobId)">下载</el-button>
          <el-button v-else-if="row.status === 'queued' || row.status === 'running'" type="warning" link size="small" :loading="cancelling" @click="cancel(row.jobId)">取消</el-button>
          <el-tooltip v-else-if="row.status === 'failed'" :content="row.error || '任务失败'" placement="top">
            <el-tag size="small" type="danger">失败原因</el-tag>
          </el-tooltip>
          <span v-else>-</span>
        </template>
      </el-table-column>
    </el-table>
    <el-empty v-if="!jobs.length && !listLoading" description="暂无导出任务" :image-size="60" />
  </div>
</template>

<script setup lang="ts">
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { reactive, ref, onMounted, onUnmounted } from 'vue';
import { ElMessage } from 'element-plus';
import { capabilitiesApi } from '../services/api';
import { useRequest } from '../composables/useRequest';
import { confirmAction } from '../composables/useConfirm';

const { loading: submitting, run: doSubmit } = useRequest({ successMessage: '导出任务已提交' });
const { loading: cancelling, run: doCancel } = useRequest({ successMessage: '任务已取消' });

const form = reactive({
  type: 'audit-log',
  params: { from: '', to: '', keyword: '', table: '', where: '' },
});
const jobs = ref<any[]>([]);
const listLoading = ref(false);

const statusTagType: Record<string, string> = {
  queued: 'info',
  running: 'primary',
  done: 'success',
  failed: 'danger',
  cancelled: 'info',
};

async function loadJobs(silent = false) {
  listLoading.value = true;
  try {
    const res = await capabilitiesApi.listExports({ limit: 50 });
    jobs.value = Array.isArray(res?.data) ? res.data : [];
  } catch (e: any) {
    if (!silent) ElMessage.error('加载任务列表失败');
  } finally {
    listLoading.value = false;
  }
}

async function submit() {
  if (!form.type) { ElMessage.warning('请选择导出类型'); return; }
  const params: Record<string, unknown> = {};
  const p = form.params;
  if (form.type === 'audit-log') {
    if (p.from) params.from = p.from;
    if (p.to) params.to = p.to;
    if (p.keyword) params.keyword = p.keyword;
  } else {
    if (p.table) params.table = p.table;
    if (p.from) params.from = p.from;
    if (p.to) params.to = p.to;
    if (p.where) params.where = p.where;
  }
  const res = await doSubmit(() => capabilitiesApi.submitExport({ type: form.type, params }));
  if (res) loadJobs(true);
}

async function cancel(id: string) {
  if (!(await confirmAction(`确定取消导出任务 ${id}？`, '取消确认'))) return;
  const res = await doCancel(() => capabilitiesApi.cancelExport(id));
  if (res) loadJobs(true);
}

async function download(id: string) {
  try {
    await capabilitiesApi.downloadExport(id, `${id}.csv`);
  } catch (e: any) {
    ElMessage.error('下载失败：' + (e?.message || '未知错误'));
  }
}

let pollTimer: number | undefined;
onMounted(() => {
  loadJobs();
  pollTimer = window.setInterval(() => {
    if (jobs.value.some((j) => j.status === 'queued' || j.status === 'running')) loadJobs(true);
  }, 5000);
});
onUnmounted(() => { if (pollTimer) window.clearInterval(pollTimer); });
</script>

<style scoped>
.page { padding: 4px; }
.section-title { font-weight: 600; margin: 18px 0 8px; color: var(--el-text-color-primary); }
.submit-form { background: var(--el-fill-color-lighter); padding: 12px; border-radius: 8px; }
</style>
