<template>
  <div class="ct-page">
    <PageHeaderBar title="组织通讯录">
      <template #actions>
        <div class="ct-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="ct-body">
      <div class="ct-tip">按部门展示成员通讯录，数据来自员工与部门接口（/api/employees、/api/departments）。可姓名/部门搜索。</div>
      <div class="ct-filter">
        <el-input v-model="keyword" size="small" placeholder="搜索姓名/账号/部门" clearable style="width:240px" />
        <span class="ct-count">共 {{ filtered.length }} 人 · {{ deptCount }} 个部门</span>
      </div>
      <el-table :data="filtered" v-loading="loading" size="small" border stripe max-height="500">
        <el-table-column prop="name" label="姓名" width="130" />
        <el-table-column prop="username" label="账号" width="140" />
        <el-table-column prop="department" label="部门" width="150" />
        <el-table-column prop="position" label="岗位" width="150" />
        <el-table-column prop="email" label="邮箱" width="200" show-overflow-tooltip />
        <el-table-column prop="phone" label="电话" width="140" />
        <el-table-column prop="role" label="角色" width="110">
          <template #default="{ row }"><el-tag size="small" :type="row.role === 'admin' ? 'danger' : 'info'">{{ row.role === 'admin' ? '管理员' : '成员' }}</el-tag></template>
        </el-table-column>
      </el-table>
      <el-empty v-if="!filtered.length && !loading" description="暂无成员" :image-size="55" />
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { api } from '../services/api';

const rows = ref<any[]>([]);
const departments = ref<any[]>([]);
const loading = ref(false);
const keyword = ref('');
const deptCount = computed(() => departments.value.length || new Set(rows.value.map((r) => r.department).filter(Boolean)).size);
const filtered = computed(() => {
  const k = keyword.value.trim().toLowerCase();
  if (!k) return rows.value;
  return rows.value.filter((r) => [r.name, r.username, r.department, r.email].some((v) => String(v || '').toLowerCase().includes(k)));
});
function norm(r: any) {
  if (Array.isArray(r?.data)) return r.data;
  if (Array.isArray(r)) return r;
  return [];
}
async function load() {
  loading.value = true;
  try { rows.value = norm(await api.get('/employees')); } catch { ElMessage.error('加载成员失败'); rows.value = []; }
  try { departments.value = norm(await api.get('/departments')); } catch { /* ignore */ }
  loading.value = false;
}
onMounted(load);
</script>
<style scoped>
.ct-page { min-height: 100%; }
.ct-actions { display: flex; gap: 8px; }
.ct-body { padding: 20px 24px; }
.ct-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.ct-filter { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.ct-count { color: #909399; font-size: 13px; }
</style>
