#!/usr/bin/env node
/**
 * 断点续传与弱网重试门禁（零依赖静态核验）：
 *  1) 服务端 init/status/chunk/complete 四件套 + 秒传 + 幂等计数 + 过期清理
 *  2) 前端指数退避重试 + 断点记忆（localStorage）
 *  3) server.js 注入与定时清理、单测覆盖
 *  4) 真实弱网/跨设备续传与对象存储大文件分片的联调标 manual
 *
 * 用法：node scripts/check-resumable-upload.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, WEB, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });
const has = (src, re) => re.test(src || '');
const read = (p) => readOr(path.join(SERVER, p));

const svc = read('services/resumable-upload.js');
const enterprise = read('routes/enterprise.js');
const serverSrc = read('server.js');
const sql = read('db-extend-common.sql');
const test = read('tests/resumable-upload.test.js');
const front = readOr(path.join(WEB, 'src', 'utils', 'resumable-upload.ts'));
const view = readOr(path.join(WEB, 'src', 'views', 'FileServiceView.vue'));

if (fs.existsSync(path.join(SERVER, 'services', 'resumable-upload.js'))) add('pass', '断点续传服务存在', 'server/services/resumable-upload.js');
else add('critical', '断点续传服务缺失', 'server/services/resumable-upload.js');

for (const [name, re] of [
  ['init', /async function init/], ['status', /async function status/],
  ['chunk', /async function writeChunk/], ['complete', /async function complete/],
]) {
  if (has(svc, re)) add('pass', `服务端 ${name} 已实现`, 'server/services/resumable-upload.js');
  else add('critical', `服务端 ${name} 缺失`, 'server/services/resumable-upload.js');
}
if (has(svc, /fileMd5/) && has(svc, /instant: true/)) add('pass', '秒传（md5 命中）已实现', 'server/services/resumable-upload.js');
else add('warn', '未见秒传实现', 'server/services/resumable-upload.js');
if (has(svc, /received\.length/) && !has(svc, /uploadedChunks = uploadedChunks \+ 1/)) add('pass', '分片计数按磁盘重算（幂等）', 'server/services/resumable-upload.js');
else add('critical', '分片计数非幂等，弱网重试会虚增', 'server/services/resumable-upload.js');
if (has(svc, /cleanupExpired/) && has(serverSrc, /cleanupExpired\(24\)/)) add('pass', '过期分片定时清理已接线', 'server/server.js');
else add('warn', '过期分片清理未接线', 'server/server.js');

if (has(enterprise, /\/files\/upload\/status/)) add('pass', '续传状态查询路由存在', 'server/routes/enterprise.js');
else add('critical', '缺少 /files/upload/status 路由', 'server/routes/enterprise.js');
if (has(serverSrc, /setResumableUploadService/) && has(serverSrc, /createResumableUploadService/)) add('pass', '服务已注入 server.js', 'server/server.js');
else add('critical', '断点续传服务未注入 server.js', 'server/server.js');

if (has(sql, /COLUMN_NAME='md5'/)) add('pass', 'file_objects.md5 幂等补列已定义', 'server/db-extend-common.sql');
else add('warn', 'file_objects.md5 补列未见', 'server/db-extend-common.sql');

if (has(front, /300 \* 2 \*\* i/) && has(front, /MAX_RETRY/)) add('pass', '前端指数退避重试已实现', 'web/src/utils/resumable-upload.ts');
else add('critical', '前端缺少指数退避重试', 'web/src/utils/resumable-upload.ts');
if (has(front, /localStorage/) && has(front, /\/files\/upload\/status/)) add('pass', '断点记忆 + 续传状态查询已实现', 'web/src/utils/resumable-upload.ts');
else add('critical', '前端断点续传不完整', 'web/src/utils/resumable-upload.ts');
if (has(view, /resumableUpload\(/) && has(view, /upload-progress/)) add('pass', '文件服务页已接入续传与进度', 'web/src/views/FileServiceView.vue');
else add('warn', '文件服务页未接入续传 UI', 'web/src/views/FileServiceView.vue');

if (has(test, /幂等/) && has(test, /秒传/) && has(test, /过期会话清理/)) add('pass', '幂等/秒传/清理单测覆盖', 'server/tests/resumable-upload.test.js');
else add('warn', '断点续传单测覆盖不足', 'server/tests/resumable-upload.test.js');

add('manual', '真实弱网（丢包/高延迟/切换网络）续传与秒传需真机联调');
add('manual', 'MinIO/OSS 对象存储的分片上传需接 SDK 后联调（当前仅 local 驱动）');

finish('断点续传与弱网重试门禁', {
  endpoints: 4, frontRetry: has(front, /MAX_RETRY/),
}, findings, args);
