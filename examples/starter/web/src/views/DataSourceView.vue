<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
const config = {
  module: 'datasource', title: '数据库连接管理', itemName: '连接',
  tip: '管理多环境数据库连接配置（9 种方言，见能力 /api/cap/dialects）。连接串中的密码请在项目层加密后存储。',
  columns: [
    { prop: 'name', label: '连接名称', minWidth: '160' },
    { prop: 'code', label: '标识', width: '140' },
    { prop: 'dialect', label: '方言', width: '110', type: 'tag', map: { mysql: 'MySQL', postgres: 'PostgreSQL', sqlite: 'SQLite', oracle: 'Oracle' }, tags: { mysql: 'primary', postgres: 'success', sqlite: 'warning' } },
    { prop: 'host', label: '主机', width: '140' },
    { prop: 'database', label: '库名', width: '130' },
    { prop: 'env', label: '环境', width: '90', type: 'tag', map: { dev: '开发', test: '测试', prod: '生产' }, tags: { prod: 'danger', test: 'warning', dev: 'info' } },
    { prop: 'status', label: '状态', width: '90', type: 'status' },
  ],
  fields: [
    { prop: 'name', label: '名称', required: true },
    { prop: 'code', label: '标识', required: true, placeholder: '英文标识' },
    { prop: 'dialect', label: '方言', type: 'select', options: ['mysql', 'postgres', 'sqlite', 'oracle', 'mssql', 'dm', 'kingbase', 'gaussdb', 'clickhouse'].map((v) => ({ label: v, value: v })) },
    { prop: 'host', label: '主机', placeholder: '127.0.0.1' },
    { prop: 'database', label: '库名' },
    { prop: 'env', label: '环境', type: 'select', options: [{ label: '开发', value: 'dev' }, { label: '测试', value: 'test' }, { label: '生产', value: 'prod' }] },
    { prop: 'status', label: '启用', type: 'switch' },
  ],
  defaults: { dialect: 'mysql', env: 'dev', host: '127.0.0.1', status: 1 },
  stats: (rows: any[]) => [
    { label: '连接总数', value: rows.length },
    { label: '生产环境', value: rows.filter((r) => r.env === 'prod').length },
    { label: '已启用', value: rows.filter((r) => Number(r.status) === 1).length },
  ],
  seed: [
    { name: '主库', code: 'primary', dialect: 'mysql', host: '127.0.0.1', database: 'my_project', env: 'dev', status: 1 },
    { name: '报表库', code: 'reporting', dialect: 'mysql', host: '127.0.0.1', database: 'my_report', env: 'dev', status: 1 },
  ],
};
</script>
