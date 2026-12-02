import { describe, it, expect } from 'vitest';
import express from 'express';
import {
  ERROR_CODES, codeOf, isNumericCode, normalizeCode, formatError,
} from '../services/error-codes.js';
import { responseShapeMiddleware } from '../middleware/response-shape.js';

describe('数字错误码字典', () => {
  it('常量表覆盖成功、通用失败与标准 HTTP 错误码', () => {
    expect(ERROR_CODES.OK).toBe(0);
    expect(ERROR_CODES.FAILURE).toBe(1);
    expect(ERROR_CODES.BAD_REQUEST).toBe(400);
    expect(ERROR_CODES.FORBIDDEN).toBe(403);
    expect(ERROR_CODES.INTERNAL_ERROR).toBe(500);
  });

  it('codeOf 把 HTTP 状态映射为数字业务码', () => {
    expect(codeOf(200)).toBe(0);
    expect(codeOf(201)).toBe(0);
    expect(codeOf(400)).toBe(400);
    expect(codeOf(403)).toBe(403);
    expect(codeOf(500)).toBe(500);
    expect(codeOf(503)).toBe(503);
    expect(codeOf('abc')).toBe(1);
  });

  it('isNumericCode 只接受数字与整数字符串，不放过空串', () => {
    expect(isNumericCode(0)).toBe(true);
    expect(isNumericCode('0')).toBe(true);
    expect(isNumericCode('403')).toBe(true);
    expect(isNumericCode('')).toBe(false);
    expect(isNumericCode('  ')).toBe(false);
    expect(isNumericCode('abc')).toBe(false);
    expect(isNumericCode(null)).toBe(false);
  });

  it('normalizeCode 转字符串数字、非数字归 1，且不吞掉 0', () => {
    expect(normalizeCode(0)).toBe(0);
    expect(normalizeCode('0')).toBe(0);
    expect(normalizeCode('403')).toBe(403);
    expect(normalizeCode(10086)).toBe(10086);
    expect(normalizeCode('gateway_error')).toBe(1);
    expect(normalizeCode(undefined)).toBe(1);
    expect(normalizeCode(null)).toBe(1);
    expect(normalizeCode('')).toBe(1);
  });

  it('formatError 设置 HTTP 状态并返回统一包络', () => {
    const statuses = [];
    const res = { status(s) { statuses.push(s); return this; } };
    expect(formatError(res, 403, '无权限', { path: '/api/x' })).toEqual({
      success: false, code: 403, message: '无权限', path: '/api/x',
    });
    expect(statuses).toEqual([403]);
    expect(formatError(res, 'abc', '失败')).toMatchObject({ success: false, code: 500 });
    expect(statuses[1]).toBe(500);
  });

  it('formatError 保留手写数字业务码并归一字符串码', () => {
    const res = { status() { return this; } };
    expect(formatError(res, 400, 'x', { code: 10086 }).code).toBe(10086);
    expect(formatError(res, 400, 'x', { code: '403' }).code).toBe(403);
    expect(formatError(res, 400, 'x', { code: 'oops' }).code).toBe(1);
  });
});

describe('响应包络的字符串码归一化', () => {
  async function call(routes, path) {
    const app = express();
    app.use(responseShapeMiddleware());
    routes(app);
    const server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
      return { status: res.status, body: await res.json() };
    } finally {
      server.close();
    }
  }

  it('字符串数字码转成数字，合法数字业务码保持不变', async () => {
    const routes = (a) => {
      a.get('/str', (_q, res) => res.status(403).json({ success: false, code: '403', message: '无权限' }));
      a.get('/biz', (_q, res) => res.status(400).json({ success: false, code: 10086, message: '业务码' }));
    };
    const str = await call(routes, '/str');
    expect(str.body.code).toBe(403);
    expect(typeof str.body.code).toBe('number');
    expect((await call(routes, '/biz')).body.code).toBe(10086);
  });

  it('非数字字符串码按 HTTP 状态兜底，success 的数字 0 不被覆盖', async () => {
    const routes = (a) => {
      a.get('/word', (_q, res) => res.status(400).json({ success: false, code: 'gateway_error', message: 'x' }));
      a.get('/zero', (_q, res) => res.status(200).json({ success: true, code: 0, data: 1 }));
    };
    expect((await call(routes, '/word')).body.code).toBe(400);
    expect((await call(routes, '/zero')).body.code).toBe(0);
  });
});
