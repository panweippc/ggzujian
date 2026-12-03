import { describe, it, expect, vi } from 'vitest';
import {
  createExternalClient, buildUrl, buildAuthHeaders, sanitizeUrl,
} from '../services/external-client.js';

const resp = (status, text, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status, statusText: String(status),
  text: async () => text,
  headers: { entries: () => Object.entries(headers) },
});

describe('external-client 工具函数', () => {
  it('buildUrl 拼接地址并编码 query', () => {
    const url = buildUrl('https://api.example.com/', '/users', { q: '张三', page: 2 });
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://api.example.com/users');
    expect(u.searchParams.get('q')).toBe('张三');
    expect(u.searchParams.get('page')).toBe('2');
  });

  it('buildUrl 拒绝非 http(s) 协议', () => {
    expect(() => buildUrl('file:///etc/passwd')).toThrow(/不支持的协议/);
  });

  it('sanitizeUrl 脱敏敏感 query', () => {
    const url = sanitizeUrl('https://api.example.com/x?token=abc&name=zhang&api_key=sss');
    expect(url).not.toMatch(/abc/);
    expect(url).not.toMatch(/sss/);
    expect(url).toMatch(/name=zhang/);
    expect(url).toMatch(/token=\*\*\*/);
  });

  it('buildAuthHeaders 支持三种鉴权', () => {
    expect(buildAuthHeaders({ type: 'none' })).toEqual({});
    expect(buildAuthHeaders({ type: 'bearer', token: 't1' }).Authorization).toBe('Bearer t1');
    expect(buildAuthHeaders({ type: 'apiKey', header: 'X-Key', value: 'v1' })['X-Key']).toBe('v1');
    const h = buildAuthHeaders({ type: 'hmac', accessKey: 'ak', secret: 'sk' }, { method: 'POST', path: '/x' });
    expect(h['X-API-Key']).toBe('ak');
    expect(h['X-API-Timestamp']).toBeTruthy();
    expect(h['X-API-Nonce']).toBeTruthy();
    expect(h['X-API-Signature']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('未知鉴权类型抛错', () => {
    expect(() => buildAuthHeaders({ type: 'oauth' })).toThrow(/不支持的鉴权类型/);
  });
});

describe('external-client 调用', () => {
  it('成功调用统一归一化，含耗时与次数', async () => {
    const fetchImpl = vi.fn(async () => resp(200, '{"ok":true}'));
    const client = createExternalClient({ fetchImpl });
    const r = await client.call({ name: 'ping', baseUrl: 'https://api.example.com', path: '/ping' });
    expect(r.ok).toBe(true);
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ ok: true });
    expect(r.attempts).toBe(1);
    expect(r.durationMs).toBeGreaterThanOrEqual(0);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('网络失败按配置重试，最终返回 ok:false 而非抛异常', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNRESET'); });
    const client = createExternalClient({ fetchImpl });
    const r = await client.call({ name: 'flaky', baseUrl: 'https://api.example.com', path: '/x', retry: 2 });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(0);
    expect(r.error).toBe('ECONNRESET');
    expect(r.attempts).toBe(3);
  });

  it('HTTP 5xx 按配置退避重试，仍失败返回 ok:false', async () => {
    const fetchImpl = vi.fn(async () => resp(503, 'busy'));
    const client = createExternalClient({ fetchImpl });
    const r = await client.call({ name: 'busy', baseUrl: 'https://api.example.com', path: '/x', retry: 2 });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(503);
    expect(r.attempts).toBe(3);
  });

  it('HTTP 4xx 不重试，直接返回供调用方处理', async () => {
    const fetchImpl = vi.fn(async () => resp(401, 'unauthorized'));
    const client = createExternalClient({ fetchImpl });
    const r = await client.call({ name: 'denied', baseUrl: 'https://api.example.com', path: '/x', retry: 2 });
    expect(r.ok).toBe(false);
    expect(r.status).toBe(401);
    expect(r.attempts).toBe(1);
  });

  it('probe 短超时且不重试', async () => {
    const fetchImpl = vi.fn(async () => resp(200, 'pong', {}));
    const client = createExternalClient({ fetchImpl, timeoutMs: 9000 });
    const r = await client.probe({ baseUrl: 'https://api.example.com', path: '/health', responseType: 'text' });
    expect(r.ok).toBe(true);
    expect(r.data).toBe('pong');
    expect(r.attempts).toBe(1);
    expect(fetchImpl.mock.calls[0][1].signal).toBeDefined();
  });

  it('重复 key 的 header 以鉴权值为准', async () => {
    const fetchImpl = vi.fn(async () => resp(200, '{}'));
    const client = createExternalClient({ fetchImpl });
    await client.call({
      baseUrl: 'https://api.example.com', path: '/x',
      headers: { 'X-API-Key': 'wrong' },
      auth: { type: 'apiKey', header: 'X-API-Key', value: 'right' },
    });
    expect(fetchImpl.mock.calls[0][1].headers['X-API-Key']).toBe('right');
  });
});
