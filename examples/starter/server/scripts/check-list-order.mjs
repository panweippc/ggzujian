#!/usr/bin/env node
/**
 * 列表排序门禁（零依赖）：保证"数据记录列表最新在最上方"。
 *
 * 规则：
 *   1) 记录列表查询必须以 DESC 结尾（id DESC / createdAt DESC / 时间戳 DESC）
 *   2) 业务排序白名单（sort / 流程节点 id / 按名称分组）允许正序，但必须显式登记理由
 *   3) 新增列表查询若裸 ORDER BY id 且不在白名单 → critical，防止新菜单写出正序列表
 *
 * 用法：node scripts/check-list-order.mjs [--json] [--strict]
 */
import fs from 'node:fs';
import path from 'node:path';
import { SERVER, parseArgs, rel, finish, walk } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file = '', line = 0, detail = '') => findings.push({ level, message, file, line, detail });

// 业务排序白名单：匹配 "文件:行 ORDER BY 表达式"，允许非 DESC 的正序
// 每条必须带理由；新增正序查询必须显式加到这里并说明理由，否则门禁阻断。
const BUSINESS_ORDER = [
  { re: /base-data\.js:\d+.*ORDER BY sort, id/, why: '基础数据下拉选项按 sort 业务序' },
  { re: /common\.js:\d+.*ORDER BY category, sort, id/, why: '字典项按分类+sort 业务序' },
  { re: /common\.js:\d+.*dict_categories ORDER BY sort, id/, why: '字典分类按 sort 业务序' },
  { re: /system\.js:\d+.*ORDER BY sort, id/, why: '菜单树按 sort 业务序' },
  { re: /system\.js:\d+.*ORDER BY m\.sort/, why: '角色权限路径按菜单 sort 序' },
  { re: /platform\.js:\d+.*workflow_tasks.*ORDER BY id LIMIT 1/, why: '取下一个待办任务必须正序（FIFO）' },
  { re: /platform\.js:\d+.*workflow_tasks.*ORDER BY id'/, why: '流程节点按执行顺序' },
  { re: /enterprise\.js:\d+.*role_data_scope_rules ORDER BY role/, why: '数据范围规则按角色名分组' },
  { re: /platform\.js:\d+.*data_classification ORDER BY tableName,columnName/, why: '数据分级按表名列名展示' },
  { re: /recycle\.js:\d+.*ORDER BY module/, why: '回收站模块筛选项按名称' },
  { re: /screen\.js:\d+.*screen_widgets.*ORDER BY sort,id/, why: '大屏组件按布局顺序（sort）展示' },
  { re: /notification-rules\.js:\d+.*ORDER BY sort, id/, why: '通知规则按优先级 sort 展示' },
];

const isBusiness = (loc) => BUSINESS_ORDER.find((b) => b.re.test(loc));

let recordLists = 0, businessLists = 0, descLists = 0;
for (const file of walk(path.join(SERVER, 'routes'), { exts: ['.js'], skip: ['node_modules', 'generated'] })) {
  const name = path.basename(file);
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    // 只认 SELECT ... FROM ... ORDER BY（列表查询主句），跳过 COUNT 子查询
    if (!/\bSELECT\b/i.test(line) || !/\bFROM\b/i.test(line) || !/\bORDER\s+BY\b/i.test(line)) return;
    if (/COUNT\s*\(/i.test(line)) return;
    const lineNo = idx + 1;
    const loc = `${name}:${lineNo} ${line.trim()}`;
    const ord = line.match(/ORDER\s+BY\s+([^'"`]+)/i)?.[1]?.trim() || '';
    if (/DESC/i.test(ord)) {
      descLists++;
      add('pass', `记录列表倒序：${ord}`, rel(file), lineNo);
      return;
    }
    const biz = isBusiness(loc);
    if (biz) {
      businessLists++;
      add('pass', `业务排序（${biz.why}）：${ord}`, rel(file), lineNo);
      return;
    }
    // 统计聚合 class 也允许（如 GROUP BY ... ORDER BY cnt —— 这些本身带 DESC，上面已处理）
    recordLists++;
    add('critical', `列表查询未倒序且未登记业务理由：ORDER BY ${ord}`, rel(file), lineNo,
      '记录列表须 ... DESC；确需业务排序请在 BUSINESS_ORDER 登记并说明理由');
  });
}

const summary = {
  倒序列表: descLists, 业务排序: businessLists, 违规正序: recordLists,
  白名单条目: BUSINESS_ORDER.length,
};
finish('列表排序门禁', summary, findings, args, {
  guarantee: '记录列表一律最新在上；业务排序须显式登记理由',
});
