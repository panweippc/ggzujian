<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
const config = {
  module: 'report', title: '报表设计器', itemName: '报表',
  tip: '自定义报表定义（数据源 + 字段 + 过滤条件），配合平台化 /api/reports 取数。报表元数据持久化在模块数据基座。',
  columns: [
    { prop: 'name', label: '报表名称', minWidth: '180' },
    { prop: 'code', label: '编码', width: '140' },
    { prop: 'source', label: '数据源', width: '130' },
    { prop: 'fields', label: '字段', width: '180' },
    { prop: 'format', label: '格式', width: '90', type: 'tag', map: { table: '表格', chart: '图表', excel: 'Excel' }, tags: { table: 'primary', chart: 'success', excel: 'warning' } },
    { prop: 'status', label: '状态', width: '90', type: 'status' },
  ],
  fields: [
    { prop: 'name', label: '名称', required: true },
    { prop: 'code', label: '编码', required: true, placeholder: '英文标识，如 user_summary' },
    { prop: 'source', label: '数据源', placeholder: '如 users / operation_logs' },
    { prop: 'fields', label: '字段', placeholder: '逗号分隔，如 id,username,role' },
    { prop: 'format', label: '格式', type: 'select', options: [{ label: '表格', value: 'table' }, { label: '图表', value: 'chart' }, { label: 'Excel', value: 'excel' }] },
    { prop: 'filter', label: '过滤条件', type: 'textarea' },
    { prop: 'status', label: '启用', type: 'switch' },
  ],
  defaults: { format: 'table', source: 'users', fields: '', status: 1 },
  stats: (rows: any[]) => [
    { label: '报表总数', value: rows.length },
    { label: '图表类', value: rows.filter((r) => r.format === 'chart').length },
    { label: '已启用', value: rows.filter((r) => Number(r.status) === 1).length },
  ],
  seed: [
    { name: '用户统计', code: 'user_summary', source: 'users', fields: 'id,username,role', format: 'table', filter: '', status: 1 },
    { name: '登录趋势', code: 'login_trend', source: 'operation_logs', fields: 'date,count', format: 'chart', filter: 'action=login', status: 1 },
  ],
};
</script>
