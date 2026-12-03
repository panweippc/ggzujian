/**
 * 开放平台（外部平台 → 我们）：总开关、API Key/scope 鉴权、接口目录、回显、配额。
 * 用 supertest 起最小 express app，mock pool 提供 api_keys 查询。
 */
import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import { createOpenRouter, OPEN_API_CATALOG } from '../routes/gateway-ext.js';

const ACCESS_KEY = 'ak_open_test';
const SECRET = 'open-api-secret';
const SECRET_HASH = crypto.createHash('sha256').update(SECRET).digest('hex');
const creds = { 'x-api-key': ACCESS_KEY, 'x-api-secret': SECRET };

function makeRow(overrides = {}) {
  return {
    accessKey: ACCESS_KEY, secretHash: SECRET_HASH, scopeList: JSON.stringify(['read']),
    expiresAt: null, status: 1, appName: 'partner-app', ...overrides,
  };
}

function makeApp({ enabled = true, rateMax = 100, row = makeRow() } = {}) {
  const pool = {
    execute: vi.fn(async (sql, params) => (
      String(sql).includes('api_keys') && params?.[0] === ACCESS_KEY
        ? [[row], []]
        : [[], []]
    )),
  };
  const app = express();
  app.use(express.json());
  app.use(createOpenRouter({ pool, enabled, rateMax, logger: { warn() {} } }));
  return { app, pool };
}

describe('开放平台目录与总开关', () => {
  it('声明式目录覆盖 ping / capabilities / echo', () => {
    const paths = OPEN_API_CATALOG.map((x) => x.path);
    expect(paths).toContain('/api/open/ping');
    expect(paths).toContain('/api/open/capabilities');
    expect(paths).toContain('/api/open/echo');
  });

  it('未显式开启时返回 404，不暴露接口存在性', async () => {
    const { app } = makeApp({ enabled: false });
    const r = await request(app).get('/api/open/ping').set(creds);
    expect(r.status).toBe(404);
    expect(r.body.success).toBe(false);
  });

  it('缺少 API Key 凭证 → 403', async () => {
    const { app } = makeApp();
    const r = await request(app).get('/api/open/ping');
    expect(r.status).toBe(403);
  });
});

describe('开放平台接口', () => {
  it('ping 返回 pong 并带时间戳', async () => {
    const { app } = makeApp();
    const r = await request(app).get('/api/open/ping').set(creds);
    expect(r.status).toBe(200);
    expect(r.body.data.pong).toBe(true);
    expect(r.body.data.at).toBeTruthy();
  });

  it('capabilities 返回目录与调用方已授 scope', async () => {
    const { app } = makeApp();
    const r = await request(app).get('/api/open/capabilities').set(creds);
    expect(r.status).toBe(200);
    expect(r.body.data.total).toBe(OPEN_API_CATALOG.length);
    expect(r.body.data.grantedScopes).toContain('read');
  });

  it('echo 回显请求体与鉴权主体', async () => {
    const { app } = makeApp();
    const r = await request(app).post('/api/open/echo').set(creds).send({ hello: 'world' });
    expect(r.status).toBe(200);
    expect(r.body.data.echo).toEqual({ hello: 'world' });
    expect(r.body.data.appName).toBe('partner-app');
  });

  it('scope 不足 → 403', async () => {
    const { app } = makeApp({ row: makeRow({ scopeList: JSON.stringify(['write']) }) });
    const r = await request(app).get('/api/open/ping').set(creds);
    expect(r.status).toBe(403);
    expect(r.body.message).toMatch(/权限/);
  });

  it('同一 accessKey 超过配额 → 429 且带 Retry-After', async () => {
    const { app } = makeApp({ rateMax: 2 });
    await request(app).get('/api/open/ping').set(creds).expect(200);
    await request(app).get('/api/open/ping').set(creds).expect(200);
    const r = await request(app).get('/api/open/ping').set(creds);
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeTruthy();
  });
});
