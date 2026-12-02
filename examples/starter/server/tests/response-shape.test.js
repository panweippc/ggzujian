import { describe, it, expect } from 'vitest';
import express from 'express';
import { responseShapeMiddleware, apiNotFound, apiErrorHandler } from '../middleware/response-shape.js';

function makeApp(routes) {
  const app = express();
  app.use(responseShapeMiddleware());
  routes(app);
  app.use(apiNotFound);
  app.use(apiErrorHandler);
  return app;
}

async function call(app, path) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe('统一响应结构中间件', () => {
  it('成功响应自动补 code=0，不破坏 data', async () => {
    const app = makeApp((a) => a.get('/ok', (_q, res) => res.json({ success: true, data: { id: 1 } })));
    const r = await call(app, '/ok');
    expect(r.body).toMatchObject({ success: true, code: 0, data: { id: 1 } });
  });

  it('失败响应按 HTTP 状态补 code，不覆盖业务码', async () => {
    const app = makeApp((a) => {
      a.get('/bad', (_q, res) => res.status(400).json({ success: false, message: '参数错误' }));
      a.get('/custom', (_q, res) => res.status(400).json({ success: false, code: 10086, message: '业务码' }));
    });
    expect((await call(app, '/bad')).body.code).toBe(400);
    expect((await call(app, '/custom')).body.code).toBe(10086);
  });

  it('统一 404 对 /api 与非 API 返回不同文案', async () => {
    const app = makeApp(() => {});
    const api = await call(app, '/api/missing');
    const page = await call(app, '/some-page');
    expect(api.status).toBe(404);
    expect(api.body.code).toBe(404);
    expect(api.body.message).toContain('接口');
    expect(page.body.message).toContain('页面');
  });

  it('统一错误处理捕获异步抛错', async () => {
    const app = makeApp((a) => a.get('/boom', () => { throw new Error('kaboom'); }));
    const r = await call(app, '/boom');
    expect(r.status).toBe(500);
    expect(r.body).toMatchObject({ success: false, code: 500, message: '服务器内部错误' });
  });
});
