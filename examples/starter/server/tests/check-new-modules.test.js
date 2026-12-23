/**
 * 第二批 16 项功能接线自检门禁测试。
 */
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

vi.setConfig({ testTimeout: 30000 });
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.resolve(HERE, '../scripts/check-new-modules.mjs');

function run(args = []) {
  const r = spawnSync(process.execPath, [SCRIPT, '--json', ...args], {
    encoding: 'utf8', cwd: path.dirname(SCRIPT), timeout: 30000,
  });
  return { code: r.status, json: JSON.parse(r.stdout || '{}') };
}

describe('第二批功能接线门禁', () => {
  it('默认模式通过：16 项接线完整，无 warn', () => {
    const { code, json } = run();
    expect(code).toBe(0);
    expect(json.results).toHaveLength(16);
    expect(json.results.every((r) => r.ok)).toBe(true);
    expect(json.backend.routeFile && json.backend.registered && json.backend.apiClient).toBe(true);
  });

  it('每项均含注册表/view/路由/菜单/导览五处接线', () => {
    const { json } = run();
    for (const r of json.results) {
      expect(r.registry, r.id + ' registry').toBe(true);
      expect(r.view, r.id + ' view').toBe(true);
      expect(r.router, r.id + ' router').toBe(true);
      expect(r.menu, r.id + ' menu').toBe(true);
      expect(r.guide, r.id + ' guide').toBe(true);
      // data：view 必须真的发起数据请求（或列入纯本地白名单），杜绝只有前端壳子
      expect(r.data, r.id + ' data-call').toBe(true);
    }
  });

  it('theme-editor 是唯一纯本地能力，其余功能页都有真实接口调用', () => {
    const { json } = run();
    const pureLocal = json.results.filter((r) => r.pureLocal).map((r) => r.id);
    expect(pureLocal).toEqual(['theme-editor']);
  });

  it('strict 模式同样通过（无 warn/manual）', () => {
    const { code, json } = run(['--strict']);
    expect(code).toBe(0);
    expect(json.results.every((r) => r.ok)).toBe(true);
  });
});
