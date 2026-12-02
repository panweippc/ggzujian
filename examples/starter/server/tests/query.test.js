import { describe, it, expect } from 'vitest';
import { parsePagination, buildWhere } from '../services/query.js';

describe('分页参数解析', () => {
  it('默认 pageSize=20，page=1，offset=0', () => {
    expect(parsePagination({})).toEqual({ page: 1, pageSize: 20, offset: 0, limit: 20 });
    expect(parsePagination(undefined)).toEqual({ page: 1, pageSize: 20, offset: 0, limit: 20 });
  });

  it('支持覆盖默认 pageSize（保持历史路由的 30）', () => {
    expect(parsePagination({}, { defaultPageSize: 30 })).toMatchObject({ pageSize: 30, limit: 30 });
  });

  it('合法值计算 offset，字符串数字同样生效', () => {
    expect(parsePagination({ page: '3', pageSize: '20' })).toEqual({ page: 3, pageSize: 20, offset: 40, limit: 20 });
  });

  it('非法值回退默认，pageSize 上限 100', () => {
    expect(parsePagination({ page: 'abc', pageSize: 'abc' })).toMatchObject({ page: 1, pageSize: 20 });
    expect(parsePagination({ page: 0, pageSize: -5 })).toMatchObject({ page: 1, pageSize: 20 });
    expect(parsePagination({ page: '2.5', pageSize: '' })).toMatchObject({ page: 1, pageSize: 20 });
    expect(parsePagination({ pageSize: '200' }).pageSize).toBe(100);
    expect(parsePagination({ pageSize: '80' }, { maxPageSize: 50 }).pageSize).toBe(50);
    expect(parsePagination({}, { defaultPageSize: 500 }).pageSize).toBe(100);
  });
});

describe('条件构造', () => {
  it('参数化生成 WHERE 子句，跳过 undefined/null/空串', () => {
    const r = buildWhere({ a: 1, b: 'x', c: undefined, d: null, e: '', f: '   ' });
    expect(r.sql).toBe('WHERE a = ? AND b = ?');
    expect(r.params).toEqual([1, 'x']);
    expect(r.where).toBe(r.sql);
    expect(r.values).toBe(r.params);
  });

  it('保留 0 / false，允许表别名，空条件返回空子句', () => {
    expect(buildWhere({ zero: 0, flag: false })).toMatchObject({
      sql: 'WHERE zero = ? AND flag = ?', params: [0, false],
    });
    expect(buildWhere({ 't.name': '张三' }).sql).toBe('WHERE t.name = ?');
    expect(buildWhere({})).toMatchObject({ sql: '', params: [] });
  });

  it('拒绝非法字段名，避免标识符注入', () => {
    const r = buildWhere({ 'a; DROP TABLE users': 1, ok: 2 });
    expect(r.sql).toBe('WHERE ok = ?');
    expect(r.params).toEqual([2]);
  });
});
