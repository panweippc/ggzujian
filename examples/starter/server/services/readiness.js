/**
 * 就绪探针（/api/ready）—— 与 /api/health 的存活探针互补。
 *
 * health：进程活着就 200，不查依赖，供容器 liveness 使用。
 * ready：检查 DB 连通与关键配置，供 K8s readiness / 发布灰度使用；依赖异常返回 503。
 * 外部 API 只报告"是否配置"，不做实时探测（避免 readiness 被第三方拖慢），
 * 需要验证连通性请用管理员接口 POST /api/cap/external/probe。
 */
const PLACEHOLDER = /请替换|changeme|change_me|your[-_]|replace[-_]?me/i;

function configured(v) {
  return !!v && !PLACEHOLDER.test(String(v)) && String(v).length >= 8;
}

/**
 * @param {object} config
 * @param {object} [config.pool] 连接池（需 execute）
 * @param {object} [config.env] 环境变量对象，默认 process.env
 * @param {number} [config.timeoutMs] DB 探测超时，默认 2000
 */
export function createReadinessService({ pool, env = process.env, timeoutMs = 2000 } = {}) {
  async function check() {
    const checks = {
      db: false,
      config: false,
      external: {
        configured: !!env.EXTERNAL_API_URL,
        checked: false,
        note: '仅报告配置状态；连通性请用 POST /api/cap/external/probe 手动验证',
      },
    };

    try {
      await Promise.race([
        pool?.execute?.('SELECT 1') ?? Promise.reject(new Error('pool 未注入')),
        new Promise((_, reject) => setTimeout(() => reject(new Error('db probe timeout')), Math.max(1, timeoutMs))),
      ]);
      checks.db = true;
    } catch { /* 依赖异常不抛给探针调用方，按 degraded 返回 */ }

    checks.config = configured(env.JWT_SECRET) && configured(env.REFRESH_SECRET);
    const ready = checks.db && checks.config;
    return {
      ready,
      status: ready ? 'ready' : 'degraded',
      checks,
      at: new Date().toISOString(),
    };
  }

  function handler(_req, res) {
    return check().then((data) => {
      res.status(data.ready ? 200 : 503).json({
        success: data.ready,
        code: data.ready ? 0 : 503,
        data,
      });
    }).catch(() => {
      res.status(503).json({ success: false, code: 503, data: { ready: false, status: 'degraded' } });
    });
  }

  return { check, handler };
}

export default { createReadinessService };
