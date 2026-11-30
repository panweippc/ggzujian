/**
 * 统一日志服务（零依赖，Windows / Linux 同一套逻辑）
 *
 * 设计目标：让"以后新增菜单产生的日志"无需再写轮转代码——
 *   1) console.log/info/warn/error 被接管，自动落 logs/app.log
 *   2) 任何模块用 createLogger('xxx') 写 logs/xxx.log
 *   3) 启动定时扫描 logs/ 目录下**所有** .log 文件，按大小 + 天数轮转
 *      → 新菜单只要把日志写进 logs/，就自动纳入轮转，不需要改本文件
 *
 * 输出为 JSON Lines（ts/level/traceId/pid/msg），便于 Filebeat → Elasticsearch → Kibana 解析；
 * 终端仍按原样打印人类可读内容（pm2 / docker logs 可直接看）。
 *
 * 敏感信息脱敏：密码/令牌/身份证/手机号等 key 打码，避免落盘泄露。
 */
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_DIR = path.resolve(__dirname, '..');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
export const LOG_LEVELS = Object.keys(LEVELS);
const REDACT_KEYS = 'password|passwd|pwd|token|secret|authorization|cookie|idcard|id[-_]?card|mobile|phone';

/** Trace ID 上下文：与网关 traceMiddleware 联动，同请求链路的日志自动带 traceId */
const traceStore = new AsyncLocalStorage();
export function runWithTrace(traceId, fn) {
  return traceStore.run({ traceId: String(traceId || '-') }, fn);
}
export function currentTraceId() {
  return traceStore.getStore()?.traceId || '-';
}
/** 挂在 traceMiddleware 之后：把 req.traceId 注入异步上下文 */
export function traceContextMiddleware(req, _res, next) {
  return runWithTrace(req.traceId || req.headers?.['x-request-id'] || '-', () => next());
}

const positive = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

/** 读取配置；env 参数便于测试注入，生产走 process.env（字面量保留给 check-env 门禁识别） */
export function loadConfig(env = process.env) {
  const lvl = String(env.LOG_LEVEL || process.env.LOG_LEVEL || 'info').toLowerCase();
  return Object.freeze({
    dir: path.resolve(env.LOG_DIR || process.env.LOG_DIR || path.join(SERVER_DIR, 'logs')),
    level: LOG_LEVELS.includes(lvl) ? lvl : 'info',
    maxSizeMB: positive(env.LOG_MAX_SIZE_MB || process.env.LOG_MAX_SIZE_MB, 10),
    maxFiles: Math.floor(positive(env.LOG_MAX_FILES || process.env.LOG_MAX_FILES, 5)),
    retentionDays: positive(env.LOG_RETENTION_DAYS || process.env.LOG_RETENTION_DAYS, 14),
    json: String(env.LOG_JSON ?? process.env.LOG_JSON ?? 'true').toLowerCase() !== 'false',
    consoleCapture: String(env.LOG_CONSOLE_CAPTURE ?? process.env.LOG_CONSOLE_CAPTURE ?? 'true').toLowerCase() !== 'false',
    rotateIntervalMs: positive(env.LOG_ROTATE_INTERVAL_MS || process.env.LOG_ROTATE_INTERVAL_MS, 300000),
  });
}

/** 对字符串形态的敏感字段打码（覆盖 JSON 引号形式与 key=value 形式） */
export function redact(text) {
  let s = String(text);
  try {
    // JSON 引号形式："password":"xxx" → "password":"***"
    s = s.replace(new RegExp(`("(?:${REDACT_KEYS})"\\s*:\\s*)"(?:\\\\.|[^"\\\\])*"`, 'gi'), '$1"***"');
    // key=value 形式：token=xxx → token=***；前面须是行首/空白/引号，避免吃掉 JSON 引号
    s = s.replace(new RegExp(`(^|[\\s"'])((?:${REDACT_KEYS})\\s*=\\s*)([^\\s,;&"']+)`, 'gi'), '$1$2***');
  } catch { /* 正则构造失败时返回原文，不阻断日志 */ }
  return s;
}

function stringifyArg(a) {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return `${a.message}\n${a.stack || ''}`;
  try { return JSON.stringify(a); } catch { return String(a); }
}

export function formatArgs(args) {
  return args.map(stringifyArg).join(' ');
}

export function makeRecord(level, args) {
  return {
    ts: new Date().toISOString(),
    level,
    traceId: currentTraceId(),
    pid: process.pid,
    msg: redact(formatArgs(args)),
  };
}

function ensureDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch { /* 只读目录时降级为仅终端输出 */ }
}

/** 写入一条日志；echo=false 时只落文件（console 接管场景终端由原方法输出） */
function write(file, level, args, cfg, opts = {}) {
  if (LEVELS[level] < LEVELS[cfg.level]) return;
  const rec = makeRecord(level, args);
  const line = cfg.json ? JSON.stringify(rec) : `${rec.ts} [${rec.level}] [${rec.traceId}] ${rec.msg}`;
  try {
    ensureDir(cfg.dir);
    fs.appendFileSync(file, line + '\n');
  } catch { /* 日志写入失败绝不影响业务 */ }
  if (opts.echo !== false) {
    try { process.stdout.write(line + '\n'); } catch { /* ignore */ }
  }
  // 轻量节流：累计写入 64KB 才 stat 一次，避免每条日志都触发文件检查
  const acc = (pendingBytes.get(file) || 0) + Buffer.byteLength(line);
  pendingBytes.set(file, acc);
  if (acc >= 64 * 1024) {
    pendingBytes.set(file, 0);
    rotateFile(file, cfg);
  }
}
const pendingBytes = new Map();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ARCHIVE_RE = (base, ext) => new RegExp(`^${escapeRe(base)}\\.\\d{4}-\\d{2}-\\d{2}T[0-9-]+Z\\.\\d+${escapeRe(ext)}$`);

/**
 * 单文件轮转：超过 maxSizeMB → 改名归档（时间戳 + pid，Windows 下不会覆盖冲突）；
 * 再按保留份数与天数清理归档。返回本次动作，便于检测脚本与单测断言。
 */
export function rotateFile(file, cfg = loadConfig()) {
  const result = { file: path.basename(file), rotated: false, archived: '', removed: 0, error: '' };
  const ext = path.extname(file) || '.log';
  const base = path.basename(file, ext);
  try {
    if (!fs.existsSync(file)) return result;
    if (fs.statSync(file).size < cfg.maxSizeMB * 1024 * 1024) return result;
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const archived = path.join(cfg.dir, `${base}.${ts}.${process.pid}${ext}`);
    fs.renameSync(file, archived);
    result.rotated = true;
    result.archived = path.basename(archived);
  } catch (e) {
    result.error = e.message;
    return result;
  }
  try {
    const matcher = ARCHIVE_RE(base, ext);
    const now = Date.now();
    const archives = fs.readdirSync(cfg.dir)
      .filter((n) => matcher.test(n))
      .map((n) => ({ n, t: fs.statSync(path.join(cfg.dir, n)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
    for (let i = 0; i < archives.length; i++) {
      const stale = now - archives[i].t > cfg.retentionDays * 86400000;
      const excess = i >= cfg.maxFiles;
      if (stale || excess) {
        fs.unlinkSync(path.join(cfg.dir, archives[i].n));
        result.removed++;
      }
    }
  } catch { /* 清理失败不影响主流程 */ }
  return result;
}

/**
 * 目录级兜底轮转：扫描 logs/ 下所有 .log（含归档文件以外的新菜单日志）。
 * 这是"新增菜单无需再写轮转代码"的关键——只认目录，不认文件白名单。
 */
export function rotateDirectory(dir, cfg = loadConfig()) {
  const target = dir || cfg.dir;
  const results = [];
  try {
    ensureDir(target);
    const localCfg = { ...cfg, dir: target };
    for (const name of fs.readdirSync(target)) {
      if (!name.endsWith('.log')) continue;
      // 归档文件本身不再参与大小轮转，但仍受保留份数/天数清理
      if (/\.\d{4}-\d{2}-\d{2}T[0-9-]+Z\.\d+\.log$/.test(name)) continue;
      results.push(rotateFile(path.join(target, name), localCfg));
    }
  } catch { /* 目录不可读时静默跳过 */ }
  return results;
}

/** 启动定时轮转：立即扫一次 + 周期扫描；timer.unref 不阻止进程退出 */
export function startAutoRotation(cfg = loadConfig()) {
  const rotateNow = () => rotateDirectory(cfg.dir, cfg);
  const timer = setInterval(rotateNow, cfg.rotateIntervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  rotateNow();
  return { stop: () => clearInterval(timer), rotateNow };
}

/** 创建具名日志器：createLogger('billing') → logs/billing.log */
export function createLogger(name = 'app', cfg = loadConfig()) {
  const safe = path.basename(String(name)).replace(/[^\w.-]/g, '_');
  const file = path.join(cfg.dir, safe.endsWith('.log') ? safe : `${safe}.log`);
  const api = { file };
  for (const level of LOG_LEVELS) {
    api[level] = (...args) => write(file, level, args, cfg);
  }
  return api;
}

/**
 * 接管 console：终端保持原样输出，同时把内容按级别写入 logs/app.log。
 * 新菜单/路由直接 console.log 也会自动落盘并纳入轮转。
 */
export function installConsoleCapture(cfg = loadConfig()) {
  if (!cfg.consoleCapture) return () => {};
  if (globalThis.__starterConsoleCaptured) return globalThis.__starterConsoleCaptured.restore;
  const file = path.join(cfg.dir, 'app.log');
  const map = { log: 'info', info: 'info', warn: 'warn', error: 'error', debug: 'debug' };
  const orig = {};
  for (const [method, level] of Object.entries(map)) {
    orig[method] = console[method].bind(console);
    console[method] = (...args) => {
      write(file, level, args, cfg, { echo: false });
      orig[method](...args);
    };
  }
  const restore = () => {
    for (const m of Object.keys(orig)) console[m] = orig[m];
    delete globalThis.__starterConsoleCaptured;
  };
  globalThis.__starterConsoleCaptured = { restore };
  return restore;
}
