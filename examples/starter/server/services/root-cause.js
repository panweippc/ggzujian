/**
 * 根因归因服务（纯规则引擎，零外部依赖）
 *
 * 四路信号：日志错误统计 / 最近自检结果 / 最近部署与配置变更 / 症状关键词。
 * 所有 provider 均可注入，缺失或抛错时按空信号处理，绝不阻断主流程。
 * LLM 解读是可选增强：enrich(adapter) 返回一个 (diagnosis) => Promise<diagnosis> 的增强器，
 * 只在 adapter.chat(prompt) 成功时追加 llmInsight，失败自动忽略。
 */
const KEYWORD_RULES = [
  { re: /超时|timeout|延迟|响应慢|slow|性能/i, type: 'latency', suggestion: '排查慢查询、上游超时时间与连接池配置' },
  { re: /数据库|mysql|postgres|连接|connection|死锁|deadlock|锁表/i, type: 'database', suggestion: '检查数据库连通性、慢查询日志与连接池状态' },
  { re: /权限|登录|认证|unauthorized|forbidden|token|401|403/i, type: 'authentication', suggestion: '核对账号角色、令牌有效期与权限矩阵' },
  { re: /部署|发布|上线|重启|deploy|配置变更|config/i, type: 'deployment', suggestion: '比对最近一次发布/配置变更的时间点与回滚方案' },
  { re: /内存|oom|泄漏|memory|cpu|满载/i, type: 'resource', suggestion: '检查进程内存曲线、定时任务与资源上限' },
  { re: /文件|上传|存储|storage|磁盘|disk|oss|minio/i, type: 'storage', suggestion: '检查存储驱动可用空间、凭证与网络连通性' },
];

async function safeList(fn, args) {
  if (typeof fn !== 'function') return [];
  try {
    const result = await fn(args);
    return Array.isArray(result) ? result : [];
  } catch { return []; }
}

function codeOf(log) {
  if (log == null || typeof log !== 'object') return '(unknown)';
  return log.errorCode ?? log.error_code ?? log.code ?? log.errCode ?? '(unknown)';
}

function confidenceOfCount(count) {
  if (count >= 5) return 0.9;
  if (count >= 3) return 0.8;
  if (count >= 2) return 0.65;
  return 0.45;
}

/**
 * @param {object} options
 * @param {object} [options.logger]
 * @param {object} [options.logProvider]    需 query({windowMinutes, limit}) => Array
 * @param {object} [options.checkProvider]  需 latest({limit}) => Array
 * @param {object} [options.deployProvider] 需 recent({windowMinutes, limit}) => Array
 */
export function createRootCauseService({ logger, logProvider, checkProvider, deployProvider } = {}) {
  const log = logger || console;

  /** 聚合四路信号，产出按信心度降序的候选原因 */
  async function diagnose({ symptom, windowMinutes = 60, limit = 100 } = {}) {
    const window = Number(windowMinutes) > 0 ? Number(windowMinutes) : 60;
    const size = Number(limit) > 0 ? Number(limit) : 100;
    const text = String(symptom ?? '');

    const [allLogs, allChecks, allDeploys] = await Promise.all([
      safeList(logProvider?.query?.bind(logProvider), { windowMinutes: window, limit: size }),
      safeList(checkProvider?.latest?.bind(checkProvider), { limit: size }),
      safeList(deployProvider?.recent?.bind(deployProvider), { windowMinutes: window, limit: size }),
    ]);

    const relatedLogs = allLogs.slice(0, size);
    const checkResults = allChecks.slice(0, size);
    const recentChanges = allDeploys.slice(0, size);
    const causes = [];

    // ① 日志错误码聚合
    const counts = new Map();
    for (const entry of relatedLogs) {
      const code = codeOf(entry);
      if (/^(0|ok|success|none|unknown)$/i.test(String(code))) continue;
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    if (ranked.length) {
      const [topCode, topCount] = ranked[0];
      causes.push({
        type: 'log_error_spike',
        confidence: confidenceOfCount(topCount),
        evidence: ranked.slice(0, 5).map(([code, n]) => `错误码 ${code} 在近 ${window} 分钟出现 ${n} 次`),
        suggestion: `优先排查错误码 ${topCode} 对应的调用链与上游依赖`,
      });
    }

    // ② 最近自检 fail/warn
    const failed = checkResults.filter((c) => /fail|error|critical/i.test(String(c?.status)));
    const warned = checkResults.filter((c) => /warn/i.test(String(c?.status)));
    const picked = failed.length ? failed : warned;
    if (picked.length) {
      causes.push({
        type: 'failed_self_check',
        confidence: failed.length ? 0.85 : 0.55,
        evidence: picked.slice(0, 5).map((c) => `自检 ${c?.name || c?.id || '未知项'} 状态=${c?.status}`),
        suggestion: '按失败的自检项逐项恢复，再复跑自检确认',
      });
    }

    // ③ 最近部署/配置变更
    if (recentChanges.length) {
      causes.push({
        type: 'recent_change',
        confidence: 0.65,
        evidence: recentChanges.slice(0, 5).map((d) => `近期变更 ${d?.title || d?.name || d?.id || '未知'} @ ${d?.at || d?.createdAt || '时间未知'}`),
        suggestion: '核对变更时间点与故障窗口，必要时执行回滚',
      });
    }

    // ④ 症状关键词
    for (const rule of KEYWORD_RULES) {
      if (rule.re.test(text)) {
        causes.push({
          type: rule.type,
          confidence: 0.5,
          evidence: [`症状「${text}」命中关键词规则 ${rule.type}`],
          suggestion: rule.suggestion,
        });
      }
    }

    causes.sort((a, b) => b.confidence - a.confidence);
    const top = causes[0];
    const summary = top
      ? `疑似 ${top.type}（置信度 ${Math.round(top.confidence * 100)}%）：${top.evidence[0]}；共分析 ${relatedLogs.length} 条日志、${checkResults.length} 项自检、${recentChanges.length} 次变更。`
      : `未发现明显根因（已分析 ${relatedLogs.length} 条日志、${checkResults.length} 项自检、${recentChanges.length} 次变更）。`;

    return {
      symptom: text,
      windowMinutes: window,
      causes,
      summary,
      relatedLogs,
      checkResults,
      recentChanges,
      generatedAt: new Date().toISOString(),
    };
  }

  /** 追加 LLM 解读（可选）：返回增强器，失败时原样返回规则结果 */
  function enrich(llmAdapter) {
    return async (diagnosis) => {
      if (typeof llmAdapter?.chat !== 'function') return diagnosis;
      try {
        const prompt = `你是运维根因分析助手。症状：${diagnosis?.symptom || ''}。规则引擎结论：${JSON.stringify(diagnosis?.causes || [])}。请给出简短补充解读与处置建议。`;
        const reply = await llmAdapter.chat(prompt);
        const insight = typeof reply === 'string' ? reply : (reply?.content ?? reply?.text ?? '');
        if (!insight) return diagnosis;
        return { ...diagnosis, llmInsight: String(insight) };
      } catch (e) {
        log.warn?.('[root-cause] LLM 解读失败，已忽略：', e?.message);
        return diagnosis;
      }
    };
  }

  return { diagnose, enrich };
}
