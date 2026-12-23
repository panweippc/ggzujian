<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
const config = {
  module: 'calendar', title: '日程日历', itemName: '日程',
  tip: '团队日程安排，含日期、时间、参与人与类型。数据持久化在通用模块数据基座，支持按标题/地点搜索。',
  columns: [
    { prop: 'title', label: '日程', minWidth: '200' },
    { prop: 'date', label: '日期', width: '120' },
    { prop: 'time', label: '时间', width: '120' },
    { prop: 'type', label: '类型', width: '100', type: 'tag', map: { meeting: '会议', task: '任务', leave: '请假' }, tags: { meeting: 'primary', task: 'warning', leave: 'info' } },
    { prop: 'attendees', label: '参与人', width: '150' },
    { prop: 'location', label: '地点', width: '130' },
    { prop: 'status', label: '状态', width: '90', type: 'status' },
  ],
  fields: [
    { prop: 'title', label: '日程', required: true, placeholder: '日程标题' },
    { prop: 'date', label: '日期', required: true, placeholder: 'YYYY-MM-DD' },
    { prop: 'time', label: '时间', placeholder: '如 09:00-10:00' },
    { prop: 'type', label: '类型', type: 'select', options: [{ label: '会议', value: 'meeting' }, { label: '任务', value: 'task' }, { label: '请假', value: 'leave' }] },
    { prop: 'attendees', label: '参与人', placeholder: '逗号分隔' },
    { prop: 'location', label: '地点', placeholder: '会议室/线上' },
    { prop: 'status', label: '启用', type: 'switch' },
  ],
  defaults: { type: 'meeting', date: new Date().toISOString().slice(0, 10), time: '', attendees: '', location: '', status: 1 },
  stats: (rows: any[]) => [
    { label: '日程总数', value: rows.length },
    { label: '会议', value: rows.filter((r) => r.type === 'meeting').length },
    { label: '待进行', value: rows.filter((r) => Number(r.status) === 1).length },
  ],
  seed: [
    { title: '周例会', date: new Date().toISOString().slice(0, 10), time: '09:00-10:00', type: 'meeting', attendees: 'admin, 张海琼', location: '会议室 A', status: 1 },
    { title: '需求评审', date: new Date().toISOString().slice(0, 10), time: '14:00-15:30', type: 'task', attendees: '产品组', location: '线上', status: 1 },
  ],
};
</script>
