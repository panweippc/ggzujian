#!/usr/bin/env node
/**
 * 前后端接口契约交叉校验（零依赖）：前端 api.ts 调用路径对照后端实际路由。
 *
 * 检查项：
 *   1) 前端 api.get/post/put/delete 的静态路径在后端有对应路由
 *   2) 动态路径（/users/${id}）按前缀归一匹配（后端 :id）
 *   3) 前端路径含 /api 前缀但未归一 → warn
 *
 * 用法：node scripts/check-api-contract.mjs [--json] [--strict]
 * 说明：只校验路径存在性，不校验请求/响应字段；生成式路由需人工确认。
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, ROOT, WEB, parseArgs, walk, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });

const backend = new Set();
const routeFiles = [
  ...walk(path.join(SERVER, 'routes'), { exts: ['.js'], skip: ['node_modules', 'generated'] }),
  path.join(SERVER, 'server.js'),
];
for (const file of routeFiles) {
  const src = readOr(file);
  for (const m of src.matchAll(/(?:router|app)\.(?:get|post|put|delete|patch|use)\s*\(\s*['"]([^'"]+)['"]/g)) {
    let p = m[1].replace(/^\/api\//, '').replace(/^\//, '');
    if (p) backend.add(p.replace(/:[\w]+/g, '*').replace(/\/$/, ''));
  }
}
function matchBackend(p) {
  const base = p.replace(/\/$/, '');
  if (backend.has(base)) return true;
  for (const b of backend) {
    if (b.endsWith('*') && base.startsWith(b.slice(0, -1))) return true;
    if (base.startsWith(b + '/') && b !== '') return true;
  }
  return false;
}

const apiSrc = readOr(path.join(WEB, 'src', 'services', 'api.ts'));
const calls = [...apiSrc.matchAll(/api\.(get|post|put|delete)\s*\(\s*[`'"](\/[^`'"?$]+)/g)]
  .map((m) => ({ method: m[1].toUpperCase(), path: m[2] }));

const seen = new Set();
for (const call of calls) {
  const key = call.method + ' ' + call.path;
  if (seen.has(key)) continue;
  seen.add(key);
  const normalized = call.path.replace(/^\/api\//, '/').replace(/\/$/, '');
  if (call.path.startsWith('/api/')) add('warn', `${key} 前端重复写 /api 前缀`, 'web/src/services/api.ts');
  if (matchBackend(normalized.replace(/^\//, ''))) {
    add('pass', `${key} 后端存在对应路由`, 'web/src/services/api.ts');
  } else {
    add('warn', `${key} 后端未找到对应路由（确认是否为代理/生成接口）`, 'web/src/services/api.ts');
  }
}

// ---- 响应包络一致性：后端中间件 + 前端拦截器双向核对 ----
const shapeSrc = readOr(path.join(SERVER, 'middleware', 'response-shape.js'));
if (/responseShapeMiddleware/.test(shapeSrc) && /\bcode\b/.test(shapeSrc)) {
  add('pass', '后端统一响应包络中间件存在（success/code/data）', 'server/middleware/response-shape.js');
} else {
  add('critical', '后端缺少统一响应包络中间件', 'server/middleware/response-shape.js');
}
if (/interceptors\.response/.test(apiSrc) && /\bcode\b/.test(apiSrc)) {
  add('pass', '前端响应拦截器处理 code', 'web/src/services/api.ts');
} else {
  add('warn', '前端响应拦截器未见 code 处理（确认是否统一走后端包络）', 'web/src/services/api.ts');
}

// ---- 开放接口鉴权覆盖：/api/open/* 必须挂 API Key / scope，Webhook 必须验签 ----
const openSrc = readOr(path.join(SERVER, 'routes', 'gateway-ext.js'));
const openRoutes = [...openSrc.matchAll(/open\.(?:get|post|put|delete)\s*\(\s*['"]([^'"]+)['"]([^)]*)/g)];
let openScanned = 0;
for (const m of openRoutes) {
  const routePath = m[1];
  const tail = m[2] || '';
  if (!routePath.startsWith('/api/open/')) continue;
  openScanned++;
  if (/\brequireScope\b|\bapiKeyAuth\b/.test(tail)) {
    add('pass', `开放接口 ${routePath} 已挂 API Key/scope 鉴权`, 'server/routes/gateway-ext.js');
  } else {
    add('critical', `开放接口 ${routePath} 未见 API Key/scope 鉴权`, 'server/routes/gateway-ext.js');
  }
}
const webhookSrc = readOr(path.join(SERVER, 'services', 'webhook-dispatcher.js'));
if (/router\.post\(\s*['"]\/webhook\/:eventKey/.test(webhookSrc) && /verifySignature|tokenOk/.test(webhookSrc)) {
  add('pass', 'Webhook 入站路由存在签名/令牌校验', 'server/services/webhook-dispatcher.js');
} else {
  add('critical', 'Webhook 入站路由缺少签名/令牌校验', 'server/services/webhook-dispatcher.js');
}

// ---- 双向对接接线与默认关闭策略 ----
const envSrc = readOr(path.join(SERVER, '.env.example'));
const serverSrc = readOr(path.join(SERVER, 'server.js'));
if (/OPEN_API_ENABLED/.test(envSrc) && /OPEN_API_ENABLED/.test(openSrc)) {
  add('pass', '开放平台默认关闭开关已配置（OPEN_API_ENABLED）', 'server/.env.example');
} else {
  add('critical', '开放平台缺少 OPEN_API_ENABLED 默认关闭开关', 'server/.env.example');
}
if (/WEBHOOK_ENABLED/.test(envSrc) && /WEBHOOK_ENABLED/.test(webhookSrc)) {
  add('pass', 'Webhook 默认关闭开关已配置（WEBHOOK_ENABLED）', 'server/.env.example');
} else {
  add('critical', 'Webhook 缺少 WEBHOOK_ENABLED 默认关闭开关', 'server/.env.example');
}
if (fs.existsSync(path.join(SERVER, 'services', 'external-client.js')) && /createExternalClient/.test(serverSrc)) {
  add('pass', '出站统一外部 API 客户端已接线', 'server/services/external-client.js');
} else {
  add('critical', '出站统一外部 API 客户端缺失或未接线', 'server/services/external-client.js');
}
const guide = readOr(path.resolve(SERVER, '..', '..', '..', 'docs', '接口对接指南.md'));
if (/入站/.test(guide) && /出站/.test(guide)) {
  add('pass', '双向接口对接文档存在', 'docs/接口对接指南.md');
} else {
  add('warn', '缺少双向接口对接文档', 'docs/接口对接指南.md');
}

finish('前后端接口契约校验（含开放接口鉴权）', {
  backendRoutes: backend.size,
  frontendCalls: seen.size,
  missing: findings.filter((f) => /未找到对应路由/.test(f.message)).length,
  openRoutes: openScanned,
}, findings, args, {
  disclaimer: '静态校验：路径存在性、响应包络、开放接口鉴权与开关；不覆盖请求/响应字段语义，真实外部联调需人工确认',
});
