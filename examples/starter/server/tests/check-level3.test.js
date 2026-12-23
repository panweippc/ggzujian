/**
 * 等保三级专项自检门禁测试。
 */
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.setConfig({ testTimeout: 30000 });
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../scripts/check-level3.mjs');

function run(args = []) {
  const r = spawnSync(process.execPath, [SCRIPT, '--json', ...args], {
    encoding: 'utf8', cwd: path.dirname(SCRIPT), timeout: 30000,
  });
  return { code: r.status, json: JSON.parse(r.stdout || '{}') };
}

describe('等保三级专项门禁', () => {
  it('默认模式通过：三级专属控制点已落地，无 critical', () => {
    const { code, json } = run();
    expect(code).toBe(0);
    expect(json.ok).toBe(true);
    expect((json.counts.critical || 0)).toBe(0);
    expect(json.findings.some((f) => f.level === 'pass' && /IP 维度自动阻断/.test(f.message))).toBe(true);
    expect(json.findings.some((f) => f.level === 'pass' && /密钥独立配置/.test(f.message))).toBe(true);
    expect(json.findings.some((f) => f.level === 'pass' && /审计哈希链/.test(f.message))).toBe(true);
  });

  it('制度配合项显式标 manual，不静默通过', () => {
    const { json } = run();
    const manualMsgs = json.findings.filter((f) => f.level === 'manual').map((f) => f.message).join(' | ');
    expect(manualMsgs).toMatch(/强制启用第二因素/);
    expect(manualMsgs).toMatch(/恢复演练|外部存证|密钥轮换台账|HTTPS/);
  });

  it('strict 模式下 manual 阻断', () => {
    const { code, json } = run(['--strict']);
    expect(code).toBe(1);
    expect(json.ok).toBe(false);
  });

  it('disclaimer 声明非测评结论', () => {
    const { json } = run();
    expect(json.disclaimer).toContain('非等级保护测评结论');
  });
});
