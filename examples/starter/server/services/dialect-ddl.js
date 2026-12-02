/**
 * SQL DDL 方言转换器（零外部依赖，ESM）
 *
 * 让 dialects.js / check-compat.mjs 承诺的 PG 兼容性真正落地：
 * 基准 MySQL DDL 经本模块转换为 PG DDL 后再交给 pg 执行，绝不静默混跑。
 *
 * 转换规则：
 *   - INT AUTO_INCREMENT → SERIAL（BIGINT→BIGSERIAL、SMALLINT→SMALLSERIAL），反向回落
 *   - DATETIME ↔ TIMESTAMP；TINYINT(1) ↔ BOOLEAN；JSON ↔ JSONB
 *   - `ident` ↔ "ident"
 *   - ENGINE / DEFAULT CHARSET / COLLATE / 表级 COMMENT 子句剔除
 *   - 内联 KEY/INDEX 拆为独立 CREATE INDEX / ALTER TABLE ADD CONSTRAINT
 *   - MySQL 幂等补列（SET @ … PREPARE/EXECUTE）转为 TODO 注释，不静默执行
 *
 * API：generateDdl({ driver, schema })、supportedDrivers()
 * schema 可为 DDL 字符串、{ tables: [...] } 表定义对象，或省略（读取 server 下基准 DDL）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SQL_FILES } from '../scripts/sql-files.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');

/** 本模块支持的方言（与 dialects.js 中 PG 协议栈的驱动子集对齐） */
export function supportedDrivers() {
  return ['mysql', 'postgres'];
}

function assertDriver(driver) {
  const d = String(driver ?? '').toLowerCase();
  if (!supportedDrivers().includes(d)) {
    throw new Error(`不支持的方言 driver=${driver === undefined || driver === null ? '(空)' : driver}，仅支持 ${supportedDrivers().join(' / ')}`);
  }
  return d;
}

/** 读取 server 根目录的基准 MySQL DDL（唯一顺序来自 scripts/sql-files.mjs） */
function readBaseline() {
  return SQL_FILES.map((file) => {
    const full = path.join(serverDir, file);
    if (!fs.existsSync(full)) throw new Error(`基准 DDL 缺失：${full}`);
    return fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
  }).join('\n\n');
}

/** 粗判输入方言；无法判定时返回 null，由调用方按目标方向处理 */
function detectSource(sql) {
  if (/`|AUTO_INCREMENT|ENGINE\s*=|DEFAULT\s+CHARSET\s*=|\bDATETIME\b/i.test(sql)) return 'mysql';
  if (/\b(?:BIG|SMALL)?SERIAL\b|\bJSONB\b|\bBOOLEAN\b|"[\w]/i.test(sql)) return 'postgres';
  return null;
}

/** 把「类型 [NOT NULL] AUTO_INCREMENT」统一换为对应的 serial 类型 */
function toSerial(s) {
  return s.replace(/\b(BIGINT|SMALLINT|INT|INTEGER)\s+(NOT\s+NULL\s+)?AUTO_INCREMENT\b/gi,
    (_, type, nn) => {
      const serial = /BIGINT/i.test(type) ? 'BIGSERIAL' : /SMALLINT/i.test(type) ? 'SMALLSERIAL' : 'SERIAL';
      return serial + (nn ? ` ${nn}` : '');
    });
}

/** 单行转换：target=postgres 走 MySQL→PG，否则走 PG→MySQL */
function convertLine(line, target) {
  const trimmed = line.trim();
  if (!trimmed || /^--/.test(trimmed)) return line;
  let s = line;

  if (target === 'postgres') {
    s = s.replace(/`/g, '"')
      .replace(/\s+ENGINE\s*=\s*\w+/gi, '')
      .replace(/\s+(?:DEFAULT\s+)?CHARSET\s*=\s*\w+/gi, '')
      .replace(/\s+COLLATE\s*=\s*\w+/gi, '')
      .replace(/\s+COMMENT\s*=?\s*'[^']*'/gi, '')
      .replace(/\b(?:INT|INTEGER|BIGINT|TINYINT|SMALLINT)\s+UNSIGNED\b/gi, (m) => m.replace(/\s+UNSIGNED$/i, ''));
    s = toSerial(s).replace(/\bAUTO_INCREMENT\b/gi, '');
    s = s.replace(/\bTINYINT\s*\(\s*1\s*\)/gi, 'BOOLEAN')
      .replace(/\bTINYINT\b/gi, 'SMALLINT')
      .replace(/\bDATETIME\b/gi, 'TIMESTAMP')
      .replace(/\bJSON\b/gi, 'JSONB');
  } else {
    // PG → MySQL：只把成对的双引号标识符换成反引号，避免误伤字符串字面量
    s = s.replace(/"([A-Za-z_][\w$]*)"/g, '`$1`')
      .replace(/\bBIGSERIAL\b/gi, 'BIGINT AUTO_INCREMENT')
      .replace(/\bSMALLSERIAL\b/gi, 'SMALLINT AUTO_INCREMENT')
      .replace(/\bSERIAL\b/gi, 'INT AUTO_INCREMENT')
      .replace(/\bTIMESTAMP\b/gi, 'DATETIME')
      .replace(/\bBOOLEAN\b/gi, 'TINYINT(1)')
      .replace(/\bJSONB\b/gi, 'JSON')
      .replace(/\s+COMMENT\s*=?\s*'[^']*'/gi, '');
  }
  return s.replace(/[ \t]+$/, '');
}

/** 从 { tables: [...] } 渲染出基准 MySQL DDL，再复用同一条转换链路 */
function renderMysqlTables(tables) {
  return tables.map((table) => {
    const name = String(table?.name || '').replace(/[`"\s;]/g, '');
    if (!name) throw new Error('表定义缺少合法 name');
    const cols = (table.columns || []).map((col) => {
      const cname = String(col?.name || '').replace(/[`"\s;]/g, '');
      if (!cname) throw new Error(`表 ${name} 的列定义缺少合法 name`);
      let def = `\`${cname}\` ${col.type || 'VARCHAR(255)'}`;
      if (col.autoIncrement) def += ' AUTO_INCREMENT';
      if (col.notNull) def += ' NOT NULL';
      if (col.primaryKey) def += ' PRIMARY KEY';
      if (col.unique) def += ' UNIQUE';
      if (col.default !== undefined && col.default !== null) {
        def += ` DEFAULT ${typeof col.default === 'number' ? col.default : `'${String(col.default).replace(/'/g, "''")}'`}`;
      }
      return `  ${def}`;
    });
    if (!cols.length) throw new Error(`表 ${name} 没有列定义`);
    return `CREATE TABLE IF NOT EXISTS \`${name}\` (\n${cols.join(',\n')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`;
  }).join('\n\n');
}

/** 逐行转换整份脚本；CREATE TABLE 内联索引拆出、幂等补列降级为注释 */
function convertSqlText(sql, target) {
  const src = String(sql).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const out = [];
  const trailing = [];
  let inCreate = null;
  let inIdempotentNote = false;

  for (const raw of src.split('\n')) {
    const t = raw.trim();

    if (inCreate) {
      if (/^\)/.test(t)) {
        for (let i = out.length - 1; i >= 0; i -= 1) {
          if (out[i].trim()) { out[i] = out[i].replace(/,\s*$/, ''); break; }
        }
        out.push(');');
        trailing.push(...inCreate.defs);
        inCreate = null;
        continue;
      }
      const idx = t.match(/^(UNIQUE\s+)?(?:KEY|INDEX)\s+([\w]+)\s*\(([^)]+)\)/i);
      if (idx) {
        if (target === 'postgres') {
          const cols = idx[3].split(',').map((c) => c.trim().replace(/[`"]/g, '').toLowerCase()).join(', ');
          trailing.push(idx[1]
            ? `ALTER TABLE ${inCreate.table} ADD CONSTRAINT ${idx[2].toLowerCase()} UNIQUE (${cols});`
            : `CREATE INDEX ${idx[2].toLowerCase()} ON ${inCreate.table} (${cols});`);
        }
        continue;
      }
      const converted = convertLine(raw, target).replace(/,\s*$/, '');
      if (converted.trim()) out.push(converted.trimEnd() + ',');
      continue;
    }

    // CREATE TABLE ... LIKE ...：PG 用 (LIKE ... INCLUDING ALL)
    const like = raw.match(/^(\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?)([`"]?[\w.]+[`"]?)(\s+LIKE\s+)([`"]?[\w.]+[`"]?)(\s*;?\s*)$/i);
    if (like) {
      if (target === 'postgres') {
        const dst = like[2].replace(/`/g, '"');
        const srcTable = like[4].replace(/`/g, '"');
        out.push(`${like[1]}${dst} (LIKE ${srcTable} INCLUDING ALL);`);
      } else {
        out.push(raw);
      }
      continue;
    }

    const cm = raw.match(/^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"]?[\w.]+[`"]?)\s*\(\s*$/i);
    if (cm) {
      inCreate = { table: cm[1].replace(/`/g, target === 'postgres' ? '"' : '`'), defs: [] };
      out.push(convertLine(raw, target));
      continue;
    }

    // MySQL 幂等补列脚本在 PG 无等价写法：转成注释，绝不静默执行 MySQL 语法
    if (target === 'postgres' && /^\s*(SET\s+@|PREPARE\s|EXECUTE\s|DEALLOCATE\s)/i.test(raw)) {
      if (!inIdempotentNote) {
        out.push('-- TODO(真机校验): 以下 MySQL 幂等补列脚本需人工转写为 postgres 方言');
        inIdempotentNote = true;
      }
      out.push(`-- ${raw}`);
      continue;
    }
    inIdempotentNote = false;

    // 表级选项行（) ENGINE=...;）在 PG 下收窄为 );
    if (target === 'postgres' && /^\)\s*ENGINE\s*=/i.test(t)) {
      out.push(');');
      continue;
    }

    out.push(convertLine(raw, target));
  }

  if (inCreate) {
    for (let i = out.length - 1; i >= 0; i -= 1) {
      if (out[i].trim()) { out[i] = out[i].replace(/,\s*$/, ''); break; }
    }
    out.push(');');
    trailing.push(...inCreate.defs);
  }
  if (trailing.length) out.push('', '-- 由方言层从内联定义拆出的索引/约束', ...trailing);
  return out.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

/**
 * 生成目标方言 DDL。
 * @param {{driver:string, schema?:string|{tables:Array}, baseDir?:string}} options
 * @returns {string} 目标方言 SQL 文本
 */
export function generateDdl({ driver, schema } = {}) {
  const target = assertDriver(driver);
  let sql;
  if (typeof schema === 'string') {
    sql = schema;
  } else if (Array.isArray(schema)) {
    sql = renderMysqlTables(schema);
  } else if (schema && Array.isArray(schema.tables)) {
    sql = renderMysqlTables(schema.tables);
  } else if (schema === undefined || schema === null) {
    sql = readBaseline();
  } else {
    throw new Error('schema 必须是 DDL 字符串、{ tables: [...] } 对象或省略（读取基准 DDL）');
  }

  if (target === 'postgres') return convertSqlText(sql, 'postgres');
  return detectSource(sql) === 'postgres' ? convertSqlText(sql, 'mysql') : sql;
}

export default generateDdl;
