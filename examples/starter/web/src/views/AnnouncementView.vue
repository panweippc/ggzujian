<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
const config = {
  module: 'announcement', title: '公告管理', itemName: '公告',
  tip: '发布系统公告，支持置顶与生效状态。公告数据持久化在通用模块数据基座，可按标题搜索。',
  columns: [
    { prop: 'title', label: '标题', minWidth: '220' },
    { prop: 'type', label: '类型', width: '110', type: 'tag', map: { notice: '通知', news: '新闻', alert: '警示' }, tags: { notice: 'primary', news: 'success', alert: 'danger' } },
    { prop: 'author', label: '发布人', width: '110' },
    { prop: 'top', label: '置顶', width: '80', type: 'status' },
    { prop: 'status', label: '状态', width: '90', type: 'status' },
    { prop: 'createdAt', label: '发布时间', width: '165', type: 'date' },
  ],
  fields: [
    { prop: 'title', label: '标题', required: true, placeholder: '公告标题' },
    { prop: 'type', label: '类型', type: 'select', required: true, options: [{ label: '通知', value: 'notice' }, { label: '新闻', value: 'news' }, { label: '警示', value: 'alert' }] },
    { prop: 'author', label: '发布人', placeholder: '发布人' },
    { prop: 'content', label: '内容', type: 'textarea' },
    { prop: 'top', label: '置顶', type: 'switch' },
    { prop: 'status', label: '启用', type: 'switch' },
  ],
  defaults: { type: 'notice', author: 'admin', top: 0, status: 1, createdAt: new Date().toISOString() },
  stats: (rows: any[]) => [
    { label: '公告总数', value: rows.length },
    { label: '已发布', value: rows.filter((r) => Number(r.status) === 1).length },
    { label: '置顶公告', value: rows.filter((r) => Number(r.top) === 1).length },
  ],
  seed: [
    { title: '系统升级通知', type: 'notice', author: 'admin', content: '本周六 02:00-04:00 系统维护', top: 1, status: 1, createdAt: new Date().toISOString() },
    { title: '新版功能上线', type: 'news', author: 'admin', content: '审批中心、日志检索等新功能上线', top: 0, status: 1, createdAt: new Date().toISOString() },
    { title: '安全提醒', type: 'alert', author: 'admin', content: '请勿分享账号密码', top: 0, status: 1, createdAt: new Date().toISOString() },
  ],
};
</script>
