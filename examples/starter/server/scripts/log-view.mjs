#!/usr/bin/env node
/**
 * 跨平台日志查看（Windows 无 tail）：node scripts/log-view.mjs [tail|list] [文件名] [行数]
 *   tail app 50       查看 logs/app.log 末 50 行（默认 50）
 *   tail security-alert 100
 *   list              列出 logs/ 下所有日志文件与大小
 * 不依赖任何外部命令，Windows / Linux 行为一致。
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, readOr } from './_check-utils.mjs';

const LOG_DIR = path.resolve(SERVER, 'logs');
const [action = 'list', name = 'app', rawLines = '50'] = process.argv.slice(2);

function resolveLog(name) {
  const file = name.endsWith('.log') ? name : `${name}.log`;
  return path.join(LOG_DIR, path.basename(file));
}

if (!fs.existsSync(LOG_DIR)) {
  console.log('logs/ 目录不存在（服务尚未启动）');
  process.exit(0);
}

if (action === 'list') {
  const rows = fs.readdirSync(LOG_DIR)
    .filter((n) => n.endsWith('.log'))
    .map((n) => {
      const st = fs.statSync(path.join(LOG_DIR, n));
      return { n, kb: +(st.size / 1024).toFixed(1), mtime: st.mtime.toLocaleString('zh-CN') };
    })
    .sort((a, b) => b.mtime.localeCompare(a.mtime));
  console.log(`=== ${LOG_DIR} ===`);
  for (const r of rows) console.log(`${r.n.padEnd(42)} ${String(r.kb).padStart(8)}KB  ${r.mtime}`);
  if (!rows.length) console.log('(空)');
} else if (action === 'tail') {
  const file = resolveLog(name);
  if (!fs.existsSync(file)) {
    console.log(`日志文件不存在：${path.relative(SERVER, file)}`);
    process.exit(0);
  }
  const lines = readOr(file).split(/\r?\n/).filter((l, i, a) => l !== '' || i < a.length - 1);
  const n = Math.max(1, Number(rawLines) || 50);
  const tail = lines.slice(-n);
  console.log(`=== ${path.relative(SERVER, file)} (末 ${tail.length} 行) ===`);
  for (const line of tail) console.log(line);
} else {
  console.log('用法：node scripts/log-view.mjs [tail|list] [文件名] [行数]');
}
