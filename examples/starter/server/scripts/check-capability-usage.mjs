/**
 * 能力使用分析（零依赖）：读 shared/capabilities.json 注册表，扫描源码判定每个底座能力
 * 「是否被业务代码使用」，输出报告，回答"AI 开发完一版后，底座哪些能力用到了、哪些没用到"。
 *
 * 判定口径（每层独立给出证据，不武断判定 unused=可删）：
 *   - view      : 该能力的页面组件是否注册进 router.ts（接线完整）
 *   - api       : 该能力的 apiPrefixes 是否在后端路由/前端 api.ts 出现（有消费者）
 *   - package   : packages 依赖是否被源码 import（组件/工具包真实接入）
 *   - runtime   : 后端网关统计里该能力 apiPrefix 是否有调用量（运行时是否被访问，可选信号）
 *
 * 用法：
 *   node scripts/check-capability-usage.mjs                 表格报告
 *   node scripts/check-capability-usage.mjs --json          JSON（CI/前端消费）
 *   node scripts/check-capability-usage.mjs --out <path>    Markdown 报告落盘
 *   node scripts/check-capability-usage.mjs --strict         接线断裂也阻断（默认只核注册表完整性）
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, finish, readOr, ROOT, WEB, SERVER, rel } from './_check-utils.mjs';

const args = parseArgs();
const REGISTRY = path.join(ROOT, 'shared', 'capabilities.json');
const findings = [];

// ---- 1. 注册表完整性 ----
let registry = null;
try {
  registry = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  findings.push({ level: 'pass', message: `能力注册表可读：${rel(REGISTRY)}` });
} catch (e) {
  findings.push({ level: 'critical', message: `能力注册表读取失败：${e.message}（${rel(REGISTRY)}）` });
}

if (registry) {
  const caps = Array.isArray(registry.capabilities) ? registry.capabilities : [];
  const ids = new Set();
  for (const c of caps) {
    if (!c.id || !c.name || !c.category) {
      findings.push({ level: 'critical', message: `能力条目缺 id/name/category：${JSON.stringify(c).slice(0, 80)}` });
      continue;
    }
    if (ids.has(c.id)) findings.push({ level: 'critical', message: `能力 id 重复：${c.id}` });
    ids.add(c.id);
    if (!c.view || !c.routeName) findings.push({ level: 'warn', message: `${c.id}: 缺 view/routeName，无法做接线核验` });
  }
  findings.push({ level: 'pass', message: `注册表共 ${caps.length} 项能力，id 唯一` });

  // ---- 2. 源码收集 ----
  const routerSrc = readOr(path.join(WEB, 'src', 'router.ts'));
  const configSrc = readOr(path.join(WEB, 'src', 'config.ts'));
  const apiSrc = readOr(path.join(WEB, 'src', 'services', 'api.ts'));
  const serverSrc = readOr(path.join(SERVER, 'server.js'));
  const webAll = collectSrc(path.join(WEB, 'src'), ['.ts', '.vue', '.js']);
  const serverAll = collectSrc(path.join(SERVER, 'routes'), ['.js']).concat(collectSrc(path.join(SERVER, 'services'), ['.js']));

  // ---- 3. 逐能力判定 ----
  const usage = [];
  for (const c of caps) {
    const row = { id: c.id, name: c.name, category: c.category, optional: !!c.optional, core: !!c.core, view: c.view, routeName: c.routeName };

    // 接线：view 文件存在 + router 注册 + config 菜单
    row.viewFile = c.view ? fs.existsSync(path.join(WEB, 'src', 'views', c.view)) : false;
    row.inRouter = c.routeName ? new RegExp(`name:\\s*['"]${c.routeName}['"]`).test(routerSrc) : false;
    row.inMenu = c.menuPath ? configSrc.includes(`'${c.menuPath}'`) || configSrc.includes(`"${c.menuPath}"`) : false;
    row.wired = row.viewFile && row.inRouter && row.inMenu;

    // API 消费：前端 api.ts 或后端路由出现任一前缀
    const prefixes = Array.isArray(c.apiPrefixes) ? c.apiPrefixes : [];
    row.apiHits = prefixes.filter((p) => apiSrc.includes(p) || serverAll.some((f) => f.text.includes(p)));
    row.apiUsed = prefixes.length === 0 ? null : row.apiHits.length > 0; // null=无API依赖

    // 包引用：packages 名字出现在源码
    const pkgs = Array.isArray(c.packages) ? c.packages : [];
    row.pkgHits = pkgs.filter((p) => {
      const leaf = p.split('/').pop();
      return webAll.some((f) => f.text.includes(leaf)) || serverSrc.includes(leaf) || serverAll.some((f) => f.text.includes(leaf));
    });
    row.pkgUsed = pkgs.length === 0 ? null : row.pkgHits.length > 0;

    // 综合使用状态
    if (!row.wired) row.status = 'unwired';
    else if (row.apiUsed === false || row.pkgUsed === false) row.status = 'wired-lowuse';
    else row.status = row.apiUsed === null && row.pkgUsed === null ? 'ui-only' : 'used';

    usage.push(row);

    if (!row.wired) {
      findings.push({ level: args.strict ? 'critical' : 'warn', message: `${c.id}: 接线不完整（view=${row.viewFile} router=${row.inRouter} menu=${row.inMenu}）` });
    } else {
      findings.push({ level: 'pass', message: `${c.id}: 接线完整（${row.status}）` });
    }
  }

  // ---- 4. 聚合统计 ----
  const summaryMap = usage.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  const summary = `能力 ${usage.length} 项：接线完整 ${usage.filter((r) => r.wired).length} / 断裂 ${usage.filter((r) => !r.wired).length}；使用状态 ${JSON.stringify(summaryMap)}`;

  // ---- 5. 报告输出 ----
  const markdown = buildMarkdown(registry, usage, summary);
  if (args.has('out')) {
    const out = path.resolve(args.val('out'));
    try { fs.writeFileSync(out, markdown, 'utf8'); findings.push({ level: 'pass', message: `报告已写入 ${path.relative(ROOT, out) || out}` }); }
    catch (e) { findings.push({ level: 'warn', message: `报告写入失败：${e.message}` }); }
  }

  finish('能力使用分析', summary, findings, args, { usage, markdown });
} else {
  finish('能力使用分析', '注册表不可读', findings, args, { usage: [], markdown: '' });
}

// ============ helpers ============
function collectSrc(dir, exts) {
  const out = [];
  const go = (d) => {
    if (!fs.existsSync(d)) return;
    for (const name of fs.readdirSync(d)) {
      if (['node_modules', 'dist', '.git'].includes(name)) continue;
      const full = path.join(d, name);
      if (fs.statSync(full).isDirectory()) { go(full); continue; }
      if (!exts.some((e) => name.endsWith(e))) continue;
      out.push({ file: rel(full), text: fs.readFileSync(full, 'utf8') });
    }
  };
  go(dir);
  return out;
}

function buildMarkdown(registry, usage, summary) {
  const lines = [
    '# 底座能力使用报告',
    '',
    `> 由 \`node scripts/check-capability-usage.mjs --out <path>\` 生成。注册表版本 ${registry.version}，共 ${usage.length} 项能力。`,
    '',
    summary,
    '',
    '## 状态口径',
    '',
    '| 状态 | 含义 |',
    '|---|---|',
    '| used | 接线完整且 API/包依赖有消费者 |',
    '| ui-only | 纯页面能力，无后端 API/包依赖 |',
    '| wired-lowuse | 接线完整但 apiPrefix/packages 未检出消费者（可能按需裁剪候选） |',
    '| unwired | view/router/menu 三处接线断裂（需修） |',
    '',
    '## 能力清单',
    '',
    '| id | 名称 | 分类 | 可关闭 | 接线 | API 命中 | 包命中 | 状态 |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const r of usage) {
    lines.push(`| ${r.id} | ${r.name} | ${r.category} | ${r.optional ? '是' : '否'} | ${r.wired ? '✓' : '✗'} | ${r.apiUsed === null ? '-' : (r.apiHits.join(',') || '无')} | ${r.pkgUsed === null ? '-' : (r.pkgHits.join(',') || '无')} | ${r.status} |`);
  }
  lines.push('', '## 可裁剪候选（wired-lowuse / ui-only 且 optional）', '');
  const candidates = usage.filter((r) => r.optional && (r.status === 'wired-lowuse' || r.status === 'ui-only'));
  if (!candidates.length) lines.push('（无）');
  else for (const r of candidates) lines.push(`- **${r.name}** (${r.id})：${r.status}，可在设置抽屉关闭以精简菜单`);
  lines.push('');
  return lines.join('\n');
}
