/**
 * B3 · API Key scope 鉴权：mock pool 注入，覆盖缺 key / 无效 key / 密钥错 / 禁用 / 过期 /
 * scope 不足 / 正常路径（两种凭证形态）/ 防重放。
 */
import crypto from 'node:crypto';
import { describe, it, expect, vi } from 'vitest';
import { createApiKeyAuth, requireScope } from '../middleware/api-key-auth.js';

const ACCESS_KEY = 'ak_unit_test_key';
const SECRET = 'unit-test-api-secret';
const SECRET_HASH = crypto.createHash('sha256').update(SECRET).digest('hex');
const quiet = { error() {} };

function makeRow(overrides = {}) {
  return {
    accessKey: ACCESS_KEY,
    secretHash: SECRET_HASH,
    scopeList: JSON.stringify(['read']),
    expiresAt: null,
    status: 1,
    ...overrides,
  };
}

function makeAuth(row = makeRow()) {
  const pool = { execute: vi.fn(async (_sql, params) => (params?.[0] === ACCESS_KEY ? [[row], []] : [[], []])) };
  return { pool, auth: createApiKeyAuth({ pool, logger: quiet }) };
}

function makeReq(headers = {}, method = 'GET', url = '/api/open/ping') {
  return { headers, method, originalUrl: url, url };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

async function runChain(middlewares, req) {
  const res = makeRes();
  for (const mw of middlewares) {
    let advanced = false;
    await mw(req, res, () => { advanced = true; });
    if (!advanced) return { res, passed: false };
  }
  return { res, passed: true };
}

const headerCreds = { 'x-api-key': ACCESS_KEY, 'x-api-secret': SECRET };

describe('API Key 鉴权 · 失败路径', () => {
  it('缺少凭证 → 403 统一包络', async () => {
    const { auth } = makeAuth();
    const { res, passed } = await runChain([auth], makeReq());
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ success: false, code: 403 });
  });

  it('未知 accessKey / 错误 secret → 403', async () => {
    const { auth } = makeAuth();
    expect((await runChain([auth], makeReq({ 'x-api-key': 'ak_unknown', 'x-api-secret': SECRET }))).res.statusCode).toBe(403);
    expect((await runChain([auth], makeReq({ ...headerCreds, 'x-api-secret': 'wrong-secret' }))).res.statusCode).toBe(403);
  });

  it('status=0 已禁用 → 403', async () => {
    const { auth } = makeAuth(makeRow({ status: 0 }));
    const { res } = await runChain([auth], makeReq(headerCreds));
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/禁用/);
  });

  it('expiresAt 已过期 → 403', async () => {
    const { auth } = makeAuth(makeRow({ expiresAt: '2020-01-01 00:00:00' }));
    const { res } = await runChain([auth], makeReq(headerCreds));
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/过期/);
  });

  it('scope 不足 → 403', async () => {
    const { auth } = makeAuth();
    const req = makeReq(headerCreds);
    const { res, passed } = await runChain([auth, requireScope('write')], req);
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toMatch(/权限/);
  });

  it('无鉴权结果直接使用 requireScope → 403', async () => {
    const { res, passed } = await runChain([requireScope('read')], makeReq());
    expect(passed).toBe(false);
    expect(res.statusCode).toBe(403);
  });
});

describe('API Key 鉴权 · 正常路径', () => {
  it('X-API-Key + X-API-Secret + requireScope(read) 放行并注入 req.apiKey', async () => {
    const { auth } = makeAuth();
    const req = makeReq(headerCreds);
    const { res, passed } = await runChain([auth, requireScope('read')], req);
    expect(passed).toBe(true);
    expect(res.statusCode).toBe(200);
    expect(req.apiKey).toMatchObject({ accessKey: ACCESS_KEY, scopes: ['read'] });
  });

  it('Authorization: Bearer ak_xxx:<secret> 简洁模式放行', async () => {
    const { auth } = makeAuth();
    const req = makeReq({ authorization: `Bearer ${ACCESS_KEY}:${SECRET}` });
    const { passed } = await runChain([auth, requireScope('read')], req);
    expect(passed).toBe(true);
  });

  it("scopeList 含 '*' 时任意 scope 放行", async () => {
    const { auth } = makeAuth(makeRow({ scopeList: '["*"]' }));
    const { passed } = await runChain([auth, requireScope('write')], makeReq(headerCreds));
    expect(passed).toBe(true);
  });

  it('防重放：时间戳+nonce+HMAC 签名通过；重放同一 nonce 被拒；过期时间戳被拒', async () => {
    const { auth } = makeAuth();
    const ts = String(Date.now());
    const nonce = 'nonce-1';
    const signature = crypto.createHmac('sha256', SECRET)
      .update(`${ts}|${nonce}|GET|/api/open/ping`).digest('hex');
    const signed = { ...headerCreds, 'x-api-timestamp': ts, 'x-api-nonce': nonce, 'x-api-signature': signature };

    const req1 = makeReq(signed);
    expect((await runChain([auth, requireScope('read')], req1)).passed).toBe(true);
    const replay = await runChain([auth, requireScope('read')], makeReq(signed));
    expect(replay.passed).toBe(false);
    expect(replay.res.body.message).toMatch(/nonce/);

    const staleTs = String(Date.now() - 10 * 60 * 1000);
    const staleSig = crypto.createHmac('sha256', SECRET)
      .update(`${staleTs}|nonce-2|GET|/api/open/ping`).digest('hex');
    const stale = await runChain([auth], makeReq({
      ...headerCreds, 'x-api-timestamp': staleTs, 'x-api-nonce': 'nonce-2', 'x-api-signature': staleSig,
    }));
    expect(stale.res.body.message).toMatch(/时间戳/);
  });
});
