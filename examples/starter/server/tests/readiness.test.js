/** 就绪探针：DB/配置依赖检查、503 降级、公开访问与外部依赖不实时探测。 */
import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import { createReadinessService } from '../services/readiness.js';

const GOOD_ENV = { JWT_SECRET: 'x'.repeat(32), REFRESH_SECRET: 'y'.repeat(32) };
const goodPool = { execute: vi.fn(async () => [[{ ok: 1 }], []]) };
const badPool = { execute: vi.fn(async () => { throw new Error('db down'); }) };

function appOf(svc) {
  const app = express();
  app.get('/api/ready', svc.handler);
  return app;
}

describe('readiness 检查', () => {
  it('DB 正常且配置完整 → ready', async () => {
    const svc = createReadinessService({ pool: goodPool, env: GOOD_ENV });
    const r = await svc.check();
    expect(r.ready).toBe(true);
    expect(r.status).toBe('ready');
    expect(r.checks.db).toBe(true);
    expect(r.checks.config).toBe(true);
  });

  it('DB 异常 → degraded 但不抛错', async () => {
    const svc = createReadinessService({ pool: badPool, env: GOOD_ENV });
    const r = await svc.check();
    expect(r.ready).toBe(false);
    expect(r.checks.db).toBe(false);
  });

  it('占位符密钥视为未配置', async () => {
    const svc = createReadinessService({
      pool: goodPool,
      env: { JWT_SECRET: '请替换为强随机密钥', REFRESH_SECRET: 'y'.repeat(32) },
    });
    const r = await svc.check();
    expect(r.checks.config).toBe(false);
    expect(r.ready).toBe(false);
  });

  it('外部依赖只报告配置状态，不做实时探测', async () => {
    const svc = createReadinessService({ pool: goodPool, env: { ...GOOD_ENV, EXTERNAL_API_URL: 'https://partner.example' } });
    const r = await svc.check();
    expect(r.checks.external).toMatchObject({ configured: true, checked: false });
    expect(goodPool.execute).toHaveBeenCalledTimes(1);
  });

  it('HTTP 200/503 与统一响应包络', async () => {
    const ok = await request(appOf(createReadinessService({ pool: goodPool, env: GOOD_ENV }))).get('/api/ready');
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ success: true, code: 0 });
    expect(ok.body.data.status).toBe('ready');

    const degraded = await request(appOf(createReadinessService({ pool: badPool, env: GOOD_ENV }))).get('/api/ready');
    expect(degraded.status).toBe(503);
    expect(degraded.body).toMatchObject({ success: false, code: 503 });
  });
});
