/**
 * 可插拔状态后端（A5）—— 统一「登录失败锁定 / 限流计数 / 幂等缓存」的进程状态来源。
 *
 * 默认：内存 Map（零依赖、单实例行为与改造前完全一致）。
 * 多实例：设置 STATE_BACKEND=redis 并注入适配器（项目不内置 redis 包，避免强依赖）：
 *   import { setStateBackend } from './services/state-backend.js';
 *   setStateBackend({ get, set, del, has });   // 全部可异步；内部统一 Promise 化
 *
 * 为什么要这个抽象：
 *   - 内存态在进程重启后清零、多实例间不共享 → 锁定/限流/幂等可被绕过
 *   - 抽成一层后，部署方按环境注入共享存储即可，业务代码无需改动
 *
 * 注意：本模块只提供接口与内存默认实现，不解决 Redis 部署本身（属环境项，见 check-state-backend）。
 */

const memory = new Map();

const memAdapter = {
  async get(key) { return memory.get(key); },
  async set(key, value, ttlMs) {
    memory.set(key, value);
    if (ttlMs > 0) setTimeout(() => memory.delete(key), ttlMs).unref?.();
    return true;
  },
  async del(key) { return memory.delete(key); },
  async has(key) { return memory.has(key); },
};

let backend = memAdapter;
let backendName = 'memory';

/** 注入自定义后端（如 Redis 适配器）。传入 null 恢复内存默认。 */
export function setStateBackend(adapter) {
  if (adapter && ['get', 'set', 'del'].every((k) => typeof adapter[k] === 'function')) {
    backend = adapter;
    backendName = 'custom';
  } else {
    backend = memAdapter;
    backendName = 'memory';
  }
  return backendName;
}

export function getBackendName() { return backendName; }

/** 同步快照读取（内存后端专用；跨进程后端返回 undefined，调用方需处理） */
export function getSync(key) {
  if (backendName !== 'memory') return undefined;
  return memory.get(key);
}

export async function stateGet(key) { return backend.get(key); }
export async function stateSet(key, value, ttlMs) { return backend.set(key, value, ttlMs); }
export async function stateDel(key) { return backend.del(key); }

/** 计数自增（原子语义依赖后端；内存后端在单进程内原子） */
export async function stateIncr(key, ttlMs) {
  const cur = await backend.get(key);
  const next = (typeof cur === 'number' ? cur : 0) + 1;
  await backend.set(key, next, ttlMs);
  return next;
}

/** 仅供测试与重启清理：清空内存态 */
export function clearMemoryState() { memory.clear(); }

export default { setStateBackend, getBackendName, getSync, stateGet, stateSet, stateDel, stateIncr, clearMemoryState };
