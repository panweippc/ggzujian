/**
 * 审计日志归档：dry-run 安全默认 / 文件与 manifest / 校验和 / 搜索
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createArchiveService } from '../services/audit-archive.js';

const logger = { info() {}, warn() {}, error() {} };
const rows = [
  { id: 1, action: 'LOGIN', username: 'alice', created_at: '2026-11-01 08:00:00' },
  { id: 2, action: 'DELETE_USER', username: 'bob', created_at: '2026-11-01 09:00:00' },
  { id: 3, action: 'EXPORT', username: 'carol', created_at: '2026-11-01 10:00:00' },
];

function makePool(data = rows) {
  const execute = vi.fn(async (sql, params = []) => {
    const s = String(sql).trim();
    if (s.startsWith('SELECT')) return [data, []];
    if (s.startsWith('DELETE')) return [{ affectedRows: params.length }, []];
    return [[], []];
  });
  return { execute };
}

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-archive-test-')); });
afterEach(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } });

describe('安全默认', () => {
  it('dryRun 默认 true：只统计，不写文件、不删数据（即使 purge=true）', async () => {
    const pool = makePool();
    const svc = createArchiveService({ pool, archiveDir: dir, logger });
    const result = await svc.archive({ beforeDate: '2026-11-02', purge: true });
    expect(result.dryRun).toBe(true);
    expect(result.purge).toBe(false);
    expect(result.count).toBe(3);
    expect(result.file).toBeNull();
    expect(result.purged).toBe(0);
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(pool.execute.mock.calls.some(([sql]) => /^DELETE/i.test(String(sql).trim()))).toBe(false);
    const selectSql = pool.execute.mock.calls[0][0];
    expect(selectSql).toContain('WHERE created_at < ?');
  });
});

describe('归档落盘', () => {
  it('生成 audit-YYYYMM.json.gz 与 manifest，sha256 与实际文件一致', async () => {
    const pool = makePool();
    const svc = createArchiveService({ pool, archiveDir: dir, logger });
    const result = await svc.archive({ beforeDate: '2026-11-02', dryRun: false });
    expect(path.basename(result.file)).toBe('audit-202611.json.gz');
    const gz = fs.readFileSync(result.file);
    const digest = crypto.createHash('sha256').update(gz).digest('hex');
    expect(result.manifest.sha256).toBe(digest);
    expect(gunzipSync(gz).toString('utf8')).toContain('DELETE_USER');

    const manifest = JSON.parse(fs.readFileSync(`${result.file}.manifest.json`, 'utf8'));
    expect(manifest).toMatchObject({ rows: 3, from: rows[0].created_at, to: rows[2].created_at, gzip: true });
    expect(manifest.sha256).toBe(digest);
    expect(result.purged).toBe(0);
  });

  it('只有 purge=true 才按主键删除，且发生在归档文件写入之后', async () => {
    const pool = makePool();
    const svc = createArchiveService({ pool, archiveDir: dir, logger });
    const result = await svc.archive({ beforeDate: '2026-11-02', dryRun: false, purge: true });
    expect(result.purged).toBe(3);
    const del = pool.execute.mock.calls.find(([sql]) => /^DELETE/i.test(String(sql).trim()));
    expect(del[0]).toContain('WHERE id IN (?,?,?)');
    expect(del[1]).toEqual([1, 2, 3]);
    expect(fs.existsSync(result.file)).toBe(true);
    expect(fs.existsSync(`${result.file}.manifest.json`)).toBe(true);
  });

  it('同月份重复归档自动追加序号，不覆盖已有文件', async () => {
    const svc = createArchiveService({ pool: makePool(), archiveDir: dir, logger });
    await svc.archive({ beforeDate: '2026-11-02', dryRun: false });
    const second = await svc.archive({ beforeDate: '2026-11-02', dryRun: false });
    expect(path.basename(second.file)).toBe('audit-202611-2.json.gz');
    expect(svc.listArchives()).toHaveLength(2);
  });
});

describe('归档检索', () => {
  it('queryArchive 解压后按关键词与时间范围搜索', async () => {
    const svc = createArchiveService({ pool: makePool(), archiveDir: dir, logger });
    await svc.archive({ beforeDate: '2026-11-02', dryRun: false });
    const hits = svc.queryArchive({ keyword: 'delete_user', limit: 10 });
    expect(hits.map((r) => r.id)).toEqual([2]);
    const ranged = svc.queryArchive({ from: '2026-11-01 09:00:00', to: '2026-11-01 10:00:00' });
    expect(ranged.map((r) => r.id)).toEqual([2, 3]);
    expect(svc.queryArchive({ keyword: '不存在', limit: 10 })).toEqual([]);
  });
});
