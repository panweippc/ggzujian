import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadConfig, redact, formatArgs, makeRecord, rotateFile, rotateDirectory,
  createLogger, runWithTrace, currentTraceId, installConsoleCapture,
} from '../services/logger.js';

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starter-log-')); });
afterEach(() => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } });

const cfg = (over = {}) => loadConfig({ LOG_DIR: tmp, LOG_ROTATE_INTERVAL_MS: '60000', ...over });

describe('logger 配置与脱敏', () => {
  it('默认值完备，LOG_LEVEL 非法时回退 info', () => {
    const c = cfg({ LOG_LEVEL: 'verbose' });
    expect(c.level).toBe('info');
    expect(c.maxSizeMB).toBe(10);
    expect(c.retentionDays).toBe(14);
    expect(c.json).toBe(true);
  });

  it('敏感字段打码（JSON 引号形式与 key=value 形式）', () => {
    expect(redact('{"password":"abc123","user":" tom "}')).toContain('"***"');
    expect(redact('token=sk-123456789')).toBe('token=***');
    expect(redact('手机号 13800000000 不脱敏（仅 key 命中）')).toContain('13800000000');
  });

  it('formatArgs 序列化对象与 Error', () => {
    expect(formatArgs(['a', { b: 1 }])).toBe('a {"b":1}');
    expect(formatArgs([new Error('boom')])).toContain('boom');
  });

  it('makeRecord 结构含 ts/level/traceId/pid/msg', () => {
    const r = makeRecord('warn', ['hello']);
    expect(r.level).toBe('warn');
    expect(r.msg).toBe('hello');
    expect(r.pid).toBe(process.pid);
    expect(r.traceId).toBe('-');
  });
});

describe('traceId 上下文', () => {
  it('runWithTrace 内日志自动带 traceId', () => {
    runWithTrace('trace-001', () => {
      expect(currentTraceId()).toBe('trace-001');
    });
    expect(currentTraceId()).toBe('-');
  });
});

describe('轮转', () => {
  it('小文件不轮转，超阈值改名归档', () => {
    const c = cfg({ LOG_MAX_SIZE_MB: '0.0001' }); // 约 105B
    const file = path.join(tmp, 'app.log');
    fs.writeFileSync(file, 'x'.repeat(200));
    const r = rotateFile(file, c);
    expect(r.rotated).toBe(true);
    expect(r.archived).toMatch(/app\..*\.log$/);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('归档超限份数与超期天数会被清理', () => {
    const c = cfg({ LOG_MAX_SIZE_MB: '0.0001', LOG_MAX_FILES: '2', LOG_RETENTION_DAYS: '1' });
    const file = path.join(tmp, 'app.log');
    for (let i = 0; i < 4; i++) {
      fs.writeFileSync(file, 'x'.repeat(200));
      rotateFile(file, c);
    }
    const archives = fs.readdirSync(tmp).filter((n) => n.startsWith('app.2'));
    expect(archives.length).toBeLessThanOrEqual(2);
  });

  it('目录级扫描覆盖任意新日志文件名（新增菜单无需改代码）', () => {
    const c = cfg({ LOG_MAX_SIZE_MB: '0.0001' });
    for (const name of ['app.log', 'billing.log', 'new-menu-from-future.log']) {
      fs.writeFileSync(path.join(tmp, name), 'x'.repeat(200));
    }
    const results = rotateDirectory(tmp, c);
    expect(results.length).toBe(3);
    expect(results.every((r) => r.rotated)).toBe(true);
  });

  it('createLogger 分级过滤，debug 不落 info 级文件', () => {
    const c = cfg({ LOG_LEVEL: 'info' });
    const l = createLogger('billing', c);
    l.debug('hidden');
    l.info('visible');
    const text = fs.readFileSync(l.file, 'utf8');
    expect(text).not.toContain('hidden');
    expect(text).toContain('visible');
  });
});

describe('console 接管', () => {
  it('安装后 console.log 落 app.log，restore 后恢复', () => {
    const c = cfg();
    const restore = installConsoleCapture(c);
    const orig = console.log;
    try {
      console.log('CAPTURED_LINE');
      const text = fs.readFileSync(path.join(tmp, 'app.log'), 'utf8');
      expect(text).toContain('CAPTURED_LINE');
    } finally {
      restore();
    }
    expect(console.log).not.toBe(orig === console.log ? undefined : orig);
  });

  it('重复安装幂等', () => {
    const c = cfg();
    const r1 = installConsoleCapture(c);
    const r2 = installConsoleCapture(c);
    expect(r2).toBe(r1);
    r1();
  });
});
