<template>
  <div class="message-center">
    <PageHeaderBar title="消息中心">
      <template #actions>
        <div class="header-actions">
          <el-button size="small" @click="markAllRead" :disabled="ns.unreadCount === 0">全部标记已读</el-button>
          <el-button size="small" @click="refresh">刷新</el-button>
        </div>
      </template>
    </PageHeaderBar>

    <div class="mc-body">
      <div class="tabs-bar">
        <button class="tab-btn" :class="{ active: activeTab === 'all' }" @click="activeTab = 'all'">全部 ({{ total }})</button>
        <button class="tab-btn" :class="{ active: activeTab === 'unread' }" @click="activeTab = 'unread'">未读 ({{ ns.unreadCount }})</button>
        <button class="tab-btn" :class="{ active: activeTab === 'pending' }" @click="activeTab = 'pending'">待回传 ({{ pendingCount }})</button>
      </div>

      <div class="filter-bar">
        <span class="filter-label">来源菜单</span>
        <button
          v-for="m in modules" :key="m.value"
          class="filter-chip" :class="{ active: moduleFilter === m.value }"
          @click="moduleFilter = m.value"
        >{{ m.label }}</button>
      </div>

      <div class="notification-list" v-loading="ns.loading">
        <div v-if="filteredList.length === 0" class="empty-state">
          <span class="empty-icon">📭</span>
          <p>暂无消息</p>
        </div>
        <div
          v-for="item in filteredList"
          :key="item.id"
          class="notification-item"
          :class="{ unread: !item.isRead }"
          @click="handleItemClick(item)"
        >
          <div class="notif-dot" v-if="!item.isRead" />
          <div class="notif-icon" :style="{ background: conf(item.type).color + '1f' }">
            <span>{{ conf(item.type).icon }}</span>
          </div>
          <div class="notif-body">
            <div class="notif-title">
              {{ item.title }}
              <span v-if="item.sourceModule" class="src-tag">{{ moduleLabel(item.sourceModule) }}</span>
            </div>
            <div class="notif-content" v-if="item.content">{{ item.content }}</div>
            <div class="notif-meta">
              <span class="notif-time">{{ formatTime(item.createdAt) }} · {{ conf(item.type).label }}</span>
              <span v-if="item.expectResult && !item.resultStatus" class="result-tag pending">待回传</span>
              <span v-else-if="item.resultStatus" class="result-tag" :class="item.resultStatus === 'success' ? 'ok' : 'fail'">
                {{ item.resultStatus === 'success' ? '已办结' : '已驳回' }}
              </span>
            </div>
            <div v-if="item.resultDetail" class="result-detail">结果：{{ item.resultDetail }}</div>
          </div>
          <div class="notif-actions" @click.stop>
            <el-button
              v-if="item.expectResult && !item.resultStatus"
              size="small" type="primary" plain
              @click="openResult(item)"
            >回传结果</el-button>
            <button class="notif-close" title="删除" @click.stop="deleteNotif(item)">✕</button>
          </div>
        </div>
        <div class="pagination-bar" v-if="total > pageSize">
          <el-pagination layout="prev, pager, next" :total="total" :page-size="pageSize" v-model:current-page="currentPage" background small />
        </div>
      </div>
    </div>

    <el-dialog v-model="resultDialog" title="回传业务结果" width="440px">
      <div v-if="resultTarget" class="result-dialog-body">
        <div class="result-target-title">{{ resultTarget.title }}</div>
        <div class="result-target-sub">来源：{{ moduleLabel(resultTarget.sourceModule || '') }} · 业务ID：{{ resultTarget.bizId || '—' }}</div>
        <el-form label-width="80px">
          <el-form-item label="处理结果">
            <el-radio-group v-model="resultForm.resultStatus">
              <el-radio label="success">办结 / 通过</el-radio>
              <el-radio label="fail">驳回 / 失败</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item label="结果说明">
            <el-input v-model="resultForm.resultDetail" type="textarea" :rows="3" placeholder="填写处理结果说明，将回传给提交人" />
          </el-form-item>
        </el-form>
      </div>
      <template #footer>
        <el-button size="small" @click="resultDialog = false">取消</el-button>
        <el-button size="small" type="primary" @click="submitResult">确认回传</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { confirmDelete } from '../composables/useConfirm';
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { useNotificationStore } from '../stores/notifications';
import { submitNotificationResult, type NotificationItem } from '../services/api';
import { SIDE_MENUS } from '../config';
import { PAGE_SIZE, formatDateTime } from '../utils/ui-defaults';

const router = useRouter();
const ns = useNotificationStore();

const currentPage = ref(1);
const pageSize = PAGE_SIZE;
const activeTab = ref('all');
const moduleFilter = ref('*');
const resultDialog = ref(false);
const resultTarget = ref<NotificationItem | null>(null);
const resultForm = ref({ resultStatus: 'success', resultDetail: '' });

function moduleLabel(code: string) {
  if (!code) return '系统';
  const m = SIDE_MENUS.find((x) => x.path === '/' + code || x.path.includes('/' + code));
  return m?.name || code;
}

const moduleOptions = computed(() => {
  const set = new Set<string>();
  ns.list.forEach((n) => { if (n.sourceModule) set.add(n.sourceModule); });
  return [...set];
});
const modules = computed(() => [
  { value: '*', label: '全部菜单' },
  ...moduleOptions.value.map((m) => ({ value: m, label: moduleLabel(m) })),
]);

const pendingCount = computed(() => ns.list.filter((n) => n.expectResult && !n.resultStatus).length);
const baseList = computed(() => {
  let base = ns.list;
  if (activeTab.value === 'unread') base = base.filter((n) => !n.isRead);
  else if (activeTab.value === 'pending') base = base.filter((n) => n.expectResult && !n.resultStatus);
  if (moduleFilter.value !== '*') base = base.filter((n) => n.sourceModule === moduleFilter.value);
  return base;
});
const total = computed(() => baseList.value.length);
const filteredList = computed(() => {
  const start = (currentPage.value - 1) * pageSize;
  return baseList.value.slice(start, start + pageSize);
});
watch([activeTab, moduleFilter], () => { currentPage.value = 1; });

function conf(type: string) { return ns.typeConf(type); }
function formatTime(dateStr: string) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T'));
  if (isNaN(d.getTime())) return dateStr;
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + '分钟前';
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + '小时前';
  if (diff < 172_800_000) return '昨天 ' + formatDateTime(d).slice(11, 16);
  return formatDateTime(d).slice(0, 16);
}

async function refresh() { await ns.load(); }
async function markAllRead() { await ns.markAllRead(); ElMessage.success('全部标记为已读'); }

function openResult(item: NotificationItem) {
  resultTarget.value = item;
  resultForm.value = { resultStatus: 'success', resultDetail: '' };
  resultDialog.value = true;
}

async function submitResult() {
  if (!resultTarget.value) return;
  try {
    await submitNotificationResult({
      notificationId: resultTarget.value.id,
      bizId: resultTarget.value.bizId || undefined,
      resultStatus: resultForm.value.resultStatus,
      resultDetail: resultForm.value.resultDetail,
    });
    ElMessage.success('结果已回传');
    resultDialog.value = false;
    await ns.load();
  } catch (e: any) { ElMessage.error(e?.response?.data?.message || '回传失败'); }
}

async function handleItemClick(item: NotificationItem) {
  if (!item.isRead) await ns.markRead(item.id);
  if (item.link) {
    const sep = item.link.includes('?') ? '&' : '?';
    router.push(item.link + sep + 'fromNotification=1');
  }
}

async function deleteNotif(item: NotificationItem) {
  try {
    if (!(await confirmDelete(item.title || '这条消息', '删除消息'))) return;
    await ns.remove(item.id);
  } catch { /* 取消 */ }
}

onMounted(() => ns.startPolling());
</script>

<style scoped>
.message-center { min-height: 100%; display: flex; flex-direction: column; }
.mc-body { width: 100%; max-width: 860px; margin: 0 auto; padding: 24px; flex: 1; }
.header-actions { display: flex; gap: 8px; }
.tabs-bar { display: flex; margin-bottom: 12px; background: #f5f7fa; border-radius: 8px; overflow: hidden; }
.tab-btn { flex: 1; padding: 10px; border: none; background: transparent; cursor: pointer; font-size: 14px; color: #666; transition: all 0.3s; font-family: inherit; }
.tab-btn.active { background: #fff; color: #667eea; font-weight: 600; box-shadow: 0 2px 8px rgba(102,126,234,0.15); }
.filter-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
.filter-label { font-size: 13px; color: #909399; }
.filter-chip { padding: 4px 12px; border: 1px solid #dcdfe6; border-radius: 14px; background: #fff; color: #606266; font-size: 12px; cursor: pointer; font-family: inherit; }
.filter-chip.active { border-color: #667eea; color: #667eea; background: #f0f4ff; }
.notification-list { background: #fff; border-radius: 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); min-height: 200px; }
.empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 60px 20px; color: #999; }
.empty-icon { font-size: 48px; margin-bottom: 12px; }
.notification-item { display: flex; align-items: flex-start; gap: 12px; padding: 16px 20px; border-bottom: 1px solid #f0f2f5; cursor: pointer; transition: background 0.2s; position: relative; }
.notification-item:hover { background: #f8f9fb; }
.notification-item.unread { background: #f0f4ff; }
.notif-dot { position: absolute; left: 10px; top: 22px; width: 6px; height: 6px; border-radius: 50%; background: #667eea; }
.notif-icon { width: 36px; height: 36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0; margin-left: 6px; }
.notif-body { flex: 1; min-width: 0; }
.notif-title { font-size: 14px; font-weight: 500; color: #1a1a2e; margin-bottom: 4px; }
.src-tag { font-size: 11px; font-weight: 400; color: #667eea; background: #f0f4ff; padding: 1px 6px; border-radius: 4px; margin-left: 6px; }
.notif-content { font-size: 13px; color: #666; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.notif-meta { display: flex; align-items: center; gap: 10px; margin-top: 6px; }
.notif-time { font-size: 12px; color: #bbb; }
.result-tag { font-size: 11px; padding: 1px 7px; border-radius: 10px; }
.result-tag.pending { color: #e6a23c; background: #fdf6ec; }
.result-tag.ok { color: #16a34a; background: #f0f9eb; }
.result-tag.fail { color: #f44336; background: #fef0f0; }
.result-detail { font-size: 12px; color: #67c23a; margin-top: 4px; }
.notif-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.notif-close { background: none; border: none; color: #ccc; cursor: pointer; font-size: 14px; padding: 4px; opacity: 0; transition: opacity 0.2s; }
.notification-item:hover .notif-close { opacity: 1; }
.notif-close:hover { color: #f44336; }
.pagination-bar { display: flex; justify-content: center; padding: 16px; }
.result-dialog-body { padding: 4px 0; }
.result-target-title { font-size: 14px; color: #1a1a2e; font-weight: 500; }
.result-target-sub { font-size: 12px; color: #909399; margin: 6px 0 16px; }
</style>
