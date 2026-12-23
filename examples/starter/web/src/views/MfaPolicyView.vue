<template>
  <div class="mf-page">
    <PageHeaderBar title="双因素强制策略">
      <template #actions>
        <div class="mf-actions">
          <el-button size="small" :loading="loading" @click="load">刷新</el-button>
          <el-button v-if="isAdmin" size="small" type="primary" @click="savePolicy">保存策略</el-button>
        </div>
      </template>
    </PageHeaderBar>
    <div class="mf-body">
      <div class="mf-tip">等保三级身份鉴别要求：可强制指定角色启用 TOTP 双因素。策略存配置中心（security.mfaPolicy），当前用户绑定状态实时读取。</div>

      <el-card shadow="hover" class="mf-card">
        <template #header><span>⚙ 强制策略配置</span></template>
        <el-form :model="policy" label-width="140px" size="small">
          <el-form-item label="强制双因素">
            <el-switch v-model="policy.enabled" :active-value="1" :inactive-value="0" />
            <span class="mf-hint">开启后，命中角色的用户未绑定 TOTP 将被要求绑定</span>
          </el-form-item>
          <el-form-item label="强制角色">
            <el-select v-model="policy.roles" multiple style="width:100%" placeholder="留空表示全体用户">
              <el-option label="管理员 admin" value="admin" /><el-option label="普通用户 user" value="user" />
            </el-select>
          </el-form-item>
          <el-form-item label="宽限期(天)">
            <el-input-number v-model="policy.graceDays" :min="0" :max="90" />
          </el-form-item>
          <el-form-item label="敏感操作复核">
            <el-switch v-model="policy.reauthSensitive" :active-value="1" :inactive-value="0" />
            <span class="mf-hint">备份恢复/权限变更等敏感操作需再次验证 TOTP</span>
          </el-form-item>
        </el-form>
      </el-card>

      <el-card shadow="hover" class="mf-card">
        <template #header><span>🔐 当前账号 TOTP 状态</span><el-tag :type="totp?.enabled ? 'success' : 'warning'" size="small">{{ totp?.enabled ? '已绑定' : '未绑定' }}</el-tag></template>
        <div class="mf-kv"><span>用户名</span><b>{{ totp?.username || '—' }}</b></div>
        <div class="mf-kv"><span>绑定时间</span><b>{{ totp?.enabledAt || '—' }}</b></div>
        <div class="mf-hint">TOTP 绑定/解绑在「安全设置」页操作；本页仅查看状态与配置强制策略。</div>
      </el-card>
    </div>
  </div>
</template>
<script setup lang="ts">
import { ref, reactive, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { getTotpStatus, getConfigs, saveConfig, createConfig } from '../services/api';
import { useUserStore } from '../stores/user';

// 策略写入走配置中心（adminOnly）；非管理员只读
const isAdmin = computed(() => useUserStore().isAdmin);

const loading = ref(false);
const totp = ref<any>(null);
const policy = reactive<any>({ enabled: 0, roles: [], graceDays: 7, reauthSensitive: 1 });
const KEY = 'security.mfaPolicy';

async function load() {
  loading.value = true;
  try { totp.value = (await getTotpStatus() as any)?.data || {}; } catch { /* ignore */ }
  try {
    const r: any = await getConfigs('security');
    const rows = Array.isArray(r?.data) ? r.data : [];
    const hit = rows.find((c: any) => c.configKey === KEY);
    if (hit) Object.assign(policy, JSON.parse(hit.configValue || '{}'));
  } catch { /* 配置不存在，用默认 */ }
  finally { loading.value = false; }
}
async function savePolicy() {
  const value = JSON.stringify({ ...policy });
  try {
    const r: any = await getConfigs('security');
    const rows = Array.isArray(r?.data) ? r.data : [];
    const exists = rows.some((c: any) => c.configKey === KEY);
    if (exists) await saveConfig(KEY, { configValue: value, description: '双因素强制策略' });
    else await createConfig({ configKey: KEY, configValue: value, category: 'security', description: '双因素强制策略' });
    ElMessage.success('策略已保存');
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '保存失败'); }
}
onMounted(load);
</script>
<style scoped>
.mf-page { min-height: 100%; }
.mf-actions { display: flex; gap: 8px; }
.mf-body { padding: 20px 24px; max-width: 860px; }
.mf-tip { font-size: 13px; color: #606266; background: #f4f4f5; padding: 11px 16px; border-radius: 8px; margin-bottom: 16px; line-height: 1.7; }
.mf-card { margin-bottom: 16px; }
.mf-card :deep(.el-card__header) { font-weight: 600; color: #475569; }
.mf-hint { color: #909399; font-size: 12px; margin-left: 12px; }
.mf-kv { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #eef1f6; font-size: 13px; }
.mf-kv span { color: #909399; }
</style>
