<template>
  <GenericModuleView :config="config" />
</template>
<script setup lang="ts">
import GenericModuleView from '../components/GenericModuleView.vue';
const config = {
  module: 'key-rotation', title: '密钥轮换看板', itemName: '密钥',
  tip: '等保三级密钥管理台账：登记各密钥的用途、算法、轮换周期与上次轮换时间。实际密钥值不落此表，仅登记元数据。',
  columns: [
    { prop: 'name', label: '密钥名称', minWidth: '170' },
    { prop: 'purpose', label: '用途', width: '150' },
    { prop: 'algorithm', label: '算法', width: '110', type: 'tag', map: { HS256: 'HS256', SM4: '国密SM4', AES256: 'AES-256', RSA: 'RSA' }, tags: { SM4: 'success', RSA: 'warning' } },
    { prop: 'cycleDays', label: '轮换周期(天)', width: '120' },
    { prop: 'lastRotated', label: '上次轮换', width: '120' },
    { prop: 'status', label: '状态', width: '90', type: 'status' },
  ],
  fields: [
    { prop: 'name', label: '名称', required: true },
    { prop: 'purpose', label: '用途', placeholder: '如 JWT 签名 / 字段加密' },
    { prop: 'algorithm', label: '算法', type: 'select', options: ['HS256', 'SM4', 'AES256', 'RSA'].map((v) => ({ label: v, value: v })) },
    { prop: 'cycleDays', label: '轮换周期', type: 'number', min: 1 },
    { prop: 'lastRotated', label: '上次轮换', placeholder: 'YYYY-MM-DD' },
    { prop: 'status', label: '启用', type: 'switch' },
  ],
  defaults: { algorithm: 'HS256', cycleDays: 90, lastRotated: new Date().toISOString().slice(0, 10), status: 1 },
  stats: (rows: any[]) => [
    { label: '密钥总数', value: rows.length },
    { label: '国密算法', value: rows.filter((r) => r.algorithm === 'SM4').length },
    { label: '启用中', value: rows.filter((r) => Number(r.status) === 1).length },
  ],
  seed: [
    { name: 'JWT_SIGN_SECRET', purpose: '登录令牌签名', algorithm: 'HS256', cycleDays: 90, lastRotated: new Date().toISOString().slice(0, 10), status: 1 },
    { name: 'FIELD_ENCRYPT_KEY', purpose: '敏感字段加密', algorithm: 'SM4', cycleDays: 180, lastRotated: new Date().toISOString().slice(0, 10), status: 1 },
    { name: 'BACKUP_ENCRYPT_KEY', purpose: '备份文件加密', algorithm: 'AES256', cycleDays: 180, lastRotated: new Date().toISOString().slice(0, 10), status: 1 },
  ],
};
</script>
