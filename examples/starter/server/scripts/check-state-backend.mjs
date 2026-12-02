#!/usr/bin/env node
/**
 * 进程状态后端门禁（A5）：核验登录锁定/限流/幂等是否依赖进程内存。
 *
 * 检查项：
 *   1) 部署是否声明 STATE_BACKEND=redis（或其他共享后端）
 *   2) 是否注入了自定义状态适配器（server.js / bootstrap 中 setStateBackend）
 *   3) 未配置共享后端时明确标 manual —— 单实例可接受，多实例会被绕过
 *
 * 用法：node scripts/check-state-backend.mjs [--json] [--strict]
 * 说明：本脚本不安装 Redis、不连库，只判定"当前部署形态下的状态共享风险"。
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });

const envText = readOr(path.join(SERVER, '.env'));
const declared = String(process.env.STATE_BACKEND || envText.match(/^STATE_BACKEND\s*=\s*(.*)$/m)?.[1] || '').split('#')[0].trim();
const shared = ['redis', 'mysql', 'postgres'].includes(declared.toLowerCase());

const serverSrc = readOr(path.join(SERVER, 'server.js'));
const wired = /setStateBackend\s*\(/.test(serverSrc);

if (shared && wired) {
  add('pass', `已声明共享状态后端 ${declared} 且注入了适配器`, 'server/.env + server.js');
} else if (shared && !wired) {
  add('warn', `声明了 STATE_BACKEND=${declared} 但未调用 setStateBackend 注入适配器，实际仍是内存态`, 'server.js');
} else if (!shared && wired) {
  add('warn', '已注入状态适配器但未声明 STATE_BACKEND，部署配置不完整', 'server/.env');
} else {
  add('manual', '当前为进程内存态：单实例可接受；多实例部署时登录锁定/限流/幂等会被绕过，需注入共享后端（Redis 等）', 'server/services/state-backend.js');
}

// 内存态的关键使用点，提示改造范围
for (const [file, re] of [
  ['server.js', /loginFails\s*=\s*new Map/],
  ['middleware/idempotency.js', /memCache\s*=\s*new Map/],
]) {
  if (re.test(readOr(path.join(SERVER, file)))) {
    add('manual', `${file} 仍使用本地 Map（共享后端需经 state-backend 适配）`, file);
  }
}

finish('进程状态后端', {
  declaredBackend: declared || '(未声明)',
  sharedBackend: shared,
  adapterWired: wired,
  memoryBackends: 2,
}, findings, args, {
  disclaimer: '单实例内存态是合理默认；manual 表示需按部署形态人工确认，不代表缺陷',
  command: '多实例部署：实现 setStateBackend 适配器（Redis 等）并在 server.js 注入，设置 STATE_BACKEND=redis',
});
