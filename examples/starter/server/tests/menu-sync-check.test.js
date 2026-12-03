/** C1：确认菜单/导览一致性门禁已接入前端自检白名单，且跨目录脚本可正常执行。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, it, expect } from 'vitest';
import { CHECKS, pickChecks, normalizeResult } from '../routes/security-check.js';

const exec = promisify(execFile);
const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('menu-sync 自检接线', () => {
  it('白名单包含 menu-sync，且指向 starter 根目录的一致性脚本', () => {
    const check = CHECKS.find((c) => c.id === 'menu-sync');
    expect(check).toBeTruthy();
    expect(check.script).toBe('check-consistency.mjs');
    expect(check.dir).toBe('../../scripts');
    expect(pickChecks(['menu-sync']).checks).toHaveLength(1);
  });

  it('跨目录脚本实际执行返回统一 JSON 口径', async () => {
    const check = CHECKS.find((c) => c.id === 'menu-sync');
    const scriptDir = check.dir ? path.resolve(SERVER_DIR, 'scripts', check.dir) : path.join(SERVER_DIR, 'scripts');
    const script = path.join(scriptDir, check.script);
    const { stdout } = await exec(process.execPath, [script, ...check.args], { cwd: SERVER_DIR });
    const data = JSON.parse(stdout.trim());
    expect(data.ok).toBe(true);
    expect(data.counts.critical).toBe(0);
    expect(data.findings.some((f) => f.level === 'pass')).toBe(true);
    const normalized = normalizeResult('menu-sync', data);
    expect(normalized.status).toBe('pass');
  });
});
