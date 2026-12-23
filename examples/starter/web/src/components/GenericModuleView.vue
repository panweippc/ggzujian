<template>
  <div class="gm-page">
    <PageHeaderBar :title="config.title">
      <template #actions>
        <div class="gm-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
          <el-button v-if="isAdmin && config.seed" size="small" @click="seedData">载入示例</el-button>
          <el-button v-if="isAdmin" size="small" type="primary" @click="openCreate">新建{{ config.itemName || '记录' }}</el-button>
        </div>
      </template>
    </PageHeaderBar>

    <div class="gm-body">
      <div v-if="config.tip" class="gm-tip">{{ config.tip }}</div>

      <!-- 统计卡（可选） -->
      <div v-if="config.stats && config.stats.length" class="gm-stats">
        <div v-for="s in statCards" :key="s.label" class="gm-stat">
          <span class="gm-stat-val">{{ s.value }}</span>
          <span class="gm-stat-label">{{ s.label }}</span>
        </div>
      </div>

      <div class="gm-filter" v-if="searchableFields.length">
        <el-input v-for="f in searchableFields" :key="f.prop" v-model="search[f.prop]" size="small"
          :placeholder="`搜索${f.label}`" clearable style="width: 190px" />
        <el-button size="small" @click="resetSearch">重置</el-button>
        <span class="gm-count">共 {{ filteredRows.length }} 条</span>
      </div>

      <el-table :data="filteredRows" v-loading="loading" size="small" border stripe>
        <el-table-column v-for="c in config.columns" :key="c.prop" :prop="c.prop" :label="c.label"
          :width="c.width" :min-width="c.minWidth" show-overflow-tooltip>
          <template #default="{ row }">
            <template v-if="c.type === 'tag'">
              <el-tag :type="tagType(row[c.prop], c)" size="small">{{ tagText(row[c.prop], c) }}</el-tag>
            </template>
            <template v-else-if="c.type === 'status'">
              <el-tag :type="Number(row[c.prop]) === 1 ? 'success' : 'info'" size="small">
                {{ c.map?.[String(row[c.prop])] || (Number(row[c.prop]) === 1 ? '启用' : '停用') }}
              </el-tag>
            </template>
            <template v-else-if="c.type === 'date'">
              {{ formatDate(row[c.prop]) }}
            </template>
            <template v-else>{{ row[c.prop] ?? '—' }}</template>
          </template>
        </el-table-column>
        <el-table-column v-if="config.actions?.length" label="操作" :width="actionsWidth" fixed="right" align="center">
          <template #default="{ row }">
            <el-button v-for="a in config.actions" :key="a.label" size="small" link
              :type="a.danger ? 'danger' : 'primary'" @click="runAction(a, row)">{{ a.label }}</el-button>
            <template v-if="isAdmin">
              <el-button size="small" link @click="openEdit(row)">编辑</el-button>
              <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
            </template>
          </template>
        </el-table-column>
        <el-table-column v-else-if="isAdmin" label="操作" width="120" fixed="right" align="center">
          <template #default="{ row }">
            <el-button size="small" link @click="openEdit(row)">编辑</el-button>
            <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-empty v-if="!filteredRows.length && !loading" :description="config.emptyText || '暂无数据，点击「新建」或「载入示例」'" :image-size="60" />

      <!-- 新建/编辑弹窗 -->
      <el-dialog v-model="dialog" :title="`${editing ? '编辑' : '新建'}${config.itemName || '记录'}`" width="640px">
        <el-form :model="form" label-width="100px" size="small">
          <el-form-item v-for="f in config.fields" :key="f.prop" :label="f.label" :required="f.required">
            <el-select v-if="f.type === 'select'" v-model="form[f.prop]" style="width:100%" :clearable="!f.required">
              <el-option v-for="o in f.options" :key="o.value" :label="o.label" :value="o.value" />
            </el-select>
            <el-switch v-else-if="f.type === 'switch'" v-model="form[f.prop]" :active-value="1" :inactive-value="0" />
            <el-input-number v-else-if="f.type === 'number'" v-model="form[f.prop]" :min="f.min ?? 0" style="width:100%" />
            <el-input v-else-if="f.type === 'textarea'" v-model="form[f.prop]" type="textarea" :rows="3" />
            <el-input v-else v-model="form[f.prop]" :placeholder="f.placeholder" />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button size="small" @click="dialog = false">取消</el-button>
          <el-button size="small" type="primary" @click="save">保存</el-button>
        </template>
      </el-dialog>

      <!-- 动作结果弹窗 -->
      <el-dialog v-model="actionDialog" :title="actionResult?.title || '执行结果'" width="560px">
        <pre class="gm-result">{{ actionResult?.text }}</pre>
        <template #footer><el-button size="small" type="primary" @click="actionDialog = false">关闭</el-button></template>
      </el-dialog>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, reactive } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import PageHeaderBar from './PageHeaderBar.vue';
import { moduleDataApi } from '../services/api';
import { useUserStore } from '../stores/user';

// 后端写操作（新建/编辑/删除/seed）为 adminOnly；非管理员隐藏按钮，避免点击 403
const userStore = useUserStore();
const isAdmin = computed(() => userStore.isAdmin);

interface Column { prop: string; label: string; width?: string; minWidth?: string; type?: string; map?: Record<string, string>; tags?: Record<string, string> }
interface Field { prop: string; label: string; type?: string; required?: boolean; options?: { label: string; value: any }[]; placeholder?: string; min?: number }
interface Stat { label: string; value: string | number }
interface Action { label: string; danger?: boolean; run: (row: any) => Promise<any>; confirm?: string }

const props = defineProps<{ config: {
  module: string; title: string; itemName?: string; tip?: string; emptyText?: string;
  columns: Column[]; fields: Field[]; stats?: (rows: any[]) => Stat[];
  actions?: Action[]; seed?: any[]; defaults?: Record<string, any>;
} }>();

const rows = ref<any[]>([]);
const loading = ref(false);
const dialog = ref(false);
const editing = ref(false);
const form = ref<any>({});
const search = reactive<Record<string, string>>({});
const actionDialog = ref(false);
const actionResult = ref<any>(null);

const searchableFields = computed(() => props.config.columns.filter((c) => !c.type || c.type === 'tag').slice(0, 3));
const actionsWidth = computed(() => 120 + (props.config.actions?.length || 0) * 80);
const filteredRows = computed(() => {
  const q = Object.entries(search).filter(([, v]) => v && String(v).trim());
  if (!q.length) return rows.value;
  return rows.value.filter((r) => q.every(([k, v]) => String(r[k] ?? '').toLowerCase().includes(String(v).toLowerCase())));
});
const statCards = computed(() => props.config.stats ? props.config.stats(rows.value) : []);

function formatDate(v: any) {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d.getTime()) ? String(v) : d.toLocaleString('zh-CN', { hour12: false });
}
function tagText(v: any, c: Column) { return c.map?.[String(v)] || String(v ?? '—'); }
function tagType(v: any, c: Column) { return c.tags?.[String(v)] || 'info'; }

async function load() {
  loading.value = true;
  try {
    const r: any = await moduleDataApi.list(props.config.module);
    rows.value = Array.isArray(r?.data) ? r.data : [];
  } catch { ElMessage.error('加载失败'); rows.value = []; }
  finally { loading.value = false; }
}

async function seedData() {
  try {
    const r: any = await moduleDataApi.seed(props.config.module, props.config.seed || []);
    ElMessage.success(r?.skipped ? '模块已有数据' : `已载入 ${r?.added || 0} 条示例`);
    await load();
  } catch { ElMessage.error('初始化失败'); }
}

function resetSearch() { Object.keys(search).forEach((k) => delete search[k]); }

function openCreate() {
  editing.value = false;
  form.value = { status: 1, ...(props.config.defaults || {}) };
  dialog.value = true;
}
function openEdit(row: any) {
  editing.value = true;
  form.value = { ...row };
  dialog.value = true;
}

async function save() {
  const missing = props.config.fields.find((f) => f.required && (form.value[f.prop] === undefined || form.value[f.prop] === ''));
  if (missing) { ElMessage.warning(`请填写${missing.label}`); return; }
  try {
    if (editing.value) await moduleDataApi.update(props.config.module, form.value.id, form.value);
    else await moduleDataApi.create(props.config.module, form.value);
    ElMessage.success('已保存');
    dialog.value = false;
    await load();
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '保存失败'); }
}

async function remove(row: any) {
  try {
    await ElMessageBox.confirm(`确认删除「${row.title || row.name || row.id}」？`, '删除确认', { type: 'warning' });
    await moduleDataApi.remove(props.config.module, row.id);
    ElMessage.success('已删除');
    await load();
  } catch { /* 取消 */ }
}

async function runAction(action: Action, row: any) {
  if (action.confirm) {
    try { await ElMessageBox.confirm(action.confirm, '确认', { type: 'warning' }); }
    catch { return; }
  }
  try {
    const r: any = await action.run(row);
    actionResult.value = { title: action.label, text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) };
    actionDialog.value = true;
    await load();
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '操作失败'); }
}

onMounted(load);
</script>

<style scoped>
.gm-page { min-height: 100%; }
.gm-actions { display: flex; gap: 8px; }
.gm-body { padding: 20px 24px; }
.gm-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.gm-stats { display: flex; gap: 16px; margin-bottom: 18px; flex-wrap: wrap; }
.gm-stat { background: linear-gradient(135deg, #f5f7ff, #eef1ff); border: 1px solid rgba(24, 95, 165,.18); border-radius: 10px; padding: 14px 22px; min-width: 120px; display: flex; flex-direction: column; gap: 4px; }
.gm-stat-val { font-size: 24px; font-weight: 700; color: #185fa5; }
.gm-stat-label { font-size: 12px; color: #909399; }
.gm-filter { display: flex; gap: 10px; align-items: center; margin-bottom: 14px; flex-wrap: wrap; }
.gm-count { color: #909399; font-size: 13px; margin-left: auto; }
.gm-result { background: #f7f9fc; border: 1px solid #e4e9f0; border-radius: 8px; padding: 14px; font-size: 12px; max-height: 420px; overflow: auto; white-space: pre-wrap; word-break: break-all; }
</style>
