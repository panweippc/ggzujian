/**
 * 迁移脚本驱动分发轻量测试：用子进程跑 --dry-run，零外部依赖、不连数据库
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(serverDir, 'scripts', 'migrate.mjs');

function run(driver, extraArgs = []) {
  return spawnSync(process.execPath, [script, '--dry-run', ...extraArgs], {
    cwd: serverDir,
    encoding: 'utf8',
    env: { ...process.env, DB_NAME: 'migrate_test', DB_DRIVER: driver },
  });
}

describe('migrate.mjs 驱动分发', () => {
  it('mysql 默认路径 dry-run 列出源脚本且不连库', () => {
    const r = run('mysql');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('driver=mysql');
    expect(r.stdout).toContain('db.sql');
    expect(r.stdout).toContain('未连接数据库');
  });

  it('postgres dry-run 使用生成的方言 DDL', () => {
    const r = run('postgres');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('driver=postgres');
    expect(r.stdout).toContain('sql/dialect/postgres.sql');
  });

  it('postgres 下传入 MySQL 源脚本时明确拒绝', () => {
    const r = run('postgres', ['db.sql']);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/PG 迁移失败.*MySQL 方言/);
  });

  it('未知驱动明确报错', () => {
    const r = run('sqlite');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('不支持的 DB_DRIVER=sqlite');
  });
});
