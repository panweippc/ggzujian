/**
 * 数据大屏秒级推送调度器
 *
 * 设计要点：
 * 1. 每个启用大屏按自己的 refreshMs 独立节拍，只查一次库聚合全部报表，再广播一次
 * 2. 只有该屏有在线订阅者时才跑 SQL（sseBus 按 username 连接，这里靠 activeScreens 标记）
 * 3. 前端通过 GET /api/sse/notifications 的同一连接监听 'screen' 事件，无需新增鉴权面
 * 4. 单屏取数失败不影响其他屏；串行执行避免 SQL 并发打爆数据库
 */
import { sseBus } from './sse-bus.js';
import { aggregateScreenData } from './screen-data.js';

export function createScreenPushScheduler({ pool, logger, tickMs = 1000 }) {
  const log = logger || console;
  const activeScreens = new Map(); // code -> 最后订阅时间戳
  const lastRun = new Map();       // code -> 上次取数时间
  const running = new Set();       // 正在取数的屏，防重入
  let timer = null;

  /** 前端订阅某屏：标记活跃；取消订阅靠超时自动过期 */
  function touch(code) {
    if (!code) return;
    activeScreens.set(String(code).slice(0, 64), Date.now());
  }

  function isActive(code) {
    const t = activeScreens.get(code);
    return t && Date.now() - t < 90_000; // 90s 无订阅视为离屏
  }

  async function tick() {
    if (running.size) return;
    let configs = [];
    try {
      const [rows] = await pool.execute('SELECT code, refreshMs FROM screen_configs WHERE status=1');
      configs = rows;
    } catch (e) {
      log.warn?.('[screen-push] 读取大屏配置失败：' + e.message);
      return;
    }
    for (const cfg of configs) {
      const code = cfg.code;
      if (!isActive(code)) continue;
      const interval = Math.max(500, Number(cfg.refreshMs) || 1000);
      if (Date.now() - (lastRun.get(code) || 0) < interval) continue;
      if (running.has(code)) continue;
      running.add(code);
      lastRun.set(code, Date.now());
      aggregateScreenData(pool, code)
        .then((payload) => {
          if (payload && activeScreens.has(code)) {
            sseBus.broadcast('screen', payload, '');
          }
        })
        .catch((e) => log.warn?.(`[screen-push] ${code} 取数失败：${e.message}`))
        .finally(() => running.delete(code));
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => { tick().catch(() => {}); }, tickMs);
    timer.unref?.();
    log.info?.(`[screen-push] 秒级推送调度已启动，tick=${tickMs}ms`);
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    activeScreens.clear();
  }

  return { start, stop, touch, tick, activeScreens, isActive };
}
