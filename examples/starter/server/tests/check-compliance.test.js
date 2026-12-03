/**
 * 等保自查脚本冒烟测试：
 * 基线筛选、技术项收敛结果、Markdown 证据包导出。
 */
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.setConfig({ testTimeout: 30000 });

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../scripts/check-compliance.mjs');

function run(args = []) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: path.dirname(SCRIPT),
  });
  return { status: r.status, stdout: r.stdout };
}

describe('等保技术自查', () => {
  it('三级基线：无缺失项，技术项已收敛为自动核验', () => {
    const { status, stdout } = run(['--json']);
    const j = JSON.parse(stdout);
    expect(status).toBe(0);
    expect(j.level).toBe('三级');
    expect(j.summary.missing).toBe(0);
    expect(j.summary.pass).toBeGreaterThanOrEqual(18);
    expect(j.results.find((r) => r.name === '敏感操作二次认证')?.status).toBe('pass');
    expect(j.results.find((r) => r.name === '日志敏感字段打码')?.status).toBe('pass');
    expect(j.results.find((r) => r.name === '错误信息脱敏')?.status).toBe('pass');
    expect(j.disclaimer).toContain('非等级保护测评结论');
  });

  it('二级基线剔除三级专属项', () => {
    const j = JSON.parse(run(['--level', '二级', '--json']).stdout);
    expect(j.level).toBe('二级');
    expect(j.summary.total).toBeLessThan(33);
    expect(j.results.some((r) => /审计日志留存|异地备份|多因素强制/.test(r.name))).toBe(false);
  });

  it('--out 导出 Markdown 证据包且保留人工清单', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dengbao-'));
    const out = path.join(dir, 'evidence.md');
    try {
      const { status } = run(['--out', out]);
      expect(status).toBe(0);
      const text = fs.readFileSync(out, 'utf8');
      expect(text).toContain('技术自查证据包');
      expect(text).toContain('| 领域 | 控制点 | 状态 | 证据 / 材料要求 |');
      expect(text).toContain('需人工确认材料清单');
      expect(text).toContain('非等级保护测评结论');
    } finally {
      if (fs.existsSync(out)) fs.unlinkSync(out);
      fs.rmdirSync(dir);
    }
  });
});
