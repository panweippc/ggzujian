/**
 * 能力注册表服务：把 shared/capabilities.json（单一数据源）与 feature flag / 网关使用量打通。
 * - list(pool)：注册表 + 每个能力当前开关状态（core 恒开；无记录时回落 defaultOn，fail-open）
 * - set(pool, id, enabled)：写 app_configs(feature.cap.<id>)，core 拒绝关闭
 * - usage(pool)：list + 运行时命中量（来自网关滚动窗口）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFeatureFlags } from './platform.js';
import { getCapabilityHits } from '../middleware/gateway.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY = path.resolve(HERE, '../../shared/capabilities.json');

export function readRegistry() {
  try { return JSON.parse(fs.readFileSync(REGISTRY, 'utf8')); }
  catch { return { version: 0, capabilities: [] }; }
}

function normCaps(reg) {
  return (Array.isArray(reg.capabilities) ? reg.capabilities : []).map((c) => ({
    id: c.id, name: c.name, category: c.category,
    menuPath: c.menuPath || '', routeName: c.routeName || '',
    core: !!c.core, optional: !!c.optional, defaultOn: c.defaultOn !== false,
    apiPrefixes: Array.isArray(c.apiPrefixes) ? c.apiPrefixes : [],
    packages: Array.isArray(c.packages) ? c.packages : [],
  }));
}

export async function listCapabilities(pool) {
  const reg = readRegistry();
  const caps = normCaps(reg);
  let flagMap = {};
  try {
    const flags = await createFeatureFlags(pool).all();
    flagMap = Object.fromEntries(flags.map((f) => [f.key, !!f.enabled]));
  } catch { /* DB 异常时全部回落 defaultOn，fail-open 不影响菜单 */ }
  const list = caps.map((c) => {
    const key = `cap.${c.id}`;
    const stored = Object.prototype.hasOwnProperty.call(flagMap, key) ? flagMap[key] : c.defaultOn;
    return { ...c, enabled: c.core ? true : stored, flagKey: `feature.${key}` };
  });
  return { version: reg.version, capabilities: list };
}

export async function setCapability(pool, id, enabled) {
  const caps = normCaps(readRegistry());
  const cap = caps.find((c) => c.id === id);
  if (!cap) return { ok: false, status: 404, message: '能力不存在' };
  if (cap.core) return { ok: false, status: 400, message: '底座核心能力不可关闭' };
  const env = process.env.APP_ENV || 'dev';
  const value = enabled ? '1' : '0';
  try {
    await pool.execute(
      `INSERT INTO app_configs (configKey, configValue, category, env, description, version)
       VALUES (?, ?, 'feature', ?, ?, 1)
       ON DUPLICATE KEY UPDATE configValue = VALUES(configValue), version = version + 1`,
      [`feature.cap.${id}`, value, env, `能力开关: ${cap.name}`]
    );
    return { ok: true, id, enabled: !!enabled };
  } catch (e) {
    return { ok: false, status: 500, message: `写入失败：${e.message}` };
  }
}

export async function capabilityUsage(pool) {
  const list = await listCapabilities(pool);
  const hits = getCapabilityHits(list.capabilities);
  return {
    version: list.version,
    windowNote: '运行时命中量来自网关内存滚动窗口（默认最近 300 条，重启清零），仅作近期信号；完整证据看 check-capability-usage 静态报告。',
    capabilities: list.capabilities.map((c) => ({
      id: c.id, name: c.name, category: c.category, enabled: c.enabled,
      hits: hits[c.id] || { count: 0, errors: 0, avgMs: 0, endpoints: [] },
    })),
  };
}
