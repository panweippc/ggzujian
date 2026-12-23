<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
import { moduleDataApi as moduleApi } from '../services/api';
const config = {
  module: 'access-request', title: '权限申请审批', itemName: '申请',
  tip: '用户自助申请角色/菜单权限，管理员审批闭环。可与工作流 /api/workflows 联动。申请记录持久化在模块数据基座。',
  columns: [
    { prop: 'applicant', label: '申请人', width: '120' },
    { prop: 'target', label: '申请权限', minWidth: '180' },
    { prop: 'reason', label: '事由', width: '200' },
    { prop: 'status', label: '状态', width: '100', type: 'tag', map: { pending: '待审批', approved: '已通过', rejected: '已驳回' }, tags: { pending: 'warning', approved: 'success', rejected: 'danger' } },
    { prop: 'createdAt', label: '申请时间', width: '165', type: 'date' },
  ],
  fields: [
    { prop: 'applicant', label: '申请人', required: true },
    { prop: 'target', label: '申请权限', required: true, placeholder: '如 role:manager / menu:/reports' },
    { prop: 'reason', label: '事由', type: 'textarea' },
    { prop: 'status', label: '状态', type: 'select', options: [{ label: '待审批', value: 'pending' }, { label: '已通过', value: 'approved' }, { label: '已驳回', value: 'rejected' }] },
  ],
  defaults: { status: 'pending', applicant: 'admin', createdAt: new Date().toISOString() },
  actions: [
    { label: '通过', run: async (row: any) => { const r: any = await moduleApi.update('access-request', row.id, { ...row, status: 'approved' }); return { result: '审批通过', request: row.target }; }, confirm: '确认通过该权限申请？' },
    { label: '驳回', danger: true, run: async (row: any) => { const r: any = await moduleApi.update('access-request', row.id, { ...row, status: 'rejected' }); return { result: '已驳回', request: row.target }; }, confirm: '确认驳回该权限申请？' },
  ],
  stats: (rows: any[]) => [
    { label: '申请总数', value: rows.length },
    { label: '待审批', value: rows.filter((r) => r.status === 'pending').length },
    { label: '已通过', value: rows.filter((r) => r.status === 'approved').length },
  ],
  seed: [
    { applicant: '张海琼', target: 'menu:/reports', reason: '需要查看报表', status: 'pending', createdAt: new Date().toISOString() },
    { applicant: '李智鑫', target: 'role:manager', reason: '项目管理需要', status: 'approved', createdAt: new Date().toISOString() },
  ],
};
</script>
