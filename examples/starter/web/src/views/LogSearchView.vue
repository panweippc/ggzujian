<template>
  <div class="ls-page">
    <PageHeaderBar title="日志检索">
      <template #actions>
        <div class="ls-actions">
          <el-button size="small" :loading="loading" @click="load">查询</el-button>
          <el-button size="small" @click="reset">重置</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="ls-body">
      <div class="ls-tip">按模块/动作/traceId 检索操作日志，并可直接读取服务端滚动日志文件尾部。全链路 Trace ID 贯穿请求。</div>
      <el-form :inline="true" size="small" class="ls-filter">
        <el-form-item label="模块"><el-select v-model="q.module" clearable style="width:140px">
          <el-option v-for="m in modules" :key="m.value" :label="m.label" :value="m.value" />
        </el-select></el-form-item>
        <el-form-item label="动作"><el-input v-model="q.action" placeholder="login/create..." clearable style="width:150px" /></el-form-item>
        <el-form-item label="TraceID"><el-input v-model="q.traceId" placeholder="x-request-id" clearable style="width:190px" /></el-form-item>
        <el-form-item label="文件尾"><el-select v-model="logFile" style="width:130px">
          <el-option label="combined.log" value="combined.log" /><el-option label="error.log" value="error.log" />
        </el-select></el-form-item>
        <el-form-item><el-button size="small" @click="loadTail">读取文件尾</el-button></el-form-item>
      </el-form>

      <el-table :data="rows" v-loading="loading" size="small" border stripe max-height="440">
        <el-table-column prop="createdAt" label="时间" width="170" />
        <el-table-column prop="username" label="操作人" width="120" />
        <el-table-column prop="action" label="动作" width="120" />
        <el-table-column prop="module" label="模块" width="120" />
        <el-table-column prop="targetName" label="对象" width="140" show-overflow-tooltip />
        <el-table-column prop="detail" label="详情" min-width="220" show-overflow-tooltip />
        <el-table-column prop="traceId" label="TraceID" width="150" show-overflow-tooltip />
        <el-table-column prop="ipAddress" label="IP" width="125" />
      </el-table>
      <div class="ls-pager" v-if="total > 0">
        <el-pagination layout="total, prev, pager, next" background small :total="total" :page-size="20"
          v-model:current-page="q.page" @current-change="load" />
      </div>
      <el-empty v-if="!rows.length && !loading" description="无匹配日志" :image-size="55" />

      <div v-if="tailText" class="ls-tail">
        <div class="ls-tail-head"><span>{{ logFile }}（最近 {{ tailLines }} 行）</span><el-button size="small" link @click="tailText = ''">关闭</el-button></div>
        <pre>{{ tailText }}</pre>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { getLogs, opsApi } from '../services/api';

const modules = [
  { label: '登录认证', value: 'auth' }, { label: '用户管理', value: 'user' },
  { label: '系统管理', value: 'system' }, { label: '操作日志', value: 'operation_log' },
];
const q = reactive<any>({ module: '', action: '', traceId: '', page: 1, pageSize: 20 });
const rows = ref<any[]>([]);
const total = ref(0);
const loading = ref(false);
const logFile = ref('combined.log');
const tailLines = ref(80);
const tailText = ref('');

async function load() {
  loading.value = true;
  try {
    const r: any = await getLogs({ ...q });
    rows.value = Array.isArray(r?.data) ? r.data : [];
    total.value = r?.total || rows.value.length;
  } catch { ElMessage.error('检索失败'); }
  finally { loading.value = false; }
}
function reset() { Object.assign(q, { module: '', action: '', traceId: '', page: 1 }); load(); }
async function loadTail() {
  try {
    const r: any = await opsApi.logs(logFile.value, tailLines.value);
    tailText.value = typeof r === 'string' ? r : (r?.data || JSON.stringify(r, null, 2));
  } catch { ElMessage.error('读取文件尾失败'); }
}
onMounted(load);
</script>
<style scoped>
.ls-page { min-height: 100%; }
.ls-actions { display: flex; gap: 8px; }
.ls-body { padding: 20px 24px; }
.ls-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.ls-filter { margin-bottom: 8px; }
.ls-pager { display: flex; justify-content: flex-end; margin-top: 12px; }
.ls-tail { margin-top: 20px; border: 1px solid #e4e9f0; border-radius: 10px; overflow: hidden; }
.ls-tail-head { display: flex; justify-content: space-between; align-items: center; padding: 8px 14px; background: #f7f9fc; font-size: 13px; color: #185fa5; }
.ls-tail pre { margin: 0; padding: 14px; font-size: 12px; background: #0f172a; color: #cbd5e1; max-height: 320px; overflow: auto; white-space: pre-wrap; word-break: break-all; }
</style>
