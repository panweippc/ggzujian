/**
 * 通知桥接器 —— 把审计层的每一次业务写操作，按规则回传到消息中心。
 *
 * 设计要点：
 *  1. 挂在 writeAudit 出口，覆盖所有菜单（显式审计 + auto-audit 全域）
 *  2. 规则驱动：notification_rules 按 (module, action) 匹配，'*' 通配， specificity 高的优先
 *  3. 防循环：message/notification 模块自身、以及桥接器发出的通知不再触发桥接
 *  4. 异步非阻塞：审计响应不等待通知发送；通知失败绝不影响业务
 *  5. 结果回传：needResult 的通知带 bizId + originator，业务完成后调 /notifications/result 闭环
 */
import { sendMessage } from './message-channels.js';
import { sseBus } from './sse-bus.js';
import { resolveRecipientsByOrg, resolveEventOrg } from './recipient-resolver.js';

const SELF_MODULES = new Set(['message', 'notification', 'notification_rule', 'audit']);
const NOISE_ACTIONS = new Set(['read', 'heartbeat']);
const ruleCache = new Map();
let cacheAt = 0;
const CACHE_MS = 30_000;

/** 加载启用规则（30s 缓存，管理端改规则后自然失效） */
async function loadRules(pool) {
  const now = Date.now();
  if (ruleCache.has('rules') && now - cacheAt < CACHE_MS) return ruleCache.get('rules');
  try {
    const [rows] = await pool.execute(
      'SELECT * FROM notification_rules WHERE status=1 ORDER BY sort ASC, id ASC'
    );
    ruleCache.set('rules', rows);
    cacheAt = now;
    return rows;
  } catch {
    return ruleCache.get('rules') || [];
  }
}

export function clearRuleCache() {
  ruleCache.clear();
  cacheAt = 0;
}

/** 打分：精确 module+action=4，模块通配=3，动作通配=2，全通配=1；同分取 sort 靠前 */
function matchScore(rule, module, action) {
  const m = rule.module === '*' || rule.module === module;
  const a = rule.action === '*' || rule.action === action;
  if (!m || !a) return 0;
  return (rule.module === module ? 2 : 0) + (rule.action === action ? 2 : 0) + 1;
}

/** 渲染模板：{module} {action} {target} {operator} {detail} {name} {bizId} {resultStatus} */
function render(tpl, ctx) {
  if (tpl == null) return '';
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (ctx[k] != null ? String(ctx[k]) : ''));
}

/** 解析接收人：委托给按辖区动态解析模块（兼容原用户名 / role:xxx / * 语法） */
async function resolveRecipients(pool, raw, ctx = {}) {
  return resolveRecipientsByOrg(pool, raw, ctx);
}

/**
 * 审计事件 → 通知回传（内部异步执行）
 * @param {object} pool mysql2 连接池
 * @param {object} evt { module, action, targetName, targetId, username, detail, req }
 */
export async function bridgeAuditEvent(pool, evt = {}) {
  const module = String(evt.module || '');
  const action = String(evt.action || '');
  if (SELF_MODULES.has(module) || NOISE_ACTIONS.has(action)) return { skipped: 'self_or_noise' };

  const rules = await loadRules(pool);
  if (!rules.length) return { skipped: 'no_rules' };

  const candidates = rules
    .map((r) => ({ rule: r, score: matchScore(r, module, action) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!candidates.length) return { skipped: 'no_match' };

  const chosen = candidates.slice(0, 2).map((x) => x.rule); // 最多命中 2 条，防刷屏
  const ctx = {
    module, action,
    name: chosen[0].name,
    target: evt.targetName || evt.targetId || '',
    operator: evt.username || '系统',
    detail: evt.detail || '',
    bizId: evt.bizId || '',
    resultStatus: '',
  };
  const eventOrg = resolveEventOrg(evt);
  const recipients = await resolveRecipients(pool, chosen[0].recipients, {
    eventOrg, operatorOrg: evt.operatorOrg || null,
  });
  if (recipients.skipped?.length) {
    console.warn('[notification-bridge] 辖区收件人跳过:', recipients.skipped.join('; '));
  }
  const targets = recipients.broadcast ? ['*'] : recipients.users;
  // fail-closed：辖区表达式无收件人时不兜底发 admin（避免跨辖区泄露），直接跳过
  if (!targets.length) return { skipped: 'no_recipient', reason: recipients.skipped };

  const channels = String(chosen[0].channels || 'inapp').split(',').map((s) => s.trim()).filter(Boolean);
  const title = render(chosen[0].titleTemplate, ctx);
  const content = render(chosen[0].contentTemplate, ctx);
  const link = chosen[0].link || null;
  const needResult = !!chosen[0].needResult;
  const bizId = evt.bizId || `${module}:${action}:${Date.now()}`;

  const results = [];
  for (const to of targets) {
    for (const channel of channels) {
      try {
        // 站内信落 notifications 时补来源字段与结果回传标记
        const res = await sendMessage(pool, {
          channel, to, title, content, link, type: chosen[0].type || 'system',
          _meta: needResult ? {
            sourceModule: module, sourceAction: action, bizId, originator: evt.username || '',
            expectResult: 1,
          } : { sourceModule: module, sourceAction: action, bizId },
        });
        results.push({ to, channel, ok: res.ok });
        if (channel === 'inapp' && res.ok) {
          sseBus.broadcast('notification', {
            title, type: chosen[0].type || 'system', link, at: Date.now(),
            sourceModule: module, bizId, expectResult: needResult,
          }, to === '*' ? '' : to);
        }
      } catch (e) {
        results.push({ to, channel, ok: false, error: e.message });
      }
    }
  }
  return { matched: chosen.length, title, targets, results };
}

/**
 * 由 writeAudit 调用的钩子：fire-and-forget，绝不阻塞审计或业务。
 * 通过 req.app.locals 取 pool，并打防循环标记。
 */
export function notifyFromAudit(req, fields) {
  try {
    if (req?._notificationBridged) return;
    req._notificationBridged = true;
    const pool = req?.app?.locals?.pool;
    if (!pool) return;
    const evt = {
      module: fields.module,
      action: fields.action,
      targetName: fields.targetName,
      targetId: fields.targetId,
      username: fields.username,
      detail: fields.detail,
      bizId: fields.bizId || fields.targetId || undefined,
      // 数据所属组织：优先业务显式传入，其次取当前请求的组织上下文（供按辖区动态分发）
      orgId: fields.orgId || req?.orgScope?.primaryCode || undefined,
      orgScope: req?.orgScope,
    };
    Promise.resolve(bridgeAuditEvent(pool, evt)).catch(() => {});
  } catch { /* 通知钩子异常绝不影响审计 */ }
}

/** 管理端改规则后调用，清缓存 */
export function onRulesChanged() { clearRuleCache(); }
