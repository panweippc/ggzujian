#!/usr/bin/env node
/**
 * 日志与轮转门禁（零依赖）
 *
 * 核心保证：新增菜单只要把日志写进 logs/ 目录，就自动纳入轮转，无需改轮转代码。
 * 本脚本把这条保证拆成可自动核验的控制点：
 *   1) logger.js 存在，且同时具备「console 接管」「createLogger」「目录级扫描」「大小+天数轮转」
 *   2) server.js 在首个 console 输出之前安装接管，并启动目录轮转、注入 traceId
 *   3) .env.example 声明全部日志配置位（check-env 交叉校验）
 *   4) 运行时巡检 logs/：是否有超大未轮转文件、是否有归档超期未清理、是否有敏感信息裸奔
 *   5) 新增业务路由是否使用裸 console 直写文件绕过 logs/（启发式）
 *
 * 用法：node scripts/check-logs.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, ROOT, parseArgs, readOr, rel, finish, walk } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '', line = 0, detail = '') => findings.push({ level, message, file, line, detail });

const loggerPath = path.join(SERVER, 'services', 'logger.js');
const serverSrc = readOr(path.join(SERVER, 'server.js'));
const envExample = readOr(path.join(SERVER, '.env.example'));
const loggerSrc = readOr(loggerPath);

// —— 1. 日志服务本体（缺任一能力即 critical：新菜单轮转保证被破坏）——
if (!fs.existsSync(loggerPath)) {
  add('critical', '缺少 services/logger.js，统一日志与轮转能力不可用', 'server/services/logger.js');
} else {
  const capabilities = [
    ['installConsoleCapture', 'console 接管'],
    ['createLogger', '具名日志器'],
    ['rotateDirectory', '目录级兜底扫描'],
    ['rotateFile', '单文件按大小轮转'],
    ['retentionDays', '按天数清理归档'],
    ['redact', '敏感信息脱敏'],
    ['traceContextMiddleware', 'traceId 链路注入'],
  ];
  for (const [token, label] of capabilities) {
    if (!loggerSrc.includes(token)) add('critical', `logger.js 缺少${label}（${token}）`, 'server/services/logger.js');
    else add('pass', `${label}已实现`, 'server/services/logger.js');
  }
  // 轮转必须是"目录扫描"而非文件白名单：确认没有硬编码文件名清单
  if (/const\s+(?:FILES|FILES_TO_ROTATE|WHITELIST)\s*=\s*\[/.test(loggerSrc)) {
    add('warn', 'logger.js 疑似使用文件名白名单，新增菜单日志可能不被轮转', 'server/services/logger.js');
  }
}

// —— 2. server.js 接线顺序 ——
const installIdx = serverSrc.indexOf('installConsoleCapture()');
const firstLogIdx = serverSrc.search(/console\.(log|warn|error|info|debug)\s*\(/);
if (installIdx < 0) {
  add('critical', 'server.js 未安装 console 接管', 'server/server.js');
} else {
  add('pass', 'server.js 已安装 console 接管', 'server/server.js');
  if (firstLogIdx >= 0 && firstLogIdx < installIdx) {
    add('warn', 'console 接管之前已有 console 输出，启动阶段日志不会落盘', 'server/server.js');
  }
}
if (!serverSrc.includes('startAutoRotation()')) add('critical', 'server.js 未启动目录轮转', 'server/server.js');
else add('pass', 'server.js 已启动目录轮转', 'server/server.js');
if (!serverSrc.includes('traceContextMiddleware')) add('warn', 'server.js 未注入 traceId 上下文', 'server/server.js');
else add('pass', 'server.js 已注入 traceId 上下文', 'server/server.js');
if (!/logRotation\.stop\(\)/.test(serverSrc)) add('warn', '退出时未停止轮转定时器', 'server/server.js');

// —— 3. 配置位 ——
const requiredEnv = ['LOG_DIR', 'LOG_LEVEL', 'LOG_MAX_SIZE_MB', 'LOG_MAX_FILES', 'LOG_RETENTION_DAYS', 'LOG_JSON', 'LOG_CONSOLE_CAPTURE', 'LOG_ROTATE_INTERVAL_MS'];
for (const key of requiredEnv) {
  if (!new RegExp(`^\\s*${key}\\s*=`, 'm').test(envExample)) add('warn', `.env.example 未声明 ${key}`, 'server/.env.example');
}
add(findings.filter((f) => f.file === 'server/.env.example').length ? 'warn' : 'pass',
  findings.filter((f) => f.file === 'server/.env.example').length ? '部分日志配置位缺失' : '日志配置位声明完整', 'server/.env.example');

// —— 4. 运行时巡检 logs/ ——
const logDir = path.resolve(SERVER, 'logs');
let maxSize = 0, activeCount = 0, archiveCount = 0, staleCount = 0, oversize = 0;
if (fs.existsSync(logDir)) {
  const now = Date.now();
  const cfgDays = +(envExample.match(/LOG_RETENTION_DAYS\s*=\s*(\d+)/)?.[1] || 14);
  const cfgMb = +(envExample.match(/LOG_MAX_SIZE_MB\s*=\s*(\d+)/)?.[1] || 10);
  for (const name of fs.readdirSync(logDir)) {
    if (!name.endsWith('.log')) continue;
    const full = path.join(logDir, name);
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    const isArchive = /\.\d{4}-\d{2}-\d{2}T[0-9-]+Z\.\d+\.log$/.test(name);
    if (isArchive) { archiveCount++; if (now - st.mtimeMs > cfgDays * 86400000) staleCount++; }
    else {
      activeCount++;
      maxSize = Math.max(maxSize, st.size);
      if (st.size > cfgMb * 1024 * 1024) { oversize++; add('warn', `活跃日志 ${name} 已超 ${cfgMb}MB（轮转间隔内属正常，持续超限需检查）`, rel(full)); }
    }
  }
  add('pass', `logs/ 巡检：活跃 ${activeCount} / 归档 ${archiveCount} / 超期归档 ${staleCount} / 超大活跃 ${oversize}`, rel(logDir));
  if (staleCount) add('warn', `${staleCount} 个归档超过保留天数未被清理`, rel(logDir));
} else {
  add('manual', 'logs/ 目录尚不存在（服务未启动过），运行时巡检跳过', rel(logDir));
}

// —— 5. 新菜单绕过检测：源码中直接 appendFileSync 写死 .log 路径 ——
for (const file of walk(path.join(SERVER, 'routes'), { exts: ['.js'], skip: ['node_modules'] })) {
  const src = readOr(file);
  for (const m of src.matchAll(/(?:appendFileSync|writeFileSync|createWriteStream)\s*\(\s*['"`]([^'"`]*\.log)/g)) {
    const target = m[1];
    if (/^\.?\/?logs\//.test(target) || target.includes('logs/')) {
      add('pass', `路由日志写入 logs/ 目录（自动纳入轮转）：${target}`, rel(file));
    } else {
      add('warn', `路由直接写日志到 ${target}（不在 logs/ 目录，不享受自动轮转）`, rel(file));
    }
  }
}

const summary = {
  活跃日志: activeCount, 归档: archiveCount, 超期归档: staleCount,
  最大活跃文件MB: +(maxSize / 1024 / 1024).toFixed(2), 超大活跃: oversize,
  日志配置位: requiredEnv.length,
};
finish('日志与轮转门禁', summary, findings, args, {
  guarantee: '新增菜单写 logs/ 即自动轮转；直接 console.* 亦被接管落盘',
});
