<template>
  <div class="page">
    <PageHeaderBar title="AI 运维" />

    <el-tabs v-model="tab">
      <!-- 适配器状态 -->
      <el-tab-pane label="适配器状态" name="status">
        <el-alert v-if="status?.placeholders?.length" type="warning" :closable="false" show-icon style="margin-bottom:12px" :title="status.placeholders.join('；')" />
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="缓存">{{ status?.cache || '-' }}</el-descriptions-item>
          <el-descriptions-item label="事件总线">{{ status?.eventBus || '-' }}</el-descriptions-item>
          <el-descriptions-item label="AI 引擎">{{ status?.llm || '-' }}</el-descriptions-item>
          <el-descriptions-item label="链路追踪">{{ status?.tracer || '-' }}</el-descriptions-item>
          <el-descriptions-item label="熔断器数">{{ status?.circuitCount ?? 0 }}</el-descriptions-item>
          <el-descriptions-item label="缓存键数">{{ cacheStats?.size ?? 0 }}</el-descriptions-item>
        </el-descriptions>
        <div class="section-title">熔断器</div>
        <el-table :data="circuit" size="small" border>
          <el-table-column prop="key" label="服务" min-width="160" />
          <el-table-column prop="failures" label="失败数" width="100" />
          <el-table-column prop="state" label="状态" width="110"><template #default="{ row }"><el-tag size="small" :type="row.state === 'open' ? 'danger' : row.state === 'half-open' ? 'warning' : 'success'">{{ row.state }}</el-tag></template></el-table-column>
          <el-table-column prop="openedUntil" label="冷却至" width="170" />
        </el-table>
        <el-empty v-if="!circuit.length" description="暂无熔断记录" :image-size="50" />
        <div class="section-title">特性开关</div>
        <el-table :data="flags" size="small" border>
          <el-table-column prop="key" label="开关" min-width="200" />
          <el-table-column prop="enabled" label="状态" width="100"><template #default="{ row }"><el-tag size="small" :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? '开' : '关' }}</el-tag></template></el-table-column>
        </el-table>
        <el-empty v-if="!flags.length" description="暂无特性开关（在配置中心 category=feature 添加）" :image-size="50" />
      </el-tab-pane>

      <!-- 可观测 -->
      <el-tab-pane label="可观测" name="observe">
        <div class="section-title">链路 Span</div>
        <el-table :data="traces" size="small" border max-height="260">
          <el-table-column prop="name" label="名称" width="130" />
          <el-table-column prop="traceId" label="TraceID" min-width="200" />
          <el-table-column prop="durationMs" label="耗时ms" width="100" />
          <el-table-column prop="startAt" label="开始" width="170" />
        </el-table>
        <div class="section-title">结构化日志（安全告警）</div>
        <el-table :data="logs" size="small" border max-height="300">
          <el-table-column prop="time" label="时间" width="170" />
          <el-table-column prop="level" label="级别" width="90"><template #default="{ row }"><el-tag size="small" :type="row.level === 'HIGH' ? 'danger' : 'warning'">{{ row.level }}</el-tag></template></el-table-column>
          <el-table-column prop="type" label="类型" width="150" />
          <el-table-column prop="username" label="用户" width="110" />
          <el-table-column prop="detail" label="详情" min-width="220" />
        </el-table>
        <div class="section-title">UEBA 风控告警</div>
        <el-table :data="ueba" size="small" border>
          <el-table-column prop="username" label="用户" width="120" />
          <el-table-column prop="action" label="行为" width="130" />
          <el-table-column prop="count" label="次数" width="90" />
          <el-table-column prop="level" label="级别" width="90"><template #default="{ row }"><el-tag size="small" :type="row.level === 'HIGH' ? 'danger' : row.level === 'MEDIUM' ? 'warning' : 'info'">{{ row.level }}</el-tag></template></el-table-column>
          <el-table-column prop="suggestion" label="建议" min-width="240" />
        </el-table>
        <el-empty v-if="!ueba.length" description="近 1 小时无异常" :image-size="50" />
      </el-tab-pane>

      <!-- AI 助手 -->
      <el-tab-pane label="AI 助手" name="ai">
        <el-alert v-if="status?.llm === 'demo'" type="info" :closable="false" show-icon style="margin-bottom:12px" title="当前为演示模式，配置 LLM_API_URL / LLM_API_KEY 后自动接入真实大模型" />
        <div class="chat-box">
          <div v-for="(m, i) in messages" :key="i" class="chat-msg" :class="m.role === 'user' ? 'mine' : 'ai'">
            <div class="chat-role">{{ m.role === 'user' ? '我' : 'AI' }}</div>
            <div class="chat-content">{{ m.content }}</div>
          </div>
        </div>
        <div class="chat-input">
          <el-input v-model="question" placeholder="输入问题，回车发送" @keyup.enter="send" />
          <el-button type="primary" @click="send" :loading="sending">发送</el-button>
        </div>
        <div class="section-title">工具（无需大模型即可用）</div>
        <el-space wrap>
          <el-button size="small" @click="ragSearch">RAG 知识检索：请假</el-button>
          <el-button size="small" @click="nlQuery">自然语言查数：登录次数</el-button>
          <el-button size="small" @click="runInspect">智能日志巡检</el-button>
        </el-space>
        <div v-if="toolResult" class="result-box"><pre>{{ JSON.stringify(toolResult, null, 2) }}</pre></div>
      </el-tab-pane>

      <!-- 根因归因 -->
      <el-tab-pane label="根因归因" name="rootCause">
        <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
          title="输入症状，结合近段时间日志与安全自检结果进行根因归因分析" />
        <el-form :inline="true" size="small">
          <el-form-item label="症状描述">
            <el-input v-model="symptom" type="textarea" :rows="2" placeholder="如：接口 500 突增" style="width:320px" />
          </el-form-item>
          <el-form-item label="窗口(分钟)">
            <el-input-number v-model="windowMinutes" :min="1" :max="1440" size="small" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="diagnoseLoading" @click="diagnose">开始诊断</el-button>
          </el-form-item>
        </el-form>
        <div v-if="diagnosis" class="result-box">
          <div class="section-title">分析结论</div>
          <div class="summary">{{ diagnosis.summary }}</div>
          <div v-if="diagnosis.llmInsight" class="summary" style="margin-top:8px">LLM 补充：{{ diagnosis.llmInsight }}</div>
          <div class="section-title">疑似根因</div>
          <el-table :data="diagnosis.causes || []" size="small" border>
            <el-table-column prop="type" label="类型" min-width="140" />
            <el-table-column label="置信度" width="180">
              <template #default="{ row }">
                <el-progress :percentage="Math.round((row.confidence || 0) * 100)" :stroke-width="12" />
              </template>
            </el-table-column>
            <el-table-column label="证据" min-width="220">
              <template #default="{ row }">
                <div v-for="(e, i) in row.evidence || []" :key="i">{{ e }}</div>
              </template>
            </el-table-column>
            <el-table-column prop="suggestion" label="建议" min-width="220" />
          </el-table>
          <el-empty v-if="!(diagnosis.causes || []).length" description="未发现明显根因" :image-size="50" />
          <el-collapse style="margin-top:12px">
            <el-collapse-item :title="`相关日志（${(diagnosis.relatedLogs || []).length}）`" name="logs">
              <div v-for="(l, i) in diagnosis.relatedLogs || []" :key="i" class="log-line">{{ typeof l === 'string' ? l : JSON.stringify(l) }}</div>
              <el-empty v-if="!(diagnosis.relatedLogs || []).length" description="无相关日志" :image-size="40" />
            </el-collapse-item>
            <el-collapse-item :title="`自检结果（${(diagnosis.checkResults || []).length}）`" name="checks">
              <div v-for="(c, i) in diagnosis.checkResults || []" :key="i" class="log-line">{{ typeof c === 'string' ? c : JSON.stringify(c) }}</div>
              <el-empty v-if="!(diagnosis.checkResults || []).length" description="无自检结果" :image-size="40" />
            </el-collapse-item>
          </el-collapse>
        </div>
        <el-empty v-else description="请输入症状后点击「开始诊断」" :image-size="60" />
      </el-tab-pane>

      <!-- 趋势 -->
      <el-tab-pane label="趋势" name="trend">
        <el-alert type="info" :closable="false" show-icon style="margin-bottom:12px"
          title="每 10 秒采样一次，保留最近 60 个点（缓存键数、熔断数）" />
        <div class="trend-row">
          <div class="trend-chart">
            <div class="chart-title">缓存键数 <span class="chart-current">{{ currentCache }}</span></div>
            <svg viewBox="0 0 560 160" preserveAspectRatio="none" class="chart-svg">
              <line x1="40" y1="10" x2="40" y2="140" stroke="#dcdfe6" />
              <line x1="40" y1="140" x2="550" y2="140" stroke="#dcdfe6" />
              <text x="8" y="20" class="axis-text">高</text>
              <text x="8" y="142" class="axis-text">0</text>
              <text x="40" y="156" class="axis-text">-60点</text>
              <text x="500" y="156" class="axis-text">现在</text>
              <polyline :points="cacheLinePoints" fill="none" stroke="#409eff" stroke-width="2" />
            </svg>
          </div>
          <div class="trend-chart">
            <div class="chart-title">熔断数（open） <span class="chart-current">{{ currentOpen }}</span></div>
            <svg viewBox="0 0 560 160" preserveAspectRatio="none" class="chart-svg">
              <line x1="40" y1="10" x2="40" y2="140" stroke="#dcdfe6" />
              <line x1="40" y1="140" x2="550" y2="140" stroke="#dcdfe6" />
              <text x="8" y="20" class="axis-text">高</text>
              <text x="8" y="142" class="axis-text">0</text>
              <text x="40" y="156" class="axis-text">-60点</text>
              <text x="500" y="156" class="axis-text">现在</text>
              <polyline :points="circuitLinePoints" fill="none" stroke="#f56c6c" stroke-width="2" />
            </svg>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup lang="ts">
import PageHeaderBar from '../components/PageHeaderBar.vue';
import { ref, computed, onMounted, onUnmounted } from 'vue';
import { ElMessage } from 'element-plus';
import { opsApi, capabilitiesApi, getSecurityChecks } from '../services/api';
import { useRequest } from '../composables/useRequest';

const tab = ref('status');
const status = ref<any>(null);
const cacheStats = ref<any>(null);
const circuit = ref<any[]>([]);
const flags = ref<any[]>([]);
const traces = ref<any[]>([]);
const logs = ref<any[]>([]);
const ueba = ref<any[]>([]);
const messages = ref<any[]>([{ role: 'ai', content: '你好，我是底座 AI 助手。配置大模型后可以帮你分析数据、解释接口、巡检日志。' }]);
const question = ref('');
const sending = ref(false);
const toolResult = ref<any>(null);

// ===== 根因归因 =====
const { loading: diagnoseLoading, run: doDiagnose } = useRequest();
const symptom = ref('');
const windowMinutes = ref(60);
const diagnosis = ref<any>(null);

async function diagnose() {
  const s = symptom.value.trim();
  if (!s) { ElMessage.warning('请输入症状描述'); return; }
  let checkResults: any[] = [];
  try {
    const r = await getSecurityChecks();
    checkResults = Array.isArray(r?.data) ? r.data : [];
  } catch { checkResults = []; }
  const res = await doDiagnose(() =>
    capabilitiesApi.diagnoseRootCause({ symptom: s, windowMinutes: windowMinutes.value, checkResults })
  );
  if (res) diagnosis.value = res.data || null;
}

// ===== 缓存 / 熔断趋势（零依赖原生 SVG）=====
const MAX_TREND_POINTS = 60;
const cachePoints = ref<number[]>([]);
const openPoints = ref<number[]>([]);
let trendTimer: number | undefined;

const currentCache = computed(() => cachePoints.value.length ? cachePoints.value[cachePoints.value.length - 1] : 0);
const currentOpen = computed(() => openPoints.value.length ? openPoints.value[openPoints.value.length - 1] : 0);

function buildPoints(values: number[]): string {
  if (!values.length) return '';
  const left = 40, top = 10, width = 510, height = 130;
  const max = Math.max(...values, 1);
  if (values.length === 1) {
    const y = top + height - (values[0] / max) * height;
    return `${left + width},${y.toFixed(1)} ${left + width},${y.toFixed(1)}`;
  }
  return values.map((v, i) => {
    const x = left + (i / (values.length - 1)) * width;
    const y = top + height - (v / max) * height;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}
const cacheLinePoints = computed(() => buildPoints(cachePoints.value));
const circuitLinePoints = computed(() => buildPoints(openPoints.value));

async function sampleTrend() {
  try {
    const [cs, ci] = await Promise.all([opsApi.cacheStats(), opsApi.circuit()]);
    const size = Number(cs?.data?.size ?? 0);
    const list = Array.isArray(ci?.data) ? ci.data : [];
    const open = list.filter((x: any) => x?.state === 'open').length;
    cachePoints.value.push(size);
    openPoints.value.push(open);
    if (cachePoints.value.length > MAX_TREND_POINTS) cachePoints.value.shift();
    if (openPoints.value.length > MAX_TREND_POINTS) openPoints.value.shift();
  } catch { /* 采样失败静默跳过 */ }
}
function startTrendSampling() {
  sampleTrend();
  trendTimer = window.setInterval(sampleTrend, 10000);
}
onMounted(startTrendSampling);
onUnmounted(() => { if (trendTimer) window.clearInterval(trendTimer); });

async function load() {
  try {
    const [s, cs, ci, f, tr, lg, u] = await Promise.all([
      opsApi.status(), opsApi.cacheStats(), opsApi.circuit(), opsApi.featureFlags(),
      opsApi.traces(), opsApi.logs('security-alert.log', 30), opsApi.ueba(),
    ]);
    status.value = s.data; cacheStats.value = cs.data; circuit.value = ci.data || [];
    flags.value = f.data || []; traces.value = tr.data || []; logs.value = lg.data || []; ueba.value = u.data || [];
  } catch { ElMessage.error('加载失败'); }
}
async function send() {
  const q = question.value.trim();
  if (!q || sending.value) return;
  messages.value.push({ role: 'user', content: q }); question.value = ''; sending.value = true;
  try { const r = await opsApi.chat(messages.value.slice(-10)); messages.value.push({ role: 'ai', content: r.data.content }); }
  catch (e: any) { messages.value.push({ role: 'ai', content: '服务不可用：' + (e?.response?.data?.message || e.message) }); }
  finally { sending.value = false; }
}
async function ragSearch() { try { toolResult.value = (await opsApi.rag('请假')).data; } catch (e: any) { ElMessage.error(e?.message || '失败'); } }
async function nlQuery() { try { toolResult.value = (await opsApi.nl2sql('登录次数')).data; } catch (e: any) { ElMessage.error(e?.message || '失败'); } }
async function runInspect() { try { toolResult.value = (await opsApi.inspect()).data; } catch (e: any) { ElMessage.error(e?.message || '失败'); } }
onMounted(load);
</script>

<style scoped>
.page { padding: 4px; }
.section-title { font-weight: 600; margin: 18px 0 8px; color: var(--el-text-color-primary); }
.result-box { margin-top: 12px; padding: 12px; background: var(--el-fill-color-light); border-radius: 6px; font-size: 12px; max-height: 320px; overflow: auto; }
.chat-box { height: 340px; overflow-y: auto; padding: 12px; background: var(--el-fill-color-lighter); border-radius: 8px; margin-bottom: 12px; }
.chat-msg { display: flex; gap: 10px; margin-bottom: 12px; }
.chat-msg.mine { flex-direction: row-reverse; }
.chat-role { width: 32px; height: 32px; border-radius: 50%; background: #185fa5; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 12px; flex-shrink: 0; }
.chat-msg.mine .chat-role { background: #144c86; }
.chat-content { max-width: 72%; padding: 8px 12px; background: #fff; border-radius: 8px; font-size: 13px; line-height: 1.6; color: #303133; }
.chat-input { display: flex; gap: 10px; }
.summary { font-size: 13px; line-height: 1.7; color: var(--el-text-color-primary); }
.log-line { font-size: 12px; padding: 4px 8px; border-bottom: 1px solid var(--el-border-color-lighter); word-break: break-all; color: var(--el-text-color-regular); }
.trend-row { display: flex; gap: 16px; flex-wrap: wrap; }
.trend-chart { flex: 1 1 480px; min-width: 320px; background: var(--el-fill-color-lighter); border-radius: 8px; padding: 12px; }
.chart-title { font-weight: 600; font-size: 13px; margin-bottom: 8px; color: var(--el-text-color-primary); }
.chart-current { color: #409eff; margin-left: 8px; }
.chart-svg { width: 100%; height: 160px; display: block; }
.axis-text { font-size: 10px; fill: #909399; }
</style>
