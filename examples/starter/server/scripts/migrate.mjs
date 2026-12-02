/**
 * 数据库版本化迁移工具（按 DB_DRIVER 分发：mysql2 / pg）
 * 用法：node scripts/migrate.mjs [--dry-run] [sql文件...]
 * 不传参数则按固定顺序迁移所有 SQL；已执行过的文件记录在 schema_migrations 表，自动跳过。
 *
 * DB_DRIVER=mysql（默认）：保持原 mysql2 逻辑，参数为 MySQL 源脚本（见 sql-files.mjs）。
 * DB_DRIVER=postgres：使用 pg 驱动；--dry-run 展示 sql/dialect/postgres.sql，
 *   实际执行时由 services/dialect-ddl.js 把基准 MySQL DDL 转成 PG DDL 再交给 pg；
 *   未安装 pg 时直接报错，转换后仍做方言断言，绝不把 MySQL SQL 静默跑在 PG 上。
 *
 * 示例：node scripts/migrate.mjs db.sql db-extend-system.sql
 *       DB_DRIVER=postgres node scripts/migrate.mjs --dry-run
 *
 * 前置：必须先配好 server/.env（至少 DB_NAME）；不想配置可跳过本脚本，
 *       直接用 mysql 命令导入 SQL，见 README「① 准备数据库」。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';
import { SQL_FILES } from './sql-files.mjs';
import { generateDdl } from '../services/dialect-ddl.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const files = args.filter((a) => a !== '--dry-run');
if (!files.length) files.push(...SQL_FILES);

const driver = String(process.env.DB_DRIVER || 'mysql').toLowerCase();
const fail = (msg) => { console.error(msg); process.exit(1); };

if (driver !== 'mysql' && driver !== 'postgres') {
  fail(`[驱动错误] 不支持的 DB_DRIVER=${driver}，仅支持 mysql / postgres。`);
}

// 前置检查：脚本依赖 .env 里的数据库配置，缺失时给出明确指引而不是抛连接错误
// --dry-run 只做静态校验，不连库，因此不要求 DB_NAME
if (!dryRun && !process.env.DB_NAME) {
  console.error('[前置检查失败] 未检测到 DB_NAME，无法连接数据库。');
  console.error('  请先执行：cp .env.example .env');
  console.error('  再在 .env 中填写 DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME。');
  console.error('  若不想配置 .env，可跳过本脚本，直接用 mysql 命令导入 SQL（见 README「① 准备数据库」）。');
  process.exit(1);
}

const checksumOf = (sql) => crypto.createHash('sha256').update(sql).digest('hex');
const resolveFile = (f) => (path.isAbsolute(f) ? f : path.join(process.cwd(), f));

/** PG 只允许方言 SQL：检测 MySQL 专属语法（忽略注释行），拒绝静默混跑 */
function assertPgDialect(sql, label) {
  const code = sql.split('\n').filter((line) => !/^\s*--/.test(line)).join('\n');
  const hit = code.match(/`|AUTO_INCREMENT|ENGINE\s*=|DATETIME|ON DUPLICATE KEY|^\s*SET\s+@/im);
  if (hit) {
    fail(`[PG 迁移失败] ${label} 含 MySQL 方言（${hit[0]}），拒绝在 PG 上执行。`
      + ' 请先运行 node scripts/generate-dialect-ddl.mjs 生成方言 DDL。');
  }
}

/** 解析本次迁移目标：默认 mysql 用源脚本，postgres 用生成的方言脚本 */
function plan() {
  if (driver === 'mysql') return files.map((f) => ({ label: f, file: resolveFile(f) }));
  const dialectFile = path.join(serverDir, 'sql', 'dialect', 'postgres.sql');
  if (files.length === SQL_FILES.length && files.every((f, i) => f === SQL_FILES[i])) {
    if (!fs.existsSync(dialectFile)) {
      fail('[PG 迁移失败] 缺少 sql/dialect/postgres.sql，PG 迁移需安装 pg 并生成方言 DDL'
        + '（node scripts/generate-dialect-ddl.mjs）。');
    }
    return [{ label: 'sql/dialect/postgres.sql', file: dialectFile }];
  }
  return files.map((f) => ({ label: f, file: resolveFile(f) }));
}

async function showDryRun(targets) {
  if (driver === 'postgres') {
    try { await import('pg'); }
    catch { fail('[PG 迁移失败] PG 迁移需安装 pg 并生成方言 DDL（npm i pg && npm run gen:ddl）。'); }
  }
  console.log(`[dry-run] driver=${driver} db=${process.env.DB_NAME || '(未配置)'} 共 ${targets.length} 个迁移目标`);
  for (const { label, file } of targets) {
    if (!fs.existsSync(file)) { console.log(`[dry-run][skip] ${label} 不存在`); continue; }
    const sql = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    if (driver === 'postgres') assertPgDialect(sql, label);
    console.log(`[dry-run][ok] ${label} ${sql.split('\n').length} 行 sha256=${checksumOf(sql)}`);
  }
  console.log('[dry-run] 未连接数据库、未执行任何写入');
}

/** MySQL 迁移：保持原有 mysql2 逻辑不变 */
async function runMysql(targets) {
  const mysql = (await import('mysql2/promise')).default;
  const pool = mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: +(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    multipleStatements: true,
  });
  try {
    await pool.execute(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        checksum CHAR(64) NOT NULL,
        appliedAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    for (const { label, file } of targets) {
      if (!fs.existsSync(file)) { console.log(`[skip] ${label} 不存在`); continue; }
      const sql = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      const checksum = checksumOf(sql);
      const [[done]] = await pool.execute('SELECT checksum FROM schema_migrations WHERE filename=?', [label]);
      if (done && done.checksum === checksum) {
        console.log(`[skip] ${label} 已迁移（校验一致）`);
        continue;
      }
      try {
        await pool.query(sql);
        await pool.execute(
          `INSERT INTO schema_migrations (filename, checksum) VALUES (?,?)
           ON DUPLICATE KEY UPDATE checksum=VALUES(checksum), appliedAt=NOW()`,
          [label, checksum]
        );
        console.log(`[ok]   ${label} 迁移成功`);
      } catch (e) {
        console.error(`[fail] ${label}: ${e.message}`);
        process.exitCode = 1;
        break;
      }
    }
  } finally {
    await pool.end();
  }
}

/** PostgreSQL 迁移：pg 驱动 + PG 方言 DDL，使用 $1/$2 占位符与 ON CONFLICT */
async function runPostgres(targets) {
  let pg;
  try {
    pg = await import('pg');
  } catch {
    fail('[PG 迁移失败] PG 迁移需安装 pg 并生成方言 DDL（npm i pg && npm run gen:ddl）。');
  }
  // 方言层真正落地：默认路径由 generateDdl 读取基准 MySQL DDL 转成 PG DDL；
  // 显式文件同样先过方言层。转换后再断言一次，确保绝不把 MySQL SQL 静默跑在 PG 上。
  let jobs;
  if (targets.length === 1 && targets[0].label === 'sql/dialect/postgres.sql') {
    const baseline = SQL_FILES.map((file) => {
      const full = resolveFile(file);
      if (!fs.existsSync(full)) fail(`[PG 迁移失败] ${file} 不存在，无法转换基准 DDL。`);
      return fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
    }).join('\n\n');
    jobs = [{ label: 'sql/dialect/postgres.sql', sql: generateDdl({ driver: 'postgres', schema: baseline }) }];
  } else {
    jobs = targets.map(({ label, file }) => {
      if (!fs.existsSync(file)) {
        fail(`[PG 迁移失败] ${label} 不存在。PG 迁移需安装 pg 并生成方言 DDL。`);
      }
      const sql = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
      return { label, sql: generateDdl({ driver: 'postgres', schema: sql }) };
    });
  }

  const pool = new pg.Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: +(process.env.DB_PORT || 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      appliedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    for (const { label, sql } of jobs) {
      assertPgDialect(sql, label);
      const checksum = checksumOf(sql);
      const { rows } = await pool.query('SELECT checksum FROM schema_migrations WHERE filename=$1', [label]);
      if (rows[0] && rows[0].checksum === checksum) {
        console.log(`[skip] ${label} 已迁移（校验一致）`);
        continue;
      }
      try {
        await pool.query(sql);
        await pool.query(
          `INSERT INTO schema_migrations (filename, checksum) VALUES ($1,$2)
           ON CONFLICT (filename) DO UPDATE SET checksum=EXCLUDED.checksum, appliedAt=CURRENT_TIMESTAMP`,
          [label, checksum]
        );
        console.log(`[ok]   ${label} 迁移成功`);
      } catch (e) {
        console.error(`[fail] ${label}: ${e.message}`);
        process.exitCode = 1;
        break;
      }
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const targets = plan();
  if (dryRun) return showDryRun(targets);
  if (driver === 'mysql') return runMysql(targets);
  return runPostgres(targets);
}

main().catch((e) => { console.error(e); process.exit(1); });
