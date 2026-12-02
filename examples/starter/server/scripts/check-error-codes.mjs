/**
 * 错误码一致性门禁（零依赖）
 *
 * 检查项：
 *  1 数字错误码字典与响应中间件是否落地、是否启用字符串码归一化（缺失 → critical）
 *  2 路由源码中的 code: '...' 字符串业务码 → warn
 *  3 health 裸响应 res.json({status...}) → 登记为例外，不告警
 *  4 其他 res.json({status...}) 非包络响应 → warn
 *
 * 白名单例外：SSE、health、文件上传流、静态资源（合理场景不视为违规）。
 * 用法：node scripts/check-error-codes.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, walk, rel, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file, line) => findings.push({ level, message, file: file ? rel(file) : '', line: line || 0 });

/** 已登记的合理例外：匹配 "相对路径:行号 源码" */
const WHITELIST = [
  { label: 'SSE 事件流', re: /text\/event-stream|res\.write\(|\/sse\b/i },
  { label: 'health 探针', re: /\/api\/health\b|status:\s*['"]ok['"]/i },
  { label: '文件上传流', re: /upload\.(single|array|fields)\(|createReadStream\(|Content-Disposition/i },
  { label: '静态资源', re: /express\.static\(|sendFile\(/i },
];
const exemptOf = (loc) => WHITELIST.find((w) => w.re.test(loc));

// ---------- A. 字典与中间件 ----------
const serviceFile = path.join(SERVER, 'services/error-codes.js');
const serviceSrc = readOr(serviceFile);
const required = ['ERROR_CODES', 'codeOf', 'isNumericCode', 'normalizeCode', 'formatError'];
if (!serviceSrc) {
  add('critical', '缺少数字错误码字典 services/error-codes.js', serviceFile);
} else {
  const missing = required.filter((k) => !new RegExp(`export\\s+(?:const|function)\\s+${k}\\b`).test(serviceSrc));
  if (missing.length) add('critical', `错误码字典缺少导出：${missing.join(', ')}`, serviceFile);
  else add('pass', `错误码字典齐备 ${required.length} 项导出`, serviceFile);
}

const mwFile = path.join(SERVER, 'middleware/response-shape.js');
const mwSrc = readOr(mwFile);
if (!/normalizeCode/.test(mwSrc) || !/codeOf/.test(mwSrc)) {
  add('critical', 'response-shape.js 未接入字符串码归一化（codeOf / normalizeCode）', mwFile);
} else {
  add('pass', '响应中间件已归一化字符串业务码', mwFile);
}

// ---------- B. 路由源码扫描 ----------
const routeFiles = [
  ...walk(path.join(SERVER, 'routes'), { exts: ['.js'], skip: ['node_modules'] }),
  path.join(SERVER, 'server.js'),
];
let stringCodes = 0, bareEnvelopes = 0, healthExceptions = 0;
for (const file of routeFiles) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    const loc = `${rel(file)}:${i + 1} ${line.trim()}`;
    const exempt = exemptOf(loc);
    if (/code\s*:\s*['"]/.test(line)) {
      if (exempt) add('pass', `字符串码命中白名单例外（${exempt.label}）`, file, i + 1);
      else {
        stringCodes++;
        add('warn', '路由手写字符串业务码，应改用数字码（code: 403）', file, i + 1);
      }
    }
    if (/res\.json\(\{\s*status\s*:/.test(line)) {
      if (/\/api\/health\b|status:\s*['"]ok['"]/i.test(loc)) {
        healthExceptions++;
        add('pass', 'health 裸响应已登记为例外', file, i + 1);
      } else if (exempt) {
        add('pass', `非包络响应命中白名单例外（${exempt.label}）`, file, i + 1);
      } else {
        bareEnvelopes++;
        add('warn', 'res.json({status...}) 非统一包络响应，建议使用 success/code/data', file, i + 1);
      }
    }
  });
}
if (!stringCodes) add('pass', '路由源码无字符串业务码');
if (!bareEnvelopes) add('pass', '无未登记的非包络响应');

const summary = {
  路由文件: routeFiles.length,
  字符串码: stringCodes,
  非包络响应: bareEnvelopes,
  health例外: healthExceptions,
  白名单类别: WHITELIST.length,
};
finish('错误码一致性', summary, findings, args, { whitelist: WHITELIST.map((w) => w.label) });
