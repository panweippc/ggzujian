import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.setConfig({ testTimeout: 60000 });
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../scripts/check-audit-retention.mjs');

function run(args = []) {
  const r = spawnSync(process.execPath, [SCRIPT, '--json', ...args], {
    encoding: 'utf8', cwd: path.dirname(SCRIPT), timeout: 30000,
  });
  return { code: r.status, json: JSON.parse(r.stdout || '{}') };
}

describe('check-audit-retention 门禁', () => {
  it('默认模式通过，识别 ≥180 天配置与归档链路', () => {
    const { code, json } = run();
    expect(code).toBe(0);
    expect(json.ok).toBe(true);
    expect(json.summary.retentionDays).toBe(180);
    expect(json.findings.some((f) => f.level === 'critical')).toBe(false);
  });

  it('人工核验项显式标注，不静默通过', () => {
    const { json } = run();
    expect(json.findings.some((f) => f.level === 'manual' && /真机核验/.test(f.message))).toBe(true);
  });

  it('strict 模式下 manual 阻断', () => {
    const { code, json } = run(['--strict']);
    expect(code).toBe(1);
    expect(json.ok).toBe(false);
  });
});
