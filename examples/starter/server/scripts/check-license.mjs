#!/usr/bin/env node
/**
 * 许可证基座门禁（零依赖）：校验仓库自身授权文本、包声明一致性与依赖许可证风险。
 *
 * 检查项：
 *   1) 根 LICENSE 为 MIT 全文、NOTICE 与授权说明存在
 *   2) package.json 的 license 字段：必须声明且为宽松许可证，与仓库 MIT 一致
 *   3) 依赖许可证：AGPL/GPL/SSPL/CC-BY-NC/BSL → critical；弱 Copyleft/缺声明 → warn
 *      缺声明可用 --allow-list name 或 name@version 显式豁免
 *   4) 法律结论、贡献协议、xlsx 版本策略 → manual（显式人工，不静默通过）
 *
 * 用法：node scripts/check-license.mjs [--json] [--strict] [--allow-list busboy,ms@0.7.1]
 * 说明：许可证字段来自包自身声明，本门禁不构成法律意见。
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, ROOT, WEB, parseArgs, readOr, finish } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '') => findings.push({ level, message, file });
const REPO = path.resolve(ROOT, '../..'); // examples/starter -> 仓库根

// ---------- 1) 自身授权文本 ----------
const LICENSE = path.join(REPO, 'LICENSE');
const NOTICE = path.join(REPO, 'NOTICE');
const GUIDE = path.join(REPO, 'docs', '许可证与授权说明.md');
const licenseText = readOr(LICENSE);

const MIT_MARKERS = [
  'MIT License',
  'Permission is hereby granted, free of charge',
  'The above copyright notice and this permission notice shall be included',
  'THE SOFTWARE IS PROVIDED "AS IS"',
];
if (!fs.existsSync(LICENSE)) {
  add('critical', '仓库根缺少 LICENSE 文件', 'LICENSE');
} else {
  const missing = MIT_MARKERS.filter((m) => !licenseText.includes(m));
  if (missing.length) add('critical', `LICENSE 非完整 MIT 全文，缺少 ${missing.length} 处关键条款`, 'LICENSE');
  else add('pass', 'LICENSE 为完整 MIT 全文', 'LICENSE');
  if (/Copyright \(c\) \d{4} panweippc/i.test(licenseText)) add('pass', 'LICENSE 版权行声明 panweippc', 'LICENSE');
  else add('warn', 'LICENSE 版权行未按 panweippc 声明', 'LICENSE');
}
if (!fs.existsSync(NOTICE)) add('critical', '仓库根缺少 NOTICE 文件', 'NOTICE');
else if (/MIT License/i.test(readOr(NOTICE)) && /Copyright/i.test(readOr(NOTICE))) add('pass', 'NOTICE 含版权与 MIT 引用', 'NOTICE');
else add('warn', 'NOTICE 缺少版权或 MIT 引用', 'NOTICE');

if (!fs.existsSync(GUIDE)) add('warn', '缺少 docs/许可证与授权说明.md', 'docs/许可证与授权说明.md');
else if (/二次开发|商用/.test(readOr(GUIDE))) add('pass', '授权说明覆盖二次开发与商用边界', 'docs/许可证与授权说明.md');
else add('warn', '授权说明未覆盖二次开发与商用边界', 'docs/许可证与授权说明.md');

// ---------- 2) 自有包 license 字段 ----------
const PERMISSIVE = /^(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|0BSD|Unlicense)$/i;
const HIGH_RISK = /(AGPL|(?<!LGPL)\bGPL[- ]?[123]\b|SSPL|CC[- ]BY[- ]NC|Business Source License)/i;
const PACKAGES = [
  ['仓库根', path.join(REPO, 'package.json')],
  ['auth-kit', path.join(REPO, 'packages', 'auth-kit', 'package.json')],
  ['admin-ui', path.join(REPO, 'packages', 'admin-ui', 'package.json')],
  ['starter/server', path.join(SERVER, 'package.json')],
  ['starter/web', path.join(WEB, 'package.json')],
];
let declared = 0;
for (const [label, file] of PACKAGES) {
  if (!fs.existsSync(file)) { add('warn', `${label} 缺少 package.json`, file); continue; }
  let pkg;
  try { pkg = JSON.parse(readOr(file)); } catch (e) { add('warn', `${label} package.json 解析失败：${e.message}`, file); continue; }
  const lic = String(pkg.license || '').trim();
  if (!lic) {
    add('critical', `${label} 未声明 license 字段`, file);
  } else if (HIGH_RISK.test(lic)) {
    add('critical', `${label} 使用高风险许可证 ${lic}`, file);
  } else if (!PERMISSIVE.test(lic)) {
    add('warn', `${label} 的许可证 ${lic} 不在宽松白名单内`, file);
  } else if (!/^MIT$/i.test(lic)) {
    add('warn', `${label} 的许可证 ${lic} 与仓库 MIT 不一致`, file);
  } else {
    declared++;
    add('pass', `${label} 声明 MIT`, file);
  }
}

// ---------- 3) 依赖许可证 ----------
const components = new Map();
function addComponent(pkg, source) {
  if (!pkg?.name || !pkg?.version) return;
  const key = `${pkg.name}@${pkg.version}`;
  if (!components.has(key)) components.set(key, { name: pkg.name, version: pkg.version, license: pkg.license || null, source });
}
try {
  const lock = JSON.parse(readOr(path.join(SERVER, 'package-lock.json'), '{}'));
  for (const [p, v] of Object.entries(lock.packages || {})) {
    if (!p.startsWith('node_modules/')) continue;
    addComponent({ name: v.name || p.slice('node_modules/'.length), version: v.version, license: v.license }, 'server-lock');
  }
} catch (e) { add('warn', `server/package-lock.json 解析失败：${e.message}`, 'server/package-lock.json'); }

for (const [dir, source] of [[SERVER, 'server'], [WEB, 'web']]) {
  const nm = path.join(dir, 'node_modules');
  if (!fs.existsSync(nm)) continue;
  for (const entry of fs.readdirSync(nm)) {
    if (entry.startsWith('.')) continue;
    const targets = entry.startsWith('@')
      ? fs.readdirSync(path.join(nm, entry)).map((x) => path.join(nm, entry, x))
      : [path.join(nm, entry)];
    for (const t of targets) {
      const pj = path.join(t, 'package.json');
      if (!fs.existsSync(pj)) continue;
      try {
        const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
        const key = `${j.name}@${j.version}`;
        if (components.has(key) && !components.get(key).license && j.license) components.get(key).license = j.license;
        else addComponent(j, source);
      } catch { /* 单包解析失败不影响整体 */ }
    }
  }
}

const allow = new Set(String(args.val('allow-list', '')).split(',').map((x) => x.trim()).filter(Boolean));
const WEAK_COPYLEFT = /(LGPL|MPL|EPL|CDDL)/i;
let highRisk = 0, missing = 0, exempted = 0;
for (const c of components.values()) {
  const lic = String(c.license || '');
  const id = `${c.name}@${c.version}`;
  if (!lic || /UNLICENSED/i.test(lic)) {
    const base = c.name.split('/').pop(); // 兼容 connect/node_modules/ms 这类嵌套名
    const exempt = allow.has(c.name) || allow.has(base) || allow.has(id) || allow.has(`${base}@${c.version}`);
    if (exempt) { exempted++; add('pass', `${id} 缺许可证声明，已按白名单豁免`, c.source); }
    else { missing++; add('warn', `${id} 未声明许可证（可用 --allow-list 豁免）`, c.source); }
  } else if (HIGH_RISK.test(lic)) {
    highRisk++; add('critical', `${id} 使用高风险许可证 ${lic}`, c.source);
  } else if (WEAK_COPYLEFT.test(lic) && !/\bOR\s+(Apache|MIT|BSD)/i.test(lic)) {
    add('warn', `${id} 使用弱 Copyleft 许可证 ${lic}（需确认分发合规）`, c.source);
  }
}

// ---------- 4) 人工事项 ----------
add('manual', 'MIT 是否为最终对外授权、客户合同知识产权条款需法务复核');
add('manual', '贡献者协议（CLA）/ 职务作品归属需制度确认');
add('manual', 'xlsx@0.18.5 的安全告警与版本策略需单独决策（许可证合规 ≠ 漏洞合规）');

finish('许可证基座', {
  licenseText: fs.existsSync(LICENSE),
  declaredPackages: declared,
  components: components.size,
  highRiskLicenses: highRisk,
  missingLicenses: missing,
  exemptedLicenses: exempted,
}, findings, args, {
  disclaimer: '许可证来自包自身声明，本门禁不构成法律意见；最终合规需法务与制度复核（manual）',
});
