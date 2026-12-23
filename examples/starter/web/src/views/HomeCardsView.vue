<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
const config = {
  module: 'home-cards', title: '首页卡片编排', itemName: '卡片',
  tip: '自定义工作台首页卡片（标题/图标/路由/列宽/排序）。编排元数据持久化在模块数据基座，前端首页按 enabled+order 渲染。',
  columns: [
    { prop: 'title', label: '卡片标题', minWidth: '170' },
    { prop: 'icon', label: '图标', width: '90' },
    { prop: 'route', label: '跳转路由', width: '170' },
    { prop: 'span', label: '列宽', width: '90' },
    { prop: 'order', label: '排序', width: '80' },
    { prop: 'status', label: '显示', width: '90', type: 'status' },
  ],
  fields: [
    { prop: 'title', label: '标题', required: true },
    { prop: 'icon', label: '图标', placeholder: 'emoji，如 📊' },
    { prop: 'route', label: '跳转路由', placeholder: '如 /messages' },
    { prop: 'span', label: '列宽', type: 'select', options: [{ label: '1 列', value: 1 }, { label: '2 列', value: 2 }, { label: '3 列', value: 3 }] },
    { prop: 'order', label: '排序', type: 'number', min: 0 },
    { prop: 'status', label: '显示', type: 'switch' },
  ],
  defaults: { icon: '📊', route: '/', span: 1, order: 10, status: 1 },
  stats: (rows: any[]) => [
    { label: '卡片总数', value: rows.length },
    { label: '显示中', value: rows.filter((r) => Number(r.status) === 1).length },
    { label: '双列卡片', value: rows.filter((r) => Number(r.span) === 2).length },
  ],
  seed: [
    { title: '快捷入口', icon: '⚡', route: '/components', span: 2, order: 1, status: 1 },
    { title: '消息中心', icon: '🔔', route: '/messages', span: 1, order: 2, status: 1 },
    { title: '安全自检', icon: '🛡', route: '/security-check', span: 1, order: 3, status: 1 },
  ],
};
</script>
