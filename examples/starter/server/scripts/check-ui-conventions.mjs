/**
 * UI 公共设置一致性门禁（零依赖）
 *
 * 检查 9 项公共约定是否在代码中落地，且新增代码没有绕过：
 *  1 分页大小   2 时间格式   3 空态与错误文案   4 状态色映射
 *  5 ID/操作列  6 数字金额   7 表单校验时机   8 导出文件名   9 后端响应码
 *
 * 规则：
 * - 公共模块 ui-defaults.ts 必须存在且导出全部约定符号（缺失 → critical）。
 * - 后端响应结构中间件必须挂载（缺失 → critical）。
 * - 新增页面硬编码 pageSize 字面量 / 裸 toLocaleString / 状态色三元 / 裸导出文件名 → warn（需引用公共函数）。
 * - 已知历史白名单登记在 WHITELIST，不属于违规；新代码不在白名单即告警。
 * 用法：node scripts/check-ui-conventions.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { WEB, ROOT, parseArgs, walk, rel, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file, line) => findings.push({ level, message, file: file ? rel(file) : '', line: line || 0 });

const UI_DEFAULTS = path.join(WEB, 'src/utils/ui-defaults.ts');
const RESPONSE_MW = path.join(ROOT, 'server/middleware/response-shape.js');
const SERVER_JS = path.join(ROOT, 'server/server.js');

// ---------- A. 公共模块与约定符号 ----------
const uiSrc = readOr(UI_DEFAULTS);
if (!uiSrc) {
  add('critical', '缺少前端公共设置模块 web/src/utils/ui-defaults.ts', UI_DEFAULTS);
} else {
  const required = [
    'PAGE_SIZE', 'formatDateTime', 'EMPTY_TEXT', 'statusTag', 'ID_COLUMN',
    'ACTION_COLUMN', 'formatAmount', 'buildExportFilename', 'RULE_TRIGGER_INPUT', 'CODE_OK',
  ];
  const missing = required.filter((k) => !new RegExp(`export\\s+(?:const|function)\\s+${k}\\b`).test(uiSrc));
  if (missing.length) add('critical', `ui-defaults.ts 缺少约定导出：${missing.join(', ')}`, UI_DEFAULTS);
  else add('pass', `公共模块齐备 ${required.length} 项约定导出`, UI_DEFAULTS);
}

// ---------- B. 后端统一响应码中间件 ----------
const respSrc = readOr(RESPONSE_MW);
const srvSrc = readOr(SERVER_JS);
if (!respSrc || !/responseShapeMiddleware/.test(respSrc)) {
  add('critical', '缺少统一响应结构中间件 response-shape.js', RESPONSE_MW);
} else if (!/app\.use\(responseShapeMiddleware\(\)\)/.test(srvSrc)) {
  add('critical', 'server.js 未挂载 responseShapeMiddleware（响应码无法统一补齐）', SERVER_JS);
} else {
  add('pass', '后端响应码中间件存在且已挂载', SERVER_JS);
}
if (!/app\.use\(apiNotFound\)/.test(srvSrc) || !/app\.use\(apiErrorHandler\)/.test(srvSrc)) {
  add('warn', 'server.js 未挂载统一 404 / 错误处理', SERVER_JS);
}

// ---------- C. 扫描前端是否绕过约定 ----------
// 白名单：历史遗留或合理特例（全局搜索取全量 / 首页取最新 1 条 / 演示数据）
const WHITELIST = [
  { re: /useGlobalSearch\.ts:.*pageSize:\s*100/, why: '全局搜索取前 100 条' },
  { re: /HomeView\.vue:.*pageSize:\s*1\b/, why: '首页取最新 1 条' },
  { re: /api\.ts:.*pageSize/, why: 'API 参数类型定义' },
  { re: /api\.ts:12:.*pageSize/, why: '顶层 API 参数类型定义' },
];
const inWhitelist = (loc) => WHITELIST.some((w) => w.re.test(loc));

const webFiles = walk(path.join(WEB, 'src'), { exts: ['.vue', '.ts'], skip: ['node_modules', 'dist'] });
let hardcodedPageSize = 0, bareLocale = 0, statusTernary = 0, bareExport = 0;
for (const file of webFiles) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const loc = rel(file) + ':' + (i + 1) + ' ' + line.trim();
    if (/ui-defaults\.ts/.test(loc)) return; // 公共模块自身不检查

    // 1. 硬编码 pageSize 字面量（排除 API 参数类型 & 白名单）
    const ps = line.match(/pageSize\s*=\s*ref\((\d+)\)|const\s+pageSize\s*=\s*(\d+)|pageSize:\s*(\d+)/);
    if (ps && !inWhitelist(loc) && !/p\?:/.test(line)) {
      hardcodedPageSize++;
      add('warn', `硬编码 pageSize=${ps[1] || ps[2] || ps[3]}，建议引用 PAGE_SIZE`, file, i + 1);
    }

    // 2. 裸 toLocaleString / toLocaleDateString（应走 formatDateTime）
    if (/toLocaleString\(|toLocaleDateString\(/.test(line) && !/formatDateTime/.test(line)) {
      bareLocale++;
      add('warn', '裸 toLocaleString 时间格式化，建议引用 formatDateTime', file, i + 1);
    }

    // 4. 状态色三元表达式（应走 statusTag）
    if (/row\.status\s*===/.test(line) && /\?\s*'(success|danger|warning|info)'/.test(line)) {
      statusTernary++;
      add('warn', '状态色硬编码三元，建议引用 statusTag()', file, i + 1);
    }

    // 8. 导出文件名手写时间戳（应走 buildExportFilename）
    if (/writeFile\(/.test(line) && /\$\{filename\}_\$\{|formatDate\(new Date\(\)\)/.test(line)) {
      bareExport++;
      add('warn', '导出文件名手写时间戳，建议引用 buildExportFilename（保留中文）', file, i + 1);
    }
  });
}
if (!hardcodedPageSize) add('pass', '分页大小无硬编码（全局搜索/首页特例已登记白名单）');
if (!bareLocale) add('pass', '时间格式化无裸 toLocaleString');
if (!statusTernary) add('pass', '状态色无硬编码三元');
if (!bareExport) add('pass', '导出文件名统一经 buildExportFilename（中文原样保留）');

const summary = {
  公共约定导出: uiSrc ? (uiSrc.match(/export\s+(?:const|function)\s/g) || []).length : 0,
  硬编码分页: hardcodedPageSize,
  裸时间格式化: bareLocale,
  状态色三元: statusTernary,
  裸导出文件名: bareExport,
  前端文件: webFiles.length,
};
finish('UI 公共设置一致性', summary, findings, args, { conventions: 9 });
