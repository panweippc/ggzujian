#!/usr/bin/env node
/**
 * 代码层安全加固自动化核验（零依赖）：
 *   XSS 转义 / SVG 沙箱 / CSRF 口径与 CORS 收敛 / 优雅关闭 / IDOR 归属校验 / 熔断超时配置
 *
 * 用法：node scripts/check-security-hardening.mjs [--json] [--strict]
 * 退出码：critical 失败=1；--strict 时 warn/manual 也失败。
 */
import path from 'node:path';
import { parseArgs, finish, readOr, SERVER, ROOT } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });

const read = (p) => readOr(path.join(SERVER, p));
const files = {
  server: read('server.js'),
  filesRoute: read('routes/files.js'),
  preview: read('services/file-preview.js'),
  capabilities: read('routes/capabilities.js'),
  role: read('middleware/role.js'),
  securityMd: read('SECURITY.md'),
  env: read('.env.example'),
  externalClient: read('services/external-client.js'),
  webhook: read('services/webhook-dispatcher.js'),
  globalSearch: readOr(path.join(ROOT, 'web/src/components/GlobalSearchModal.vue')),
  api: readOr(path.join(ROOT, 'web/src/services/api.ts')),
  authRequest: readOr(path.resolve(ROOT, '../../packages/admin-ui/src/utils/auth-request.ts')),
};

const expect = (name, file, re, msg) => {
  if (!re.test(file)) add('critical', `${name}：未检出（${msg}）`);
  else add('pass', `${name}：已检出`);
};

// 1. XSS：全局搜索高亮进入 v-html 前必须转义
expect('搜索高亮 HTML 转义函数', files.globalSearch, /function escapeHtml/, 'GlobalSearchModal.vue');
expect('高亮仅插入受控 mark 标签', files.globalSearch, /<mark>\$\{m\}<\/mark>/, 'GlobalSearchModal.vue highlight');
expect('高亮前先转义文本', files.globalSearch, /const safe = escapeHtml\(text\)/, 'GlobalSearchModal.vue highlight');

// 2. SVG 沙箱：上传清洗 + 预览 CSP sandbox 双层防护
expect('SVG 清洗函数存在', files.preview, /export function sanitizeSvg/, 'services/file-preview.js');
expect('剥离 script 元素', files.preview, /<\(script\|foreignObject/, 'sanitizeSvg 危险元素');
expect('移除 on* 事件属性', files.preview, /\\son\[a-z\]\+\\s\*=\\s\*/, 'sanitizeSvg 事件属性');
expect('SVG 预览 CSP sandbox 响应头', files.preview, /default-src 'none'; sandbox/, 'svgPreviewHeaders');
expect('上传时清洗 SVG', files.filesRoute, /sanitizeSvg\(fs\.readFileSync/, 'routes/files.js upload');
expect('预览时套用安全头', files.filesRoute, /Object\.entries\(svgPreviewHeaders\(\)\)/, 'routes/files.js preview');

// 3. CSRF 口径明确 + CORS 收敛
expect('CSRF 策略文档', files.securityMd, /CSRF[\s\S]{0,80}不适用|CSRF[\s\S]{0,80}Bearer/, 'SECURITY.md');
expect('CORS 来源白名单', files.server, /CORS_ORIGINS/, 'server.js cors');
expect('CORS 白名单校验', files.server, /CORS_ORIGINS\.includes\(o\)/, 'server.js cors origin 回调');
expect('Bearer 认证头注入', files.authRequest, /Authorization.*Bearer/, 'admin-ui auth-request');
// 反向断言：不得使用 Cookie 承载认证（否则需重新评估 CSRF）
if (/cookie-parser|express-session|res\.cookie\(/.test(files.server)) {
  add('warn', '检测到 Cookie 认证用法，需重新评估 CSRF 防护（SameSite+CSRF token）', 'server.js');
} else {
  add('pass', '无 Cookie 认证（Bearer 免疫 CSRF）：已确认');
}

// 4. 优雅关闭：SIGTERM 排空 + 连接池关闭 + 超时兜底
expect('优雅关闭函数', files.server, /function gracefulShutdown/, 'server.js');
expect('停止接收新连接', files.server, /httpServer\.close\(finish\)/, 'server.js gracefulShutdown');
expect('关闭空闲连接', files.server, /closeIdleConnections\?\.\(\)/, 'server.js gracefulShutdown');
expect('关闭连接池', files.server, /pool\?\.end\?\.\(\)/, 'server.js gracefulShutdown');
expect('排空超时兜底', files.server, /SHUTDOWN_TIMEOUT_MS/, 'server.js gracefulShutdown');
expect('SIGTERM 走优雅关闭', files.server, /SIGTERM'.*gracefulShutdown/, 'server.js');

// 5. IDOR：导出任务按提交者归属隔离
expect('归属校验函数', files.capabilities, /function assertJobOwner/, 'routes/capabilities.js');
expect('管理员例外放行', files.capabilities, /isAdmin\(req\)/, 'assertJobOwner');
expect('下载端点归属校验', files.capabilities, /exports\/:id\/download[\s\S]{0,200}assertJobOwner/, 'routes/capabilities.js');
expect('详情端点归属校验', files.capabilities, /exports\/:id'[\s\S]{0,200}assertJobOwner/, 'routes/capabilities.js');
expect('取消端点归属校验', files.capabilities, /exports\/:id\/cancel[\s\S]{0,200}assertJobOwner/, 'routes/capabilities.js');

// 6. 熔断/超时/重试配置化
const cfg = ['EXTERNAL_API_TIMEOUT_MS', 'EXTERNAL_API_RETRY', 'WEBHOOK_TIMEOUT_MS', 'WEBHOOK_MAX_RETRY'];
if (cfg.every((k) => new RegExp('^\\s*' + k + '\\s*=', 'm').test(files.env))) add('pass', '超时/重试配置项齐全');
else add('critical', '超时/重试配置项缺失（.env.example）');
expect('出站客户端读取超时配置', files.externalClient, /EXTERNAL_API_TIMEOUT_MS/, 'external-client.js');
expect('出站客户端读取重试配置', files.externalClient, /EXTERNAL_API_RETRY/, 'external-client.js');
expect('Webhook 读取超时配置', files.webhook, /WEBHOOK_TIMEOUT_MS/, 'webhook-dispatcher.js');

finish('代码层安全加固', 'XSS/SVG/CSRF/优雅关闭/IDOR/熔断配置 静态闭环核验', findings, args);
