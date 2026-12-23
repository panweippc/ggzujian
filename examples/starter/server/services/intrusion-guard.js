/**
 * 入侵防范：IP 维度自动阻断（等保三级 8.1.4.2 入侵防范 / 8.1.4.3 恶意代码防范）
 *
 * 与 server.js 里「账号|IP」失败锁定互补：
 *  - 账号锁定防的是单账号爆破（撞对密码即止）
 *  - 本服务防的是**同 IP 跨账号喷洒**（username 轮换，账号锁定统计不到）
 *
 * 设计：零依赖、纯内存、可注入时钟便于单测；生产多实例需换共享后端（同 session-registry 口径）。
 * 判定：窗口内同 IP 累计失败达阈值 → 自动封锁 blockMs；期间 isBlocked() 为真，登录直接 423。
 * 误封保护：登录成功即清除该 IP 累计计数；封锁/计数均到期自动回收。
 */
const DEFAULT_MAX_FAILS = +(process.env.INTRUSION_IP_MAX_FAILS || 20);
const DEFAULT_BLOCK_MS = +(process.env.INTRUSION_IP_BLOCK_MS || 30 * 60 * 1000);
const DEFAULT_WINDOW_MS = +(process.env.INTRUSION_IP_WINDOW_MS || 30 * 60 * 1000);

/**
 * @param {object} opts
 * @param {number} opts.maxFails  窗口内累计失败阈值
 * @param {number} opts.blockMs   封锁时长（毫秒）
 * @param {number} opts.windowMs  失败计数窗口（毫秒）
 * @param {(ip:string, info:object)=>void} opts.onBlock 阻断触发回调（接安全告警）
 * @param {()=>number} opts.now   时钟注入（单测用）
 */
export function createIntrusionGuard({
  maxFails = DEFAULT_MAX_FAILS,
  blockMs = DEFAULT_BLOCK_MS,
  windowMs = DEFAULT_WINDOW_MS,
  onBlock = null,
  now = () => Date.now(),
} = {}) {
  const fails = new Map();  // ip → { count, firstAt, lastAt }
  const blocks = new Map(); // ip → { until, reason, detail }

  function sweep() {
    const t = now();
    for (const [ip, b] of blocks) if (b.until <= t) blocks.delete(ip);
    for (const [ip, f] of fails) if (f.firstAt + windowMs <= t) fails.delete(ip);
  }

  /** 该 IP 当前是否处于自动阻断期 */
  function isBlocked(ip) {
    if (!ip) return false;
    const b = blocks.get(ip);
    if (!b) return false;
    if (b.until <= now()) { blocks.delete(ip); return false; }
    return true;
  }

  /** 记录一次认证失败；返回是否触发阻断及剩余次数 */
  function recordFailure(ip, detail = '') {
    if (!ip) return { blocked: false, count: 0 };
    sweep();
    if (isBlocked(ip)) return { blocked: true, count: fails.get(ip)?.count || 0 };
    const t = now();
    const rec = fails.get(ip) || { count: 0, firstAt: t, lastAt: t };
    rec.count += 1;
    rec.lastAt = t;
    fails.set(ip, rec);
    if (rec.count >= maxFails) {
      const until = t + blockMs;
      blocks.set(ip, { until, reason: `窗口内累计 ${rec.count} 次认证失败`, detail });
      fails.delete(ip);
      if (typeof onBlock === 'function') {
        try { onBlock(ip, { count: rec.count, until, detail }); } catch { /* 告警失败不影响阻断 */ }
      }
      return { blocked: true, count: rec.count };
    }
    return { blocked: false, count: rec.count, remaining: Math.max(0, maxFails - rec.count) };
  }

  /** 认证成功：清除该 IP 累计计数（避免正常用户被误封） */
  function recordSuccess(ip) {
    if (!ip) return;
    fails.delete(ip);
  }

  /** 供监控/自检读取当前状态（不含 IP 明细，避免泄露） */
  function stats() {
    sweep();
    return { blockedIPs: blocks.size, trackingIPs: fails.size, maxFails, blockMs, windowMs };
  }

  /** 手动解除（运维处置）；不传 ip 清空全部 */
  function clear(ip) {
    if (ip) { fails.delete(ip); blocks.delete(ip); }
    else { fails.clear(); blocks.clear(); }
  }

  return { isBlocked, recordFailure, recordSuccess, stats, clear, sweep };
}

export default { createIntrusionGuard };
