<template>
  <div class="da-page">
    <PageHeaderBar title="数据归档管理">
      <template #actions>
        <div class="da-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
          <el-button size="small" @click="run(true)">仅统计</el-button>
          <el-button size="small" type="primary" @click="run(false)">执行归档</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="da-body">
      <div class="da-tip">审计日志冷热分层：到期记录先写 gzip + SHA256 manifest，成功后才从主表清除。等保三级要求审计留存 ≥180 天。</div>
      <div class="da-filter">
        <el-date-picker v-model="beforeDate" type="datetime" placeholder="归档此时间之前的记录" size="small" style="width:230px" />
        <el-select v-model="table" size="small" style="width:180px">
          <el-option label="全部表" value="" /><el-option label="operation_logs" value="operation_logs" /><el-option label="audit_snapshots" value="audit_snapshots" />
        </el-select>
        <el-checkbox v-model="purge" size="small">归档后清除主表</el-checkbox>
      </div>
      <el-table :data="rows" v-loading="loading" size="small" border stripe max-height="420">
        <el-table-column prop="file" label="归档文件" width="230" show-overflow-tooltip />
        <el-table-column prop="rows" label="记录数" width="90" />
        <el-table-column prop="from" label="起始" width="165" />
        <el-table-column prop="to" label="截止" width="165" />
        <el-table-column prop="createdAt" label="归档时间" width="165" />
        <el-table-column prop="purged" label="已清除" width="80" />
        <el-table-column prop="sha256" label="SHA256" min-width="180" show-overflow-tooltip />
        <el-table-column prop="error" label="异常" width="130" />
      </el-table>
      <el-empty v-if="!rows.length && !loading" description="暂无归档文件" :image-size="55" />
      <div v-if="result" class="da-result"><pre>{{ result }}</pre></div>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { capabilitiesApi } from '../services/api';

const rows = ref<any[]>([]);
const loading = ref(false);
const beforeDate = ref<Date | null>(null);
const table = ref('');
const purge = ref(false);
const result = ref('');

async function load() {
  loading.value = true;
  try {
    const r: any = await capabilitiesApi.listArchives();
    rows.value = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : []);
  } catch { ElMessage.error('加载归档列表失败'); }
  finally { loading.value = false; }
}
async function run(dryRun: boolean) {
  try {
    const r: any = await capabilitiesApi.runArchive({
      beforeDate: beforeDate.value ? (beforeDate.value as Date).toISOString() : undefined,
      table: table.value || undefined, dryRun, purge: purge.value,
    });
    result.value = JSON.stringify(r, null, 2);
    ElMessage.success(dryRun ? '统计完成' : '归档完成');
    if (!dryRun) await load();
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '执行失败'); }
}
onMounted(load);
</script>
<style scoped>
.da-page { min-height: 100%; }
.da-actions { display: flex; gap: 8px; }
.da-body { padding: 20px 24px; }
.da-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.da-filter { display: flex; gap: 12px; align-items: center; margin-bottom: 14px; flex-wrap: wrap; }
.da-result { margin-top: 18px; background: #f7f9fc; border: 1px solid #e4e9f0; border-radius: 8px; padding: 14px; }
.da-result pre { margin: 0; font-size: 12px; white-space: pre-wrap; word-break: break-all; max-height: 300px; overflow: auto; }
</style>
