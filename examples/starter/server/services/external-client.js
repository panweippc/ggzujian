/**
 * 统一外部 API 客户端（零依赖，基于 Node 18+ 全局 fetch）
 *
 * 解决：此前 LLM / 短信 / 天气各自直接 fetch，超时/重试/鉴权/留痕口径不一致。
 * 本服务只提供"出站对接底座"，不替换已有业务调用；新项目对接外部系统时统一走这里。
 *
 * 能力：
 *   1) 配置化 baseUrl / 超时 / 重试退避 / 响应归一化（成功失败均返回同一结构）
 *   2) 三种鉴权：none / bearer / apiKey / hmac（HMAC 口径与 middleware/api-key-auth.js 一致）
 *   3) 每次调用写操作审计（module=integration），URL 中敏感 query 自动脱敏
 *   4) 外部故障不击穿主流程：网络异常/超时返回 ok:false 结果，不抛异常
 *
 * 用法：
 *   const client = createExternalClient({ pool, logger });
 *   const r = await client.call({
 *     name: 'sync-user', method: 'POST', baseUrl: env.PARTNER_API_URL,
 *     path: '/users', body: { name: '张三' },
 *     auth: { type: 'apiKey', header: 'X-API-Key', value: env.PARTNER_API_KEY },
 *   });
 */
import crypto from 'node:crypto';
import { writeAudit } from '../middleware/audit.js';

const DEFAULT_TIMEOUT_MS = Number(process.env.EXTERNAL_API_TIMEOUT_MS) || 10000;
const DEFAULT_RETRY = Math.max(0, Number(process.env.EXTERNAL_API_RETRY) || 0);
const MAX_RETRY = 5;
const SENSITIVE_QUERY = /(token|key|secret|password|pwd|signature|sign|auth)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** URL query 脱敏：命中敏感词的参数值替换为 *** */
export function sanitizeUrl(raw) {
  try {
    const u = new URL(raw);
    for (const k of [...u.searchParams.keys()]) {
      if (SENSITIVE_QUERY.test(k)) u.searchParams.set(k, '***');
    }
    return u.toString();
  } catch {
    return String(raw || '').replace(/([?&][^=&]*(?:token|key|secret|password|sign)[^=&]*=)[^&]*/gi, '$1***');
  }
}

/** 拼接 baseUrl + path + query，只用 http(s) 协议 */
export function buildUrl(baseUrl, path = '', query) {
  const raw = String(path || '').startsWith('http') ? String(path) : `${String(baseUrl || '').replace(/\/$/, '')}${String(path || '')}`;
  const u = new URL(raw);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error(`不支持的协议：${u.protocol}`);
  if (query && typeof query === 'object') {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    }
  }
  return u.toString();
}

/** 生成鉴权请求头（hmac 时间戳|随机数|方法|路径，与入站 api-key-auth 校验口径一致） */
export function buildAuthHeaders(auth = {}, { method = 'GET', path = '' } = {}) {
  const type = String(auth?.type || 'none').toLowerCase();
  if (type === 'none') return {};
  if (type === 'bearer') {
    if (!auth.token) throw new Error('bearer 鉴权缺少 token');
    return { Authorization: `Bearer ${auth.token}` };
  }
  if (type === 'apikey') {
    if (!auth.header || !auth.value) throw new Error('apiKey 鉴权缺少 header/value');
    return { [auth.header]: String(auth.value) };
  }
  if (type === 'hmac') {
    if (!auth.secret) throw new Error('hmac 鉴权缺少 secret');
    const timestamp = String(Date.now());
    const nonce = crypto.randomUUID();
    const message = `${timestamp}|${nonce}|${String(method).toUpperCase()}|${path}`;
    const signature = crypto.createHmac('sha256', String(auth.secret)).update(message).digest('hex');
    return {
      [auth.keyHeader || 'X-API-Key']: String(auth.accessKey || ''),
      [auth.timestampHeader || 'X-API-Timestamp']: timestamp,
      [auth.nonceHeader || 'X-API-Nonce']: nonce,
      [auth.signatureHeader || 'X-API-Signature']: signature,
    };
  }
  throw new Error(`不支持的鉴权类型：${type}`);
}

async function writeCallAudit(pool, fields) {
  if (!pool?.execute) return;
  try {
    await writeAudit(pool, null, {
      action: 'external_api_call', module: 'integration',
      targetName: fields.name || 'external',
      detail: `${fields.method || 'GET'} ${sanitizeUrl(fields.url || '')} → ${fields.status || 'ERR'} (${fields.durationMs || 0}ms${fields.attempts > 1 ? `, ${fields.attempts}次` : ''})`,
      afterValue: { ok: !!fields.ok, status: fields.status, attempts: fields.attempts, durationMs: fields.durationMs },
      username: fields.operator || 'system',
      traceId: fields.traceId || null,
    });
  } catch { /* 审计失败不影响主调用 */ }
}

/**
 * @param {object} config
 * @param {object} [config.pool] 注入连接池用于审计留痕
 * @param {function} [config.fetchImpl] 注入 fetch（测试用）
 * @param {number} [config.timeoutMs] 默认超时，默认 10000
 * @param {number} [config.retry] 默认重试次数，默认 0，上限 5
 */
export function createExternalClient({
  pool, logger = console, fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS, retry = DEFAULT_RETRY,
} = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
  if (typeof doFetch !== 'function') throw new Error('external-client: 运行环境缺少全局 fetch，请注入 fetchImpl');

  async function call(options = {}) {
    const {
      name = 'external', method = 'GET', baseUrl = '', url: explicitUrl,
      path = '', query, headers = {}, body, auth = { type: 'none' },
      timeoutMs: perTimeout = timeoutMs, retry: perRetry = retry,
      responseType = 'json', audit = true, operator = 'system', traceId = '',
    } = options;

    const started = Date.now();
    const upperMethod = String(method).toUpperCase();
    let target;
    try {
      target = buildUrl(explicitUrl || baseUrl, explicitUrl ? '' : path, query);
    } catch (e) {
      return { ok: false, status: 0, error: e.message, data: null, attempts: 0, durationMs: Date.now() - started, name, traceId };
    }

    const finalHeaders = { ...headers, ...buildAuthHeaders(auth, { method: upperMethod, path: new URL(target).pathname }) };
    let payload;
    if (body !== undefined && body !== null) {
      payload = typeof body === 'string' ? body : JSON.stringify(body);
      if (!Object.keys(finalHeaders).some((h) => h.toLowerCase() === 'content-type')) {
        finalHeaders['Content-Type'] = 'application/json';
      }
    }

    const maxAttempts = Math.max(0, Math.min(MAX_RETRY, Number(perRetry) || 0)) + 1;
    let attempts = 0;
    let lastError = null;

    for (let i = 0; i < maxAttempts; i++) {
      attempts = i + 1;
      try {
        const resp = await doFetch(target, {
          method: upperMethod,
          headers: finalHeaders,
          body: payload,
          signal: AbortSignal.timeout(Math.max(1, Number(perTimeout) || timeoutMs)),
        });
        // 5xx / 429 属于可恢复故障，按配置退避重试；4xx（除 429）直接返回由调用方处理
        if (!resp.ok && (resp.status >= 500 || resp.status === 429) && i < maxAttempts - 1) {
          await sleep(2 ** i * 100);
          continue;
        }
        const text = await resp.text();
        let data = text;
        if (responseType === 'json' && text) {
          try { data = JSON.parse(text); } catch { /* 非 JSON 保留原文，由调用方判断 */ }
        }
        const result = {
          ok: !!resp.ok, status: resp.status, statusText: resp.statusText || '',
          data, attempts, durationMs: Date.now() - started, name, traceId,
          url: sanitizeUrl(target),
        };
        if (audit) await writeCallAudit(pool, { ...result, method: upperMethod, operator });
        if (!resp.ok) logger.warn?.(`[external-client] ${name} HTTP ${resp.status}`);
        return result;
      } catch (e) {
        lastError = e;
        if (i < maxAttempts - 1) await sleep(2 ** i * 100);
      }
    }

    const result = {
      ok: false, status: 0, error: lastError?.message || '未知错误', data: null,
      attempts, durationMs: Date.now() - started, name, traceId, url: sanitizeUrl(target),
    };
    if (audit) await writeCallAudit(pool, { ...result, method: upperMethod, operator });
    logger.warn?.(`[external-client] ${name} 调用失败：${result.error}`);
    return result;
  }

  /** 连通性探测：短超时、不重试、保留审计 */
  async function probe(options = {}) {
    return call({ name: 'probe', method: 'GET', retry: 0, timeoutMs: Math.min(timeoutMs, 5000), ...options });
  }

  return { call, probe, config: { timeoutMs, retry, maxRetry: MAX_RETRY } };
}

export default { createExternalClient, buildUrl, buildAuthHeaders, sanitizeUrl };
