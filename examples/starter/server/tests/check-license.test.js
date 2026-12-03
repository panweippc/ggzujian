/**
 * 许可证基座门禁的冒烟测试：
 * 以子进程执行真实脚本，校验默认模式通过、白名单豁免生效、人工项不被静默跳过。
 */
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';

// 子进程首次扫描 node_modules 在冷缓存下可能超过默认 5s
vi.setConfig({ testTimeout: 60000 });
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../scripts/check-license.mjs');

function run(args = []) {
  const r = spawnSync(process.execPath, [SCRIPT, '--json', ...args], {
    encoding: 'utf8',
    cwd: path.dirname(SCRIPT),
  });
  return { status: r.status, json: JSON.parse(r.stdout) };
}

describe('许可证基座门禁', () => {
  it('默认模式通过且自有包均声明 MIT', () => {
    const { status, json } = run();
    expect(status).toBe(0);
    expect(json.ok).toBe(true);
    expect(json.counts.critical || 0).toBe(0);
    expect(json.summary.declaredPackages).toBe(5);
    expect(json.summary.licenseText).toBe(true);
  });

  it('缺许可证依赖可用 --allow-list 显式豁免', () => {
    const before = run();
    const after = run(['--allow-list', 'busboy,ms@0.7.1,utils-merge@1.0.0,streamsearch@1.1.0']);
    expect(after.json.summary.exemptedLicenses).toBeGreaterThanOrEqual(4);
    expect(after.json.counts.warn || 0).toBeLessThan(before.json.counts.warn || 0);
  });

  it('人工事项显式存在，且 --strict 会阻断', () => {
    const { status, json } = run(['--strict']);
    expect(json.counts.manual || 0).toBeGreaterThanOrEqual(3);
    expect(json.findings.some((f) => f.level === 'manual' && /法务/.test(f.message))).toBe(true);
    expect(status).toBe(1);
  });
});
