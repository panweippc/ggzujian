<script setup lang="ts">
/**
 * 数据大屏配置页：大屏 CRUD + 组件栅格布局 + 报表绑定。
 * 配置存数据库，换项目只改配置行，不改代码。
 */
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { screenApi, platformApi } from '../services/api';

const list = ref<any[]>([]);
const reports = ref<any[]>([]);
const current = ref<any>(null);
const loading = ref(false);

const TYPES = [
  { value: 'kpi', label: 'KPI 数字卡' },
  { value: 'line', label: '折线图' },
  { value: 'bar', label: '柱状图' },
  { value: 'pie', label: '饼图' },
  { value: 'table', label: '数据表格' },
];

const THEMES = [
  { value: 'tech-dark', label: '深空科技蓝' },
  { value: 'neon-purple', label: '暗夜霓虹紫' },
  { value: 'light-business', label: '浅色数据商务' },
];

/** 内置模板：一键复制布局，编码自动加后缀 */
const TEMPLATES = [
  { code: 'demo-overview', name: '运营总览', theme: 'tech-dark' },
  { code: 'demo-growth', name: '用户增长', theme: 'neon-purple' },
  { code: 'demo-monitor', name: '系统监控', theme: 'light-business' },
];

const screenForm = ref<any>({ code: '', name: '', title: '', theme: 'tech-dark', refreshMs: 1000, status: 1 });
const editing = ref(false);
const widgetDialog = ref(false);
const widgetForm = ref<any>({});
const widgetIndex = ref(-1);

const widgetRows = computed(() => current.value?.widgets || []);
const screenUrl = computed(() => current.value ? `${location.origin}/screen/${current.value.code}` : '');

async function load() {
  loading.value = true;
  try {
    const [a, b] = await Promise.all([screenApi.list(), platformApi.reports()]);
    list.value = a?.data || [];
    reports.value = b?.data || [];
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '加载失败'); }
  loading.value = false;
}

async function select(code: string) {
  const res = await screenApi.get(code);
  if (res?.success) current.value = res.data;
}

function openCreate() {
  editing.value = false;
  screenForm.value = { code: '', name: '', title: '', theme: 'tech-dark', refreshMs: 1000, status: 1 };
}

/** 从模板创建：拉源屏配置 + 组件，换编码/名称后另存为新屏 */
async function createFromTemplate(tpl: typeof TEMPLATES[number]) {
  try {
    const res = await screenApi.get(tpl.code);
    if (!res?.success) return ElMessage.error(`模板「${tpl.name}」不存在`);
    const src = res.data;
    const newCode = `${tpl.code}-copy-${Date.now().toString().slice(-6)}`;
    const created = await screenApi.create({
      code: newCode, name: `${tpl.name} · 副本`, title: src.title || tpl.name,
      theme: tpl.theme, width: src.width, height: src.height,
      refreshMs: src.refreshMs, status: 1,
    });
    if (!created?.success) return ElMessage.error(created?.message || '创建失败');
    const widgets = (src.widgets || []).map((w: any, i: number) => ({
      type: w.type, title: w.title, reportCode: w.reportCode,
      x: w.x, y: w.y, w: w.w, h: w.h, options: w.options || {}, sort: i + 1, status: w.status,
    }));
    if (widgets.length) await screenApi.saveWidgets(newCode, widgets);
    ElMessage.success(`已从「${tpl.name}」创建`);
    await load();
    await select(newCode);
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '从模板创建失败'); }
}

function openEdit() {
  if (!current.value) return;
  editing.value = true;
  screenForm.value = {
    code: current.value.code, name: current.value.name, title: current.value.title,
    theme: current.value.theme, refreshMs: current.value.refreshMs, status: current.value.status,
  };
}

async function saveScreen() {
  const f = screenForm.value;
  if (!f.code || !f.name) return ElMessage.warning('编码和名称必填');
  try {
    const res = editing.value ? await screenApi.update(f.code, f) : await screenApi.create(f);
    if (!res?.success) return ElMessage.error(res?.message || '保存失败');
    ElMessage.success('已保存');
    await load();
    await select(f.code);
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '保存失败'); }
}

async function removeScreen() {
  if (!current.value) return;
  await ElMessageBox.confirm(`确认删除大屏「${current.value.name}」及其全部组件？`, '删除确认', { type: 'warning' });
  await screenApi.remove(current.value.code);
  current.value = null;
  ElMessage.success('已删除');
  await load();
}

function openWidget(row?: any, index?: number) {
  widgetIndex.value = index ?? -1;
  widgetForm.value = row ? JSON.parse(JSON.stringify(row)) : {
    type: 'kpi', title: '', reportCode: reports.value[0]?.code || '',
    x: 0, y: 0, w: 6, h: 4, sort: widgetRows.value.length + 1, status: 1,
    options: { valueField: 'value', xField: '', yField: '', unit: '', color: '' },
  };
  widgetDialog.value = true;
}

function commitWidget() {
  const f = widgetForm.value;
  if (!f.reportCode) return ElMessage.warning('请选择报表');
  const next = [...widgetRows.value];
  const item = { ...f };
  if (widgetIndex.value >= 0) next[widgetIndex.value] = item; else next.push(item);
  current.value = { ...current.value, widgets: next };
  widgetDialog.value = false;
}

function removeWidget(index: number) {
  current.value = { ...current.value, widgets: widgetRows.value.filter((_: any, i: number) => i !== index) };
}

async function saveWidgets() {
  if (!current.value) return;
  const res = await screenApi.saveWidgets(current.value.code, widgetRows.value);
  if (res?.success) { ElMessage.success(`已保存 ${res.data.saved} 个组件`); await select(current.value.code); }
  else ElMessage.error(res?.message || '保存组件失败');
}

function preview() {
  if (current.value) window.open(`/screen/${current.value.code}`, '_blank');
}

onMounted(load);
</script>

<template>
  <div class="screen-manage">
    <PageHeaderBar title="数据大屏配置">
      <template #actions>
        <el-button size="small" @click="load">刷新</el-button>
        <el-dropdown @command="createFromTemplate">
          <el-button size="small">从模板创建 ▾</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item v-for="t in TEMPLATES" :key="t.code" :command="t">{{ t.name }} · {{ THEMES.find((x) => x.value === t.theme)?.label }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button size="small" type="primary" @click="openCreate">新建大屏</el-button>
      </template>
    </PageHeaderBar>

    <div class="sm-body" v-loading="loading">
      <el-row :gutter="16">
        <el-col :span="7">
          <div class="sm-panel">
            <h3>大屏列表</h3>
            <div v-for="s in list" :key="s.code" class="sm-item" :class="{ active: current?.code === s.code }" @click="select(s.code)">
              <div class="sm-item-name">{{ s.name }}</div>
              <div class="sm-item-sub">{{ s.code }} · {{ THEMES.find((t) => t.value === s.theme)?.label || s.theme }} · {{ s.refreshMs }}ms</div>
            </div>
            <div v-if="!list.length" class="sm-empty">暂无大屏，点右上角新建</div>
          </div>
        </el-col>

        <el-col :span="17">
          <div v-if="!current" class="sm-panel sm-empty">请从左侧选择一个大屏</div>
          <div v-else class="sm-panel">
            <div class="sm-head">
              <div>
                <h3>{{ current.name }}</h3>
                <p>{{ current.title }} · {{ current.width }}×{{ current.height }}</p>
              </div>
              <div class="sm-actions">
                <el-button size="small" @click="preview">预览大屏</el-button>
                <el-button size="small" @click="openEdit">编辑配置</el-button>
                <el-button size="small" type="danger" plain @click="removeScreen">删除</el-button>
              </div>
            </div>
            <div class="sm-url">投屏地址：<code>{{ screenUrl }}</code></div>

            <div class="sm-section-head">
              <h4>组件布局（24 列栅格）</h4>
              <div>
                <el-button size="small" @click="openWidget()">添加组件</el-button>
                <el-button size="small" type="primary" @click="saveWidgets">保存组件</el-button>
              </div>
            </div>
            <el-table :data="widgetRows" size="small" border style="width: 100%">
              <el-table-column prop="sort" label="序" width="55" />
              <el-table-column prop="title" label="标题" min-width="120" />
              <el-table-column prop="type" label="类型" width="90" />
              <el-table-column prop="reportCode" label="报表" min-width="130" />
              <el-table-column label="位置(x,y,w,h)" width="150">
                <template #default="{ row }">{{ row.x }},{{ row.y }},{{ row.w }},{{ row.h }}</template>
              </el-table-column>
              <el-table-column label="操作" width="130">
                <template #default="{ row, $index }">
                  <el-button link type="primary" @click="openWidget(row, $index)">编辑</el-button>
                  <el-button link type="danger" @click="removeWidget($index)">移除</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </el-col>
      </el-row>
    </div>

    <el-dialog v-model="widgetDialog" :title="widgetIndex >= 0 ? '编辑组件' : '添加组件'" width="560px">
      <el-form label-width="90px" size="small">
        <el-form-item label="标题"><el-input v-model="widgetForm.title" /></el-form-item>
        <el-form-item label="类型">
          <el-select v-model="widgetForm.type" style="width:100%">
            <el-option v-for="t in TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="绑定报表">
          <el-select v-model="widgetForm.reportCode" filterable style="width:100%">
            <el-option v-for="r in reports" :key="r.code" :label="`${r.name} (${r.code})`" :value="r.code" />
          </el-select>
        </el-form-item>
        <el-form-item label="x / y"><el-input-number v-model="widgetForm.x" :min="0" :max="23" /><el-input-number v-model="widgetForm.y" :min="0" :max="40" style="margin-left:8px" /></el-form-item>
        <el-form-item label="w / h"><el-input-number v-model="widgetForm.w" :min="1" :max="24" /><el-input-number v-model="widgetForm.h" :min="1" :max="20" style="margin-left:8px" /></el-form-item>
        <el-form-item label="值字段"><el-input v-model="widgetForm.options.valueField" placeholder="kpi: value" /></el-form-item>
        <el-form-item label="X/Y 字段"><el-input v-model="widgetForm.options.xField" placeholder="图表类别列" /><el-input v-model="widgetForm.options.yField" placeholder="图表数值列" style="margin-top:6px" /></el-form-item>
        <el-form-item label="单位/颜色"><el-input v-model="widgetForm.options.unit" placeholder="如：人 / 条" /><el-input v-model="widgetForm.options.color" placeholder="如：#38bdf8" style="margin-top:6px" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button size="small" @click="widgetDialog = false">取消</el-button>
        <el-button size="small" type="primary" @click="commitWidget">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="editing" title="大屏配置" width="480px">
      <el-form label-width="90px" size="small">
        <el-form-item label="编码"><el-input v-model="screenForm.code" :disabled="editing" /></el-form-item>
        <el-form-item label="名称"><el-input v-model="screenForm.name" /></el-form-item>
        <el-form-item label="标题"><el-input v-model="screenForm.title" /></el-form-item>
        <el-form-item label="主题">
          <el-select v-model="screenForm.theme" style="width:100%">
            <el-option v-for="t in THEMES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="刷新(ms)"><el-input-number v-model="screenForm.refreshMs" :min="500" :max="60000" :step="500" /></el-form-item>
        <el-form-item label="状态">
          <el-switch v-model="screenForm.status" :active-value="1" :inactive-value="0" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button size="small" @click="editing = false">取消</el-button>
        <el-button size="small" type="primary" @click="saveScreen">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.screen-manage { padding: 0 0 24px; }
.sm-body { padding: 16px 20px; }
.sm-panel { background: var(--color-background-primary); border: 1px solid var(--color-border-tertiary); border-radius: 12px; padding: 16px; }
.sm-panel h3 { margin: 0 0 12px; font-size: 14px; font-weight: 500; }
.sm-panel h4 { margin: 0; font-size: 13px; font-weight: 500; }
.sm-item { padding: 10px 12px; border-radius: 8px; cursor: pointer; margin-bottom: 6px; border: 1px solid transparent; }
.sm-item:hover { background: var(--color-background-secondary); }
.sm-item.active { background: var(--color-background-info); border-color: var(--color-border-info); }
.sm-item-name { font-size: 13px; font-weight: 500; }
.sm-item-sub { font-size: 12px; color: var(--color-text-tertiary); margin-top: 2px; }
.sm-empty { color: var(--color-text-tertiary); font-size: 13px; text-align: center; padding: 40px 0; }
.sm-head { display: flex; justify-content: space-between; align-items: flex-start; }
.sm-head p { margin: 4px 0 0; font-size: 12px; color: var(--color-text-secondary); }
.sm-actions { display: flex; gap: 8px; }
.sm-url { font-size: 12px; color: var(--color-text-secondary); margin: 12px 0 16px; }
.sm-url code { background: var(--color-background-secondary); padding: 2px 6px; border-radius: 4px; }
.sm-section-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; padding-top: 12px; border-top: 1px solid var(--color-border-tertiary); }
.sm-section-head > div { display: flex; gap: 8px; }
</style>
