#!/usr/bin/env node
/**
 * 接口对接预留接线门禁（零依赖，静态分析）：
 *   1) 出站：统一外部 API 客户端存在 + server.js 注入 + 探测路由
 *   2) 入站：开放平台声明式目录 + 三接口鉴权 + 默认关闭开关 + 配额
 *   3) Webhook：出站真实投递 + 入站验签 + 原始 body + 幂等说明
 *   4) 文档 / 配置位 / 单测覆盖
 *
 * 用法：node scripts/check-api-integration.mjs [--json] [--strict]
 * 说明：只做静态接线核验；真实外部平台联调、网络白名单与密钥交接标 manual。
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });
const has = (src, re) => re.test(src || '');

const read = (p) => readOr(path.join(SERVER, p));
const serverSrc = read('server.js');
const capsSrc = read('routes/capabilities.js');
const openSrc = read('routes/gateway-ext.js');
const webhookSrc = read('services/webhook-dispatcher.js');
const platformSrc = read('routes/platform.js');
const envSrc = read('.env.example');
const clientSrc = read('services/external-client.js');
const guide = readOr(path.resolve(SERVER, '..', '..', '..', 'docs', '接口对接指南.md'));

// ---- 1) 出站统一客户端 ----
if (fs.existsSync(path.join(SERVER, 'services', 'external-client.js'))) {
  add('pass', '出站统一外部 API 客户端存在', 'server/services/external-client.js');
} else {
  add('critical', '出站统一外部 API 客户端缺失', 'server/services/external-client.js');
}
if (has(serverSrc, /createExternalClient/) && has(capsSrc, /externalClient/)) {
  add('pass', '外部客户端已注入 server.js 与能力路由', 'server/server.js');
} else {
  add('critical', '外部客户端未完整接线（server.js / capabilities.js）', 'server/server.js');
}
if (has(capsSrc, /\/cap\/external\/probe/) && has(clientSrc, /async function probe|probe\(/)) {
  add('pass', '连通性探测路由可用', 'server/routes/capabilities.js');
} else {
  add('critical', '缺少出站连通性探测路由', 'server/routes/capabilities.js');
}
if (has(clientSrc, /AbortSignal\.timeout/) && has(clientSrc, /status >= 500 \|\| .*status === 429/)) {
  add('pass', '出站超时与 5xx/429 重试已实现', 'server/services/external-client.js');
} else {
  add('warn', '出站超时/重试策略不完整，请复核', 'server/services/external-client.js');
}
if (has(clientSrc, /sanitizeUrl|token\|key\|secret/)) {
  add('pass', '出站 URL 敏感参数脱敏已实现', 'server/services/external-client.js');
} else {
  add('warn', '出站 URL 未见脱敏处理', 'server/services/external-client.js');
}

// ---- 2) 入站开放平台 ----
for (const p of ['/api/open/ping', '/api/open/capabilities', '/api/open/echo']) {
  if (has(openSrc, new RegExp(p.replace(/\//g, '\\/')))) {
    add('pass', `开放接口 ${p} 存在`, 'server/routes/gateway-ext.js');
  } else {
    add('critical', `开放接口 ${p} 缺失`, 'server/routes/gateway-ext.js');
  }
}
if (has(openSrc, /OPEN_API_CATALOG/) && has(openSrc, /requireScope/)) {
  add('pass', '声明式接口目录与 scope 鉴权已接线', 'server/routes/gateway-ext.js');
} else {
  add('critical', '开放平台缺少声明式目录或 scope 鉴权', 'server/routes/gateway-ext.js');
}
if (has(openSrc, /createOpenQuota/) && has(openSrc, /Retry-After/)) {
  add('pass', '按 API Key 的配额限流已实现', 'server/routes/gateway-ext.js');
} else {
  add('warn', '开放平台未见配额限流', 'server/routes/gateway-ext.js');
}
if (has(envSrc, /OPEN_API_ENABLED=false/) && has(openSrc, /OPEN_API_ENABLED/)) {
  add('pass', '开放平台默认关闭（OPEN_API_ENABLED=false）', 'server/.env.example');
} else {
  add('critical', '开放平台缺少默认关闭开关', 'server/.env.example');
}

// ---- 3) Webhook 双向 ----
if (has(webhookSrc, /router\.post\(\s*['"]\/webhook\/:eventKey/) && has(webhookSrc, /verifySignature|tokenOk/)) {
  add('pass', 'Webhook 入站路由与签名/令牌校验存在', 'server/services/webhook-dispatcher.js');
} else {
  add('critical', 'Webhook 入站路由或验签缺失', 'server/services/webhook-dispatcher.js');
}
if (has(serverSrc, /req\.rawBody/) && has(serverSrc, /createWebhookInboundRouter/)) {
  add('pass', '原始 body 保留与入站路由已接线', 'server/server.js');
} else {
  add('critical', 'Webhook 入站未接线（缺 rawBody 保留或路由挂载）', 'server/server.js');
}
if (has(platformSrc, /dispatchWebhook/) && has(envSrc, /WEBHOOK_ENABLED=false/)) {
  add('pass', 'Webhook 出站真实投递默认关闭可控', 'server/routes/platform.js');
} else {
  add('critical', 'Webhook 出站真实投递或默认关闭开关缺失', 'server/routes/platform.js');
}
if (has(guide, /Idempotency-Key/) && has(serverSrc, /idempotencyMiddleware/)) {
  add('pass', 'Webhook 重复投递依赖全局幂等中间件', 'server/server.js');
} else {
  add('warn', 'Webhook 幂等策略未明确接线', 'server/server.js');
}

// ---- 4) 文档 / 配置 / 测试 ----
if (has(guide, /入站/) && has(guide, /出站/)) {
  add('pass', '双向接口对接文档存在', 'docs/接口对接指南.md');
} else {
  add('critical', '缺少双向接口对接文档', 'docs/接口对接指南.md');
}
for (const key of ['OPEN_API_ENABLED', 'WEBHOOK_ENABLED', 'EXTERNAL_API_TIMEOUT_MS', 'EXTERNAL_API_RETRY']) {
  if (has(envSrc, new RegExp(key))) add('pass', `配置项 ${key} 已登记`, 'server/.env.example');
  else add('warn', `配置项 ${key} 未登记到 .env.example`, 'server/.env.example');
}
const tests = [
  'tests/external-client.test.js', 'tests/open-platform.test.js',
  'tests/webhook-dispatcher.test.js', 'tests/readiness.test.js',
];
for (const t of tests) {
  if (fs.existsSync(path.join(SERVER, t))) add('pass', `单测覆盖 ${path.basename(t)}`, t);
  else add('warn', `缺少单测 ${path.basename(t)}`, t);
}

// ---- manual：需环境/双方配合，不静默通过 ----
add('manual', '真实外部平台联调（鉴权、签名、回调地址）需双方人工确认');
add('manual', '出站目标网络白名单与 SSRF 防护需部署侧配置');
add('manual', '生产 API Key / Webhook 密钥交接与轮换需人工执行');

finish('接口对接预留接线门禁', {
  出站: has(clientSrc, /createExternalClient/) ? '已接线' : '缺失',
  入站: has(openSrc, /OPEN_API_CATALOG/) ? '已接线' : '缺失',
  webhook: has(webhookSrc, /verifySignature/) ? '已接线' : '缺失',
  单测: tests.filter((t) => fs.existsSync(path.join(SERVER, t))).length,
}, findings, args, {
  disclaimer: '静态接线核验，不替代真实外部平台联调；网络白名单与密钥交接需人工确认',
});
