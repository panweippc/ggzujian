<script setup lang="ts">
/**
 * 大屏通用组件：按 widget.type 渲染 kpi / line / bar / pie / table。
 * 数据来自首屏聚合的 { columns, rows }，字段映射由 widget.options 指定。
 * 配色从 .screen-root 的 CSS 变量读取，三套主题自动适配。
 * map 类型一期不实现，显示占位提示（合规底图留到二期）。
 */
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import * as echarts from 'echarts';

const props = defineProps<{
  widget: any;
  data: any;
  theme?: string;
}>();

const chartEl = ref<HTMLElement>();
const displayValue = ref('0');
let chart: echarts.ECharts | null = null;
let kpiAnim: number | null = null;

const type = computed(() => props.widget?.type || 'kpi');
const options = computed(() => {
  const o = props.widget?.options;
  return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
});
const source = computed(() => props.data);
const rows = computed<any[]>(() => source.value?.rows || []);
const columns = computed<string[]>(() => source.value?.columns || []);
const hasError = computed(() => !!source.value?.error);

/** 从大屏根节点取主题色，保证图表配色跟随 data-theme */
function themeVar(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const root = document.querySelector('.screen-root') as HTMLElement | null;
  const v = getComputedStyle(root || document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
const COLORS = computed(() => {
  const a = themeVar('--scr-accent', '#38bdf8');
  const b = themeVar('--scr-accent-2', '#a78bfa');
  const good = themeVar('--scr-good', '#34d399');
  const warn = themeVar('--scr-warn', '#fbbf24');
  const bad = themeVar('--scr-bad', '#f87171');
  return [a, b, good, warn, bad, '#22d3ee', '#818cf8', '#fb923c'];
});
const isLight = computed(() => props.theme === 'light-business');
const axisColor = computed(() => isLight.value ? '#64748b' : '#8ba8c8');
const splitColor = computed(() => isLight.value ? 'rgba(37,99,235,.12)' : 'rgba(56,189,248,.10)');
const tipBg = computed(() => isLight.value ? 'rgba(255,255,255,.96)' : 'rgba(8,24,46,.94)');

function pickField(preferred: string, fallbackIndex = 0): string {
  const cols = columns.value;
  if (!cols.length) return preferred;
  if (preferred && cols.includes(preferred)) return preferred;
  return cols[Math.min(fallbackIndex, cols.length - 1)] || preferred;
}

const kpiRaw = computed(() => {
  const r = rows.value[0];
  if (!r) return null;
  const field = pickField(String(options.value.valueField || 'value'));
  return { value: r[field], field };
});
const kpiNumber = computed(() => {
  const raw = kpiRaw.value?.value;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
});
const kpiText = computed(() => {
  const n = kpiNumber.value;
  if (n === null) return String(kpiRaw.value?.value ?? '--');
  const decimals = Number(options.value.decimals ?? 0);
  return n.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
});

/** 数字滚动：从当前显示值缓动到目标值 */
function animateKpi(target: number) {
  if (kpiAnim !== null) cancelAnimationFrame(kpiAnim);
  const decimals = Number(options.value.decimals ?? 0);
  const from = Number(String(displayValue.value).replace(/,/g, '')) || 0;
  const dur = 700;
  const t0 = performance.now();
  const tick = (now: number) => {
    const p = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    const v = from + (target - from) * eased;
    displayValue.value = v.toLocaleString('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    if (p < 1) kpiAnim = requestAnimationFrame(tick);
    else kpiAnim = null;
  };
  kpiAnim = requestAnimationFrame(tick);
}
watch(kpiNumber, (n) => { if (n !== null) animateKpi(n); }, { immediate: true });
onBeforeUnmount(() => { if (kpiAnim !== null) cancelAnimationFrame(kpiAnim); });

const trend = computed(() => {
  const t = options.value.trend;
  if (t === undefined || t === null || t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return { text: `${n >= 0 ? '▲' : '▼'} ${Math.abs(n).toFixed(1)}%`, down: n < 0 };
});

/** ECharts 渐变色：同色由亮到透明 */
function grad(color: string, from = 0.55, to = 0.04) {
  return new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: color + hexAlpha(from) },
    { offset: 1, color: color + hexAlpha(to) }
  ]);
}
function hexAlpha(a: number) { return Math.round(a * 255).toString(16).padStart(2, '0'); }

function buildOption(): any {
  const base = {
    backgroundColor: 'transparent',
    animationDuration: 700,
    animationEasing: 'cubicOut',
    textStyle: { color: axisColor.value, fontFamily: 'Inter, PingFang SC, Microsoft YaHei, sans-serif' },
    tooltip: {
      trigger: 'axis',
      backgroundColor: tipBg.value,
      borderColor: COLORS.value[0],
      borderWidth: 1,
      textStyle: { color: isLight.value ? '#16233a' : '#e6f2ff' },
      axisPointer: { lineStyle: { color: COLORS.value[0] } }
    },
  };
  const t = type.value;
  if (t === 'line' || t === 'bar') {
    const xf = pickField(String(options.value.xField || columns.value[0] || 'x'));
    const yf = pickField(String(options.value.yField || columns.value[1] || 'y'), 1);
    const color = String(options.value.color || COLORS.value[0]);
    return {
      ...base,
      grid: { left: 52, right: 22, top: 28, bottom: 38 },
      xAxis: {
        type: 'category', data: rows.value.map((r) => r[xf]), boundaryGap: t === 'bar',
        axisLine: { lineStyle: { color: splitColor.value } },
        axisTick: { show: false },
        axisLabel: { color: axisColor.value, fontSize: 12, interval: 'auto' },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: splitColor.value, type: 'dashed' } },
        axisLine: { show: false }, axisTick: { show: false },
        axisLabel: { color: axisColor.value, fontSize: 12 },
      },
      series: [{
        name: props.widget?.title || yf,
        type: t,
        data: rows.value.map((r) => Number(r[yf]) || 0),
        smooth: t === 'line' ? 0.4 : false,
        showSymbol: false,
        symbolSize: 7,
        barMaxWidth: 34,
        itemStyle: {
          color: t === 'bar' ? grad(color, 1, 0.45) : color,
          borderRadius: t === 'bar' ? [5, 5, 0, 0] : 0,
          shadowColor: color, shadowBlur: t === 'bar' ? 8 : 12,
        },
        lineStyle: t === 'line' ? { color, width: 3, shadowColor: color, shadowBlur: 12 } : undefined,
        areaStyle: t === 'line' ? { color: grad(color, 0.5, 0.02) } : undefined,
        emphasis: { focus: 'series', itemStyle: { shadowBlur: 20 } },
      }],
    };
  }
  if (t === 'pie') {
    const xf = pickField(String(options.value.xField || columns.value[0] || 'name'));
    const yf = pickField(String(options.value.yField || columns.value[1] || 'value'), 1);
    const radius = String(options.value.radius || 'donut');
    return {
      ...base,
      tooltip: { ...base.tooltip, trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { bottom: 0, textStyle: { color: axisColor.value, fontSize: 12 }, type: 'scroll', itemWidth: 12, itemHeight: 8 },
      series: [{
        type: 'pie',
        radius: radius === 'solid' ? '68%' : ['42%', '70%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: true,
        padAngle: 2,
        itemStyle: { borderColor: isLight.value ? '#fff' : 'rgba(6,15,30,.9)', borderWidth: 2, borderRadius: 4, shadowBlur: 14, shadowColor: 'rgba(0,0,0,.35)' },
        label: { color: isLight.value ? '#16233a' : '#c9dcf2', fontSize: 12, formatter: '{b}\n{d}%' },
        labelLine: { lineStyle: { color: splitColor.value } },
        data: rows.value.map((r) => ({ name: r[xf], value: Number(r[yf]) || 0 })),
        color: COLORS.value,
      }],
    };
  }
  return base;
}

function render() {
  if (type.value === 'map' || type.value === 'kpi' || type.value === 'table') return;
  if (!chartEl.value) return;
  chart ||= echarts.init(chartEl.value, undefined, { renderer: 'canvas' });
  chart.setOption(buildOption(), true);
}

async function refresh() {
  await nextTick();
  render();
}

watch(() => [props.data, props.widget, props.theme, type.value], () => { refresh(); }, { deep: true });

let resizeObserver: ResizeObserver | null = null;
watch(chartEl, (el) => {
  if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null; }
  if (el && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => chart?.resize());
    resizeObserver.observe(el);
  }
}, { immediate: true });

onMounted(() => { if (kpiNumber.value !== null) displayValue.value = kpiNumber.value.toLocaleString('zh-CN'); });
onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  chart?.dispose();
  chart = null;
});

defineExpose({ refresh });
</script>

<template>
  <div class="screen-widget" :class="`type-${type}`">
    <i class="scr-corner tl"></i><i class="scr-corner tr"></i>
    <i class="scr-corner bl"></i><i class="scr-corner br"></i>
    <div class="screen-widget-title">{{ widget?.title || widget?.reportCode }}</div>
    <div class="screen-widget-body">
      <div v-if="hasError" class="widget-error">数据错误：{{ source.error }}</div>
      <template v-else-if="type === 'kpi'">
        <div class="kpi-value" :style="{ color: options.color || 'var(--scr-accent)' }">
          {{ displayValue }}<span class="kpi-unit">{{ options.unit || '' }}</span>
        </div>
        <span v-if="trend" class="kpi-trend" :class="{ down: trend.down }">{{ trend.text }}</span>
      </template>
      <template v-else-if="type === 'table'">
        <table v-if="rows.length" class="screen-table">
          <thead><tr><th v-for="c in columns" :key="c">{{ c }}</th></tr></thead>
          <tbody>
            <tr v-for="(r, i) in rows.slice(0, 50)" :key="i">
              <td v-for="c in columns" :key="c">{{ r[c] }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else class="widget-empty">暂无数据</div>
      </template>
      <template v-else-if="type === 'map'">
        <div class="widget-empty">地图组件待二期接入（需合规底图服务）</div>
      </template>
      <div v-else ref="chartEl" class="screen-chart"></div>
    </div>
  </div>
</template>
