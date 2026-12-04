<template>
  <div class="rules-page">
    <PageHeaderBar title="通知规则">
      <template #actions>
        <div class="header-actions">
          <el-button size="small" @click="load">刷新</el-button>
          <el-button size="small" type="primary" @click="openCreate">新建规则</el-button>
        </div>
      </template>
    </PageHeaderBar>

    <div class="rules-body">
      <div class="rules-tip">
        规则决定哪些菜单的业务动作会回传到消息中心。审计模块通配 <code>*</code> 覆盖全部菜单；
        <code>role:admin</code> 表示发给管理员角色；开启「需结果回传」后，业务模块可调用结果回传接口闭环。
      </div>
      <el-table :data="rows" v-loading="loading" size="small" border stripe>
        <el-table-column prop="code" label="编码" width="150" />
        <el-table-column prop="name" label="名称" min-width="150" />
        <el-table-column label="触发条件" width="180">
          <template #default="{ row }">
            <span class="code-tag">{{ row.module }}</span> / <span class="code-tag">{{ row.action }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="recipients" label="接收人" width="150" />
        <el-table-column prop="channels" label="通道" width="110" />
        <el-table-column label="结果回传" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="row.needResult ? 'warning' : 'info'" size="small">{{ row.needResult ? '需要' : '不需要' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="80" align="center">
          <template #default="{ row }">
            <el-tag :type="row.status ? 'success' : 'danger'" size="small">{{ row.status ? '启用' : '停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="150" align="center">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button size="small" link type="danger" @click="remove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="dialog" :title="editing ? '编辑规则' : '新建规则'" width="640px">
      <el-form :model="form" label-width="100px" size="small">
        <el-form-item label="编码" required><el-input v-model="form.code" :disabled="editing" placeholder="如 announcement_publish" /></el-form-item>
        <el-form-item label="名称" required><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="审计模块">
          <el-input v-model="form.module" placeholder="* 通配全部菜单，或 announcement / approval 等" />
        </el-form-item>
        <el-form-item label="审计动作">
          <el-input v-model="form.action" placeholder="* 通配，或 create / update / delete / approve" />
        </el-form-item>
        <el-form-item label="接收人">
          <el-input v-model="form.recipients" placeholder="逗号分隔：* / role:admin / 用户名" />
        </el-form-item>
        <el-form-item label="发送通道">
          <el-checkbox-group v-model="channelList">
            <el-checkbox label="inapp">站内信</el-checkbox>
            <el-checkbox label="email">邮件</el-checkbox>
            <el-checkbox label="sms">短信</el-checkbox>
            <el-checkbox label="wechat">微信</el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item label="通知类型">
          <el-select v-model="form.type" style="width: 100%">
            <el-option v-for="(v, k) in NOTIFICATION_TYPES" :key="k" :label="v.label" :value="k" />
          </el-select>
        </el-form-item>
        <el-form-item label="标题模板"><el-input v-model="form.titleTemplate" placeholder="{name} / {module} / {target} / {operator}" /></el-form-item>
        <el-form-item label="内容模板"><el-input v-model="form.contentTemplate" type="textarea" :rows="2" /></el-form-item>
        <el-form-item label="跳转路由"><el-input v-model="form.link" placeholder="如 /messages" /></el-form-item>
        <el-form-item label="需结果回传">
          <el-switch v-model="form.needResult" :active-value="1" :inactive-value="0" />
        </el-form-item>
        <el-form-item label="状态">
          <el-switch v-model="form.status" :active-value="1" :inactive-value="0" />
        </el-form-item>
        <el-form-item label="排序"><el-input-number v-model="form.sort" :min="0" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button size="small" @click="dialog = false">取消</el-button>
        <el-button size="small" type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { confirmDelete } from '../composables/useConfirm';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import {
  getNotificationRules, createNotificationRule, updateNotificationRule, deleteNotificationRule,
  type NotificationRule,
} from '../services/api';
import { NOTIFICATION_TYPES } from '../config';

const rows = ref<NotificationRule[]>([]);
const loading = ref(false);
const dialog = ref(false);
const editing = ref(false);
const channelList = ref<string[]>(['inapp']);
const form = ref<any>(emptyForm());

function emptyForm() {
  return {
    id: 0, code: '', name: '', module: '*', action: '*', recipients: '*',
    channels: 'inapp', type: 'system', titleTemplate: '{name}', contentTemplate: '',
    link: '', needResult: 0, status: 1, sort: 0,
  };
}

const channelsStr = computed(() => channelList.value.join(','));

async function load() {
  loading.value = true;
  try { rows.value = (await getNotificationRules()).data || []; }
  catch { ElMessage.error('加载规则失败'); }
  finally { loading.value = false; }
}

function openCreate() {
  editing.value = false;
  form.value = emptyForm();
  channelList.value = ['inapp'];
  dialog.value = true;
}
function openEdit(row: NotificationRule) {
  editing.value = true;
  form.value = { ...row };
  channelList.value = String(row.channels || 'inapp').split(',').filter(Boolean);
  dialog.value = true;
}

async function save() {
  if (!form.value.code || !form.value.name) { ElMessage.warning('编码和名称必填'); return; }
  const payload = { ...form.value, channels: channelsStr.value };
  try {
    if (editing.value) await updateNotificationRule(form.value.id, payload);
    else await createNotificationRule(payload);
    ElMessage.success('已保存');
    dialog.value = false;
    await load();
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '保存失败'); }
}

async function remove(row: NotificationRule) {
  try {
    if (!(await confirmDelete(row.name, '删除规则'))) return;
    await deleteNotificationRule(row.id);
    ElMessage.success('已删除');
    await load();
  } catch { /* 取消 */ }
}

onMounted(load);
</script>

<style scoped>
.rules-page { min-height: 100%; }
.rules-body { padding: 20px 24px; }
.rules-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.rules-tip code { background: #e6e6e6; padding: 1px 5px; border-radius: 3px; font-family: monospace; }
.code-tag { font-family: monospace; color: #667eea; background: #f0f4ff; padding: 1px 5px; border-radius: 3px; }
.header-actions { display: flex; gap: 8px; }
</style>
