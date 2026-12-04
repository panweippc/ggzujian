/**
 * Webhook 双向底座（出站投递 + 入站验签回调）
 *
 * 出站：复用 external-client 的能力（超时/重试/审计留痕），只负责签名与事件头。
 * 入站：/api/open/webhook/:eventKey 校验 HMAC-SHA256 签名或共享令牌，成功后写审计；
 *       重复投递依赖全局 Idempotency-Key 中间件（同一 key 只处理一次）。
 *
 * 安全默认：出站与入站都需 WEBHOOK_ENABLED=true 才生效，未配置密钥的入站请求一律拒绝。
 */
import crypto from 'node:crypto';
import express from 'express';
import { writeAudit } from '../middleware/audit.js';

const DEFAULT_TIMEOUT_MS = Number(process.env.WEBHOOK_TIMEOUT_MS) || 8000;
const DEFAULT_RETRY = Math.max(0, Number(process.env.WEBHOOK_MAX_RETRY) || 0);

/** 对原始负载签名，格式与既有 event-subscriptions 演示一致：sha256=<hex> */
export function signPayload(payload, secret) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return `sha256=${crypto.createHmac('sha256', String(secret || '')).update(text).digest('hex')}`;
}

/** 恒定时间比较签名，避免时序侧信道 */
export function verifySignature(rawBody, secret, signature) {
  if (!signature) return false;
  const expected = signPayload(rawBody, secret);
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * 出站投递：把事件 POST 到订阅地址。
 * @param {object} config
 * @param {object} config.client external-client 实例（提供 call）
 * @param {string} config.targetUrl 订阅地址
 * @param {string} [config.secret] 明文密钥（已由调用方解密）
 * @param {string} config.eventKey 事件标识
 * @param {object} config.payload 事件负载
 */
export async function dispatchWebhook({
  client, targetUrl, secret = '', eventKey, payload = {}, timeoutMs, retry,
} = {}) {
  if (!client?.call) throw new Error('webhook-dispatcher: 需要 external-client 实例');
  if (!targetUrl) throw new Error('webhook-dispatcher: 缺少 targetUrl');
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const deliveryId = crypto.randomUUID();
  return client.call({
    name: `webhook:${eventKey || 'event'}`,
    method: 'POST',
    url: targetUrl,
    body,
    headers: {
      'X-Event': String(eventKey || ''),
      'X-Signature': signPayload(body, secret),
      'X-Webhook-Delivery': deliveryId,
      'X-Webhook-Timestamp': String(Date.now()),
    },
    timeoutMs: timeoutMs ?? DEFAULT_TIMEOUT_MS,
    retry: retry ?? DEFAULT_RETRY,
    responseType: 'text',
  });
}

/**
 * 入站 Webhook 路由（挂在开放平台 router 下，完整路径 /api/open/webhook/:eventKey）。
 * 验签优先用订阅表里的 secret；没有 secret 时用 WEBHOOK_INBOUND_TOKEN 共享令牌。
 * @param {object} config
 * @param {object} [config.pool] 连接池，用于查询订阅和写审计
 * @param {object} [config.secrets] 提供 decrypt（来自 services/platform.js 的 createSecrets）
 * @param {boolean} [config.enabled] 总开关
 * @param {string} [config.inboundToken] 无 secret 时的共享令牌
 */
export function createWebhookInboundRouter({
  pool, secrets, enabled, inboundToken, logger = console,
} = {}) {
  const router = express.Router();
  const isEnabled = enabled === undefined ? String(process.env.WEBHOOK_ENABLED || '').toLowerCase() === 'true' : !!enabled;
  const token = (inboundToken ?? process.env.WEBHOOK_INBOUND_TOKEN) || '';

  // 仅拦入站 Webhook 自身的 /webhook/* 路径。本 router 被挂到开放平台 router，
  // 若无路径限制，WEBHOOK_ENABLED 未开时会连带拦掉所有经过的业务 API。
  router.use('/webhook', (req, res, next) => {
    if (!isEnabled) return res.status(404).json({ success: false, code: 404, message: 'Webhook 未启用' });
    next();
  });

  router.post('/webhook/:eventKey', async (req, res) => {
    const eventKey = String(req.params.eventKey || '').slice(0, 100);
    const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    const signature = String(req.headers['x-signature'] || '');
    const suppliedToken = String(req.headers['x-webhook-token'] || '');

    let row = null;
    try {
      if (pool?.execute) {
        const [rows] = await pool.execute(
          'SELECT id,eventKey,targetUrl,secret,enabled FROM event_subscriptions WHERE eventKey=? AND enabled=1 ORDER BY id DESC LIMIT 1',
          [eventKey]
        );
        row = rows?.[0] || null;
      }
    } catch (e) {
      logger.warn?.('[webhook] 查询订阅失败：', e?.message || e);
    }

    let secret = '';
    if (row?.secret) {
      try { secret = secrets?.decrypt ? String(secrets.decrypt(row.secret) || '') : ''; }
      catch (e) { logger.warn?.('[webhook] 解密密钥失败：', e?.message || e); }
    }

    const signed = secret ? verifySignature(raw, secret, signature) : false;
    const tokenOk = !secret && !!token && suppliedToken === token;
    if (!signed && !tokenOk) {
      return res.status(401).json({ success: false, code: 401, message: 'Webhook 签名或令牌校验失败' });
    }

    const deliveryId = String(req.headers['x-webhook-delivery'] || crypto.randomUUID()).slice(0, 100);
    try {
      if (pool?.execute) {
        await writeAudit(pool, req, {
          action: 'webhook_inbound', module: 'integration',
          targetId: row?.id ?? null, targetName: eventKey,
          detail: `收到 Webhook ${eventKey}，投递号 ${deliveryId}，校验方式 ${signed ? 'HMAC-SHA256' : '共享令牌'}`,
          afterValue: { eventKey, deliveryId, bytes: raw.length, verifiedBy: signed ? 'signature' : 'token' },
        });
      }
    } catch (e) { logger.warn?.('[webhook] 审计写入失败：', e?.message || e); }

    res.json({
      success: true, code: 0,
      data: { accepted: true, eventKey, deliveryId, verifiedBy: signed ? 'signature' : 'token' },
    });
  });

  return router;
}

export default { signPayload, verifySignature, dispatchWebhook, createWebhookInboundRouter };
