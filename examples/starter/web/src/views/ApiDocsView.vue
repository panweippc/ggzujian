<template>
  <div class="api-docs">
    <PageHeaderBar title="接口文档">
      <template #actions>
        <el-input v-model="keyword" placeholder="搜索接口路径/说明/参数" size="small" clearable style="width:240px" />
        <el-button size="small" style="margin-left:8px" :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeaderBar>

    <div class="ad-body">
      <div class="tip-bar">
        来源：真实 OpenAPI（<code>/api-docs.json</code>）· 共 {{ total }} 个接口
        <span v-if="generatedAt">· 生成时间 {{ generatedAt }}</span>
        <span v-if="loadError" class="need-admin">· {{ loadError }}</span>
      </div>
      <div class="dialect-bar">
        <span class="dialect-label">支持方言</span>
        <el-tag v-for="d in dialects" :key="d" size="small" effect="plain">{{ d }}</el-tag>
        <span v-if="!dialects.length" class="muted">暂无数据</span>
      </div>
      <el-collapse v-model="openGroups">
        <el-collapse-item v-for="group in filteredGroups" :key="group.name" :title="`${group.name}（${group.apis.length}）`" :name="group.name">
          <el-table :data="group.apis" size="small" border>
            <el-table-column type="expand">
              <template #default="{ row }">
                <div class="detail">
                  <div class="detail-row">
                    <b>方法 / 路径</b>
                    <el-tag size="small" :type="methodType(row.method)">{{ row.method }}</el-tag>
                    <code>{{ row.path }}</code>
                  </div>
                  <div class="detail-row">
                    <b>安全要求</b>
                    <span :class="row.admin ? 'need-admin' : 'ok'">{{ row.admin ? '需 bearerAuth（登录/管理员）' : '未声明 bearerAuth' }}</span>
                  </div>
                  <div class="detail-row">
                    <b>参数</b>
                    <template v-if="row.parameters.length">
                      <el-table :data="row.parameters" size="small" border class="param-table">
                        <el-table-column prop="name" label="名称" width="140" />
                        <el-table-column prop="in" label="位置" width="90" />
                        <el-table-column label="必填" width="70">
                          <template #default="{ row: p }"><span :class="p.required ? 'need-admin' : 'muted'">{{ p.required ? '是' : '否' }}</span></template>
                        </el-table-column>
                        <el-table-column prop="description" label="说明" min-width="200" />
                      </el-table>
                    </template>
                    <span v-else class="muted">文档未声明参数</span>
                  </div>
                  <div class="detail-row" v-for="resp in row.responses" :key="resp.status">
                    <b>响应 {{ resp.status }}</b>
                    <span class="muted">{{ resp.description || '—' }}</span>
                    <template v-if="resp.schemaName">
                      <span>Schema：<code>{{ resp.schemaName }}</code></span>
                      <span v-if="resp.props.length">属性：<el-tag v-for="p in resp.props" :key="p" size="small" effect="plain" class="prop-tag">{{ p }}</el-tag></span>
                      <span v-else class="muted">（无属性声明）</span>
                    </template>
                  </div>
                  <div v-if="!row.responses.length" class="detail-row"><b>响应</b><span class="muted">文档未声明响应</span></div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="方法" width="90">
              <template #default="{ row }"><el-tag size="small" :type="methodType(row.method)">{{ row.method }}</el-tag></template>
            </el-table-column>
            <el-table-column prop="path" label="路径" width="270">
              <template #default="{ row }"><code>{{ row.path }}</code></template>
            </el-table-column>
            <el-table-column prop="desc" label="说明" min-width="240" />
            <el-table-column label="权限" width="110">
              <template #default="{ row }"><span :class="row.admin ? 'need-admin' : 'ok'">{{ row.admin ? 'bearerAuth' : '公开' }}</span></template>
            </el-table-column>
          </el-table>
        </el-collapse-item>
      </el-collapse>
      <el-empty v-if="!loading && !filteredGroups.length" description="暂无接口文档" :image-size="60" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { api, capabilitiesApi } from '../services/api';
import PageHeaderBar from '../components/PageHeaderBar.vue';

interface OpenApiParam {
  name: string; in?: string; description?: string; required?: boolean; schema?: { type?: string };
}
interface OpenApiSchema { $ref?: string; type?: string; items?: { $ref?: string } }
interface OpenApiResponse {
  description?: string;
  content?: Record<string, { schema?: OpenApiSchema }>;
}
interface OpenApiOperation {
  summary?: string; description?: string; tags?: string[];
  parameters?: OpenApiParam[];
  security?: Array<Record<string, string[]>>;
  responses?: Record<string, OpenApiResponse>;
}
interface OpenApiDoc {
  info?: { title?: string; version?: string };
  generatedAt?: string;
  total?: number;
  paths?: Record<string, Record<string, OpenApiOperation | OpenApiParam[] | unknown>>;
  components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> };
  security?: Array<Record<string, string[]>>;
}
interface ApiResponse { status: string; description: string; schemaName: string; props: string[] }
interface ApiEntry {
  method: string; path: string; desc: string; admin: boolean;
  parameters: OpenApiParam[]; responses: ApiResponse[];
}
interface ApiGroup { name: string; apis: ApiEntry[] }

const GROUP_LABELS: Record<string, string> = {
  auth: '认证', users: '用户与系统管理', roles: '用户与系统管理', menus: '用户与系统管理',
  notifications: '消息中心', configs: '公共组件', tasks: '公共组件', dict: '公共组件',
  security: '安全与运维', monitor: '安全与运维', audit: '审计', cap: '平台能力',
  files: '文件服务', workflows: '工作流', platform: '平台化',
};

const loading = ref(false);
const loadError = ref('');
const total = ref(0);
const generatedAt = ref('');
const dialects = ref<string[]>([]);
const keyword = ref('');
const groups = ref<ApiGroup[]>([]);
const openGroups = ref<string[]>([]);

const filteredGroups = computed(() => {
  const k = keyword.value.trim().toLowerCase();
  if (!k) return groups.value;
  return groups.value
    .map((g) => ({ ...g, apis: g.apis.filter((a) =>
      `${a.path} ${a.desc} ${a.method} ${a.parameters.map((p) => p.name).join(' ')}`.toLowerCase().includes(k)) }))
    .filter((g) => g.apis.length);
});

function schemaNameOf(schema?: OpenApiSchema): string {
  if (!schema) return '';
  if (schema.$ref) return schema.$ref.split('/').pop() || '';
  if (schema.items?.$ref) return schema.items.$ref.split('/').pop() || '';
  return '';
}

function hasBearer(security?: Array<Record<string, string[]>>): boolean {
  return Array.isArray(security) && security.some((rule) =>
    rule && Object.keys(rule).some((name) => name.toLowerCase().includes('bearer')));
}

function parseDoc(doc: OpenApiDoc): ApiGroup[] {
  const schemas = doc.components?.schemas || {};
  const bucket = new Map<string, ApiEntry[]>();
  for (const [path, methods] of Object.entries(doc.paths || {})) {
    const pathParams = Array.isArray(methods?.parameters) ? (methods.parameters as OpenApiParam[]) : [];
    for (const [method, raw] of Object.entries(methods || {})) {
      if (method === 'parameters' || method === 'summary' || method === 'description') continue;
      const op = raw as OpenApiOperation;
      if (!op || typeof op !== 'object') continue;
      const responses: ApiResponse[] = [];
      for (const [status, resp] of Object.entries(op.responses || {})) {
        if (status !== '200' && status !== '401') continue;
        const jsonSchema = resp?.content?.['application/json']?.schema;
        const name = schemaNameOf(jsonSchema);
        responses.push({
          status,
          description: resp?.description || '',
          schemaName: name,
          props: name ? Object.keys(schemas[name]?.properties || {}) : [],
        });
      }
      const segment = (op.tags?.[0] || path.replace(/^\/api\/?/, '').split('/')[0] || '其他');
      const name = GROUP_LABELS[segment] || segment;
      const entry: ApiEntry = {
        method: method.toUpperCase(),
        path,
        desc: op.summary || op.description || '',
        admin: hasBearer(op.security ?? doc.security),
        parameters: [...pathParams, ...(op.parameters || [])],
        responses,
      };
      if (!bucket.has(name)) bucket.set(name, []);
      bucket.get(name)!.push(entry);
    }
  }
  return [...bucket.entries()].map(([name, apis]) => ({ name, apis }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function load() {
  loading.value = true;
  loadError.value = '';
  try {
    const r = await api.get('/api-docs.json');
    const doc = r.data?.data as OpenApiDoc | undefined;
    if (!r.data?.success || !doc || !doc.paths) throw new Error('OpenAPI 文档加载失败');
    groups.value = parseDoc(doc);
    total.value = doc.total ?? groups.value.reduce((n, g) => n + g.apis.length, 0);
    generatedAt.value = doc.generatedAt || '';
    openGroups.value = groups.value.length ? [groups.value[0].name] : [];
  } catch (e: any) {
    groups.value = [];
    loadError.value = e?.response?.data?.message || e?.message || 'OpenAPI 文档加载失败';
    ElMessage.error(loadError.value);
  } finally {
    loading.value = false;
  }
}

function methodType(m: string): any { return m.startsWith('GET') ? 'success' : m.startsWith('DELETE') ? 'danger' : 'primary'; }

onMounted(async () => {
  await load();
  try {
    const r = await capabilitiesApi.dialects();
    dialects.value = r?.data?.supported || [];
  } catch { dialects.value = []; }
});
</script>

<style scoped>
.api-docs { min-height: 100%; display: flex; flex-direction: column; }
.ad-body { padding: 20px 24px; flex: 1; }
.tip-bar { background: rgba(102,126,234,.06); border: 1px solid rgba(102,126,234,.2); border-radius: 8px; padding: 10px 14px; font-size: 12px; color: var(--primary-color); margin-bottom: 12px; }
.dialect-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; margin-bottom: 16px; color: var(--text-secondary); }
.dialect-label { font-weight: 600; margin-right: 4px; }
.detail { padding: 4px 12px 10px; background: var(--card-bg); }
.detail-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 0; font-size: 12px; border-bottom: 1px dashed var(--border-color); }
.detail-row:last-child { border-bottom: none; }
.detail-row b { min-width: 80px; color: var(--text-color); }
.param-table { margin: 6px 0; }
.prop-tag { margin-right: 4px; }
.muted { color: #909399; font-size: 12px; }
code { background: var(--hover-bg); color: var(--primary-color); padding: 2px 6px; border-radius: 4px; }
.need-admin { color: #f56c6c; font-size: 12px; }
.ok { color: #67c23a; font-size: 12px; }
</style>
