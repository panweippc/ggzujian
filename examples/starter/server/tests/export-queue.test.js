/**
 * 异步导出任务中心：状态流转 / CSV 转义 / 取消 / 过期清理 / 安全校验
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createExportQueue } from '../services/export-queue.js';

const logger = { info() {}, warn() {}, error() {} };
const auditRows = [{
  id: 1, action: 'LOGIN', username: 'alice', module: 'auth',
  ipAddress: '127.0.0.1', createdAt: '2026-12-01 10:00:00',
}];

function makePool(rows = auditRows) {
  return { execute: vi.fn(async () => [rows, []]) };
}

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-export-queue-')); });
afterEach(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } });

describe('submit / getJob / listJobs / runWorkerOnce', () => {
  it('queued → running → done 完整流转且落盘 CSV', async () => {
    const pool = makePool();
    const svc = createExportQueue({ pool, workDir: dir, logger });
    const submitted = svc.submit({ type: 'audit-log', params: {}, requestedBy: 'alice' });
    expect(submitted).toMatchObject({ success: true, code: 0 });
    expect(submitted.data.status).toBe('queued');

    const jobId = submitted.data.jobId;
    expect(svc.getJob(jobId).data).toMatchObject({ jobId, status: 'queued', progress: 0 });
    expect(svc.listJobs({ status: 'queued', requestedBy: 'alice' }).data).toHaveLength(1);

    const done = await svc.runWorkerOnce();
    expect(done.data).toMatchObject({ status: 'done', progress: 100, rows: 1 });
    expect(done.data.finishedAt).toBeTruthy();
    expect(done.data.downloadPath).toBe(`files/${jobId}.csv`);
    expect(fs.readFileSync(path.join(dir, done.data.downloadPath), 'utf8')).toContain('LOGIN');
    expect(svc.getJob(jobId).data.status).toBe('done');
    expect(svc.listJobs({ status: 'done' }).data).toHaveLength(1);

    const [sql, values] = pool.execute.mock.calls[0];
    expect(sql).toContain('FROM operation_logs');
    expect(sql).toContain('?');
    expect(values).toHaveLength(1);
  });

  it('没有 queued 任务时 runWorkerOnce 返回 data:null', async () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger });
    expect(await svc.runWorkerOnce()).toEqual({ success: true, code: 0, data: null });
  });

  it('查询失败写 error 并标记 failed', async () => {
    const pool = { execute: vi.fn(async () => { throw new Error('db down'); }) };
    const svc = createExportQueue({ pool, workDir: dir, logger });
    const { data } = svc.submit({ type: 'audit-log', params: {}, requestedBy: 'alice' });
    const failed = await svc.runWorkerOnce();
    expect(failed.data.status).toBe('failed');
    expect(failed.data.error).toContain('db down');
    expect(svc.getJob(data.jobId).data.status).toBe('failed');
  });
});

describe('CSV 转义', () => {
  it('逗号、双引号、换行均按 RFC4180 转义', async () => {
    const rows = [{
      id: 1,
      name: 'a,b',
      username: 'he said "hi"\nnext line',
      createdAt: '2026-12-01',
    }];
    const svc = createExportQueue({ pool: makePool(rows), workDir: dir, logger });
    svc.submit({
      type: 'generic-table',
      params: { table: 'users', columns: ['id', 'name', 'username', 'createdAt'], sortBy: 'id' },
      requestedBy: 'alice',
    });
    const done = await svc.runWorkerOnce();
    const csv = fs.readFileSync(path.join(dir, done.data.downloadPath), 'utf8');
    expect(csv).toContain('"a,b"');
    expect(csv).toContain('"he said ""hi""\nnext line"');
    expect(csv.split('\n')[0]).toBe('id,name,username,createdAt');
  });
});

describe('cancel / cleanupExpired', () => {
  it('取消后任务不再被 worker 取走，已结束任务不可重复取消', async () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger });
    const { data } = svc.submit({ type: 'audit-log', params: {}, requestedBy: 'alice' });
    const cancelled = svc.cancel(data.jobId);
    expect(cancelled.data.status).toBe('cancelled');
    expect(await svc.runWorkerOnce()).toEqual({ success: true, code: 0, data: null });
    expect(svc.cancel(data.jobId)).toMatchObject({ success: false, code: 409 });
  });

  it('按 ttl 清理过期任务 JSON 与结果文件', async () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger, ttlHours: 24 });
    const { data } = svc.submit({ type: 'audit-log', params: {}, requestedBy: 'alice' });
    const done = await svc.runWorkerOnce();
    const jobPath = path.join(dir, 'jobs', `${data.jobId}.json`);
    const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
    job.finishedAt = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    fs.writeFileSync(jobPath, JSON.stringify(job));

    expect(svc.cleanupExpired()).toMatchObject({ success: true, code: 0, data: { removed: 1 } });
    expect(fs.existsSync(jobPath)).toBe(false);
    expect(fs.existsSync(path.join(dir, done.data.downloadPath))).toBe(false);
    expect(svc.getJob(data.jobId)).toMatchObject({ success: false, code: 404 });
  });
});

describe('安全校验', () => {
  it('非法 type / requestedBy / 排序字段在提交期拒绝', () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger });
    expect(svc.submit({ type: '../evil', params: {}, requestedBy: 'alice' }))
      .toMatchObject({ success: false, code: 400 });
    expect(svc.submit({ type: 'audit-log', params: {}, requestedBy: 'bad user!' }))
      .toMatchObject({ success: false, code: 400 });
    expect(svc.submit({ type: 'audit-log', params: { sortBy: 'id; DROP TABLE users' }, requestedBy: 'alice' }))
      .toMatchObject({ success: false, code: 400 });
    expect(svc.submit({ type: 'audit-log', params: { order: 'asc; DROP' }, requestedBy: 'alice' }))
      .toMatchObject({ success: false, code: 400 });
    expect(svc.listJobs({ status: 'OR 1=1' })).toMatchObject({ success: false, code: 400 });
  });

  it('allowedRequesters 白名单生效', () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger, allowedRequesters: ['alice'] });
    expect(svc.submit({ type: 'audit-log', params: {}, requestedBy: 'alice' }).success).toBe(true);
    expect(svc.submit({ type: 'audit-log', params: {}, requestedBy: 'bob' }))
      .toMatchObject({ success: false, code: 400 });
  });

  it('getJob/cancel 拒绝越界 id，避免路径穿越', () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger });
    expect(svc.getJob('../../etc/passwd')).toMatchObject({ success: false, code: 404 });
    expect(svc.cancel('../jobs/evil')).toMatchObject({ success: false, code: 404 });
  });
});

describe('startWorker', () => {
  it('返回停止函数且不阻塞进程退出', () => {
    const svc = createExportQueue({ pool: makePool(), workDir: dir, logger });
    const stop = svc.startWorker(50);
    expect(typeof stop).toBe('function');
    stop();
  });
});
