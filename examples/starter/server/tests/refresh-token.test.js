/**
 * A4 · Refresh Token：零 DB 依赖（findUser 注入）+ 真实 crypto/JWT
 * 覆盖：缺 token / 伪造 token / 篡改签名 / 过期 / 类型混用 / tokenVersion 变化 / 禁用用户 / 正常续期
 */
import { describe, it, expect, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { createTokenRefreshService, signHs256 } from '../services/token-refresh.js';

const ACCESS_SECRET = 'unit-test-access-secret';
const REFRESH_SECRET = 'unit-test-refresh-secret';
const quiet = { warn() {}, error() {} };
const user = {
  id: 7, username: 'alice', password: '$2b$10$abcdefghijklmnopqrstuv',
  role: 'user', token_version: 2,
};

function makeService(overrides = {}) {
  return createTokenRefreshService({
    accessSecret: ACCESS_SECRET,
    refreshSecret: REFRESH_SECRET,
    logger: quiet,
    findUser: vi.fn(async () => ({ ...user })),
    ...overrides,
  });
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

describe('Refresh Token · 失败路径', () => {
  it('缺少 refreshToken → 401 且统一错误包络', async () => {
    const res = makeRes();
    await makeService().handler({ body: {}, headers: {} }, res);
    expect(res.statusCode).toBe(401);
    expect(res.body).toMatchObject({ success: false, code: 401 });
    expect(res.body.message).toMatch(/缺少/);
  });

  it('伪造 token → 401', async () => {
    const res = makeRes();
    await makeService().handler({ body: { refreshToken: 'not-a-jwt' }, headers: {} }, res);
    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('签名被篡改 → 401', async () => {
    const svc = makeService();
    const token = svc.signRefreshToken(user);
    const bad = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
    const result = await svc.refresh(bad);
    expect(result).toMatchObject({ ok: false, code: 401 });
  });

  it('过期刷新令牌 → 401', async () => {
    const expired = signHs256(
      { sub: '7', username: 'alice', ver: 2, typ: 'refresh' }, REFRESH_SECRET, -10
    );
    const result = await makeService().refresh(expired);
    expect(result).toMatchObject({ ok: false, code: 401 });
  });

  it('access token 冒充 refresh token → 401（typ 校验）', async () => {
    const access = signHs256({ sub: '7', username: 'alice', ver: 2 }, ACCESS_SECRET, 3600);
    const result = await makeService().refresh(access);
    expect(result).toMatchObject({ ok: false, code: 401 });
  });

  it('tokenVersion 已变化 → 401（踢下线后刷新令牌失效）', async () => {
    const svc = makeService({ findUser: vi.fn(async () => ({ ...user, token_version: 3 })) });
    const result = await svc.refresh(svc.signRefreshToken(user));
    expect(result).toMatchObject({ ok: false, code: 401 });
    expect(result.message).toMatch(/会话已失效/);
  });

  it('用户被禁用/不存在 → 401', async () => {
    const svc = makeService({ findUser: vi.fn(async () => ({ ...user, status: 0 })) });
    expect((await svc.refresh(svc.signRefreshToken(user))).code).toBe(401);
    const missing = makeService({ findUser: vi.fn(async () => null) });
    expect((await missing.refresh(missing.signRefreshToken(user))).code).toBe(401);
  });
});

describe('Refresh Token · 正常路径', () => {
  it('签发新 access token（可被 JWT 密钥验证，payload 含 pwd/ver/role）', async () => {
    const svc = makeService();
    const result = await svc.refresh(svc.signRefreshToken(user));
    expect(result.ok).toBe(true);
    expect(result.expiresIn).toBeGreaterThan(0);

    const decoded = jwt.verify(result.token, ACCESS_SECRET);
    expect(decoded.username).toBe('alice');
    expect(decoded.ver).toBe(2);
    expect(decoded.role).toBe('user');
    expect(decoded.pwd).toBe(user.password.slice(0, 12));
  });

  it('同时轮换 refresh token，新令牌可继续刷新', async () => {
    const svc = makeService();
    const first = svc.signRefreshToken(user);
    const result = await svc.refresh(first);
    expect(result.refreshToken).toBeTruthy();
    expect(result.refreshToken).not.toBe(first);
    expect((await svc.refresh(result.refreshToken)).ok).toBe(true);
  });

  it('handler 返回统一成功包络，并兼容 Authorization: Bearer <refresh>', async () => {
    const svc = makeService();
    const rt = svc.signRefreshToken(user);
    const res = makeRes();
    await svc.handler({ body: { refreshToken: rt }, headers: {} }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true, code: 0 });
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.refreshToken).toBeTruthy();

    const res2 = makeRes();
    await svc.handler({ body: {}, headers: { authorization: `Bearer ${rt}` } }, res2);
    expect(res2.statusCode).toBe(200);
    expect(res2.body.data.token).toBeTruthy();
  });

  it('刷新密钥与 access 密钥不同：access 密钥无法验过刷新令牌', async () => {
    const svc = makeService();
    const rt = svc.signRefreshToken(user);
    expect(() => svc.verifyRefreshToken(rt)).not.toThrow();
    expect(() => jwt.verify(rt, ACCESS_SECRET)).toThrow();
  });
});
