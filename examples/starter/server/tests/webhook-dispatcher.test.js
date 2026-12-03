/**
 * Webhook 双向底座：签名算法、出站投递头、入站验签（HMAC / 共享令牌）与默认关闭策略。
 */
import crypto from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi } from 'vitest';
import {
  signPayload, verifySignature, dispatchWebhook, createWebhookInboundRouter,
} from '../services/webhook-dispatcher.js';

const SECRET = 'webhook-signing-secret';
const EVENT = 'order.created';

function makePool({ secret = null, enabled = 1 } = {}) {
  return {
    execute: vi.fn(async (sql, params) => {
      const s = String(sql);
      if (s.includes('event_subscriptions') && s.includes('SELECT')) {
        return [[secret ? { id: 1, eventKey: EVENT, targetUrl: 'https://example.com/hook', secret, enabled } : null].filter(Boolean), []];
      }
      return [[], []];
    }),
  };
}

function makeApp(opts = {}) {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); } }));
  app.use(createWebhookInboundRouter({ logger: { warn() {} }, ...opts }));
  return app;
}

describe('Webhook 签名', () => {
  it('signPayload 输出 sha256=<hex>', () => {
    const sig = signPayload('{"a":1}', SECRET);
    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    const expected = crypto.createHmac('sha256', SECRET).update('{"a":1}').digest('hex');
    expect(sig).toBe(`sha256=${expected}`);
  });

  it('verifySignature 正确签名通过，错误密钥/篡改负载拒绝', () => {
    const body = '{"orderId":42}';
    const sig = signPayload(body, SECRET);
    expect(verifySignature(body, SECRET, sig)).toBe(true);
    expect(verifySignature(body, 'wrong-secret', sig)).toBe(false);
    expect(verifySignature('{"orderId":43}', SECRET, sig)).toBe(false);
    expect(verifySignature(body, SECRET, '')).toBe(false);
  });
});

describe('Webhook 出站', () => {
  it('dispatchWebhook 复用 client.call 并带事件头与签名', async () => {
    const call = vi.fn(async () => ({ ok: true, status: 200, attempts: 1 }));
    const payload = JSON.stringify({ orderId: 42 });
    const r = await dispatchWebhook({
      client: { call }, targetUrl: 'https://partner.example/hook',
      secret: SECRET, eventKey: EVENT, payload,
    });
    expect(r.ok).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
    const args = call.mock.calls[0][0];
    expect(args.method).toBe('POST');
    expect(args.body).toBe(payload);
    expect(args.headers['X-Event']).toBe(EVENT);
    expect(args.headers['X-Signature']).toBe(signPayload(payload, SECRET));
    expect(args.headers['X-Webhook-Delivery']).toBeTruthy();
  });

  it('缺少 client 或 targetUrl 时抛错', async () => {
    await expect(dispatchWebhook({ targetUrl: 'https://x', eventKey: EVENT })).rejects.toThrow(/external-client/);
    await expect(dispatchWebhook({ client: { call() {} }, eventKey: EVENT })).rejects.toThrow(/targetUrl/);
  });
});

describe('Webhook 入站', () => {
  it('未启用时返回 404', async () => {
    const app = makeApp({ enabled: false });
    const r = await request(app).post(`/webhook/${EVENT}`).send({ a: 1 });
    expect(r.status).toBe(404);
  });

  it('签名正确 → 200 并写审计', async () => {
    const pool = makePool({ secret: SECRET });
    const app = makeApp({ enabled: true, pool, secrets: { decrypt: (v) => v } });
    const body = JSON.stringify({ orderId: 42 });
    const r = await request(app)
      .post(`/webhook/${EVENT}`)
      .set('X-Signature', signPayload(body, SECRET))
      .set('Content-Type', 'application/json')
      .send(body);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ accepted: true, eventKey: EVENT, verifiedBy: 'signature' });
    expect(pool.execute).toHaveBeenCalled();
  });

  it('签名错误 → 401，不写审计', async () => {
    const pool = makePool({ secret: SECRET });
    const app = makeApp({ enabled: true, pool, secrets: { decrypt: (v) => v } });
    const r = await request(app)
      .post(`/webhook/${EVENT}`)
      .set('X-Signature', signPayload('{"orderId":99}', SECRET))
      .send({ orderId: 42 });
    expect(r.status).toBe(401);
  });

  it('订阅未配置密钥时用共享令牌校验', async () => {
    const pool = makePool({ secret: null });
    const app = makeApp({ enabled: true, pool, inboundToken: 'shared-token' });
    const bad = await request(app).post(`/webhook/${EVENT}`).send({ a: 1 });
    expect(bad.status).toBe(401);
    const ok = await request(app).post(`/webhook/${EVENT}`).set('X-Webhook-Token', 'shared-token').send({ a: 1 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.verifiedBy).toBe('token');
  });
});
