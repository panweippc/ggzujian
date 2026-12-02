/**
 * 配置变更审计与回滚（与 runtime-config.js 协作，但不修改它）
 *
 * 建表 SQL（主代理加到迁移脚本）：
 *
 * CREATE TABLE IF NOT EXISTS `config_audit` (
 *   `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
 *   `config_key` VARCHAR(191) NOT NULL,
 *   `old_value` TEXT,
 *   `new_value` TEXT,
 *   `operator` VARCHAR(128) NOT NULL DEFAULT '',
 *   `reason` VARCHAR(512) NOT NULL DEFAULT '',
 *   `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 *   PRIMARY KEY (`id`),
 *   KEY `idx_config_audit_key` (`config_key`, `id`)
 * ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
 *
 * 回滚通过注入的 apply({key, value, operator}) 写回运行时配置；旧值为空一律拒绝，
 * 且只有 apply 成功后才追加一条新的回滚审计。服务层只抛带 code 的 Error。
 */
function serviceError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function serialize(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value);
}

function deserialize(value) {
  if (value === null || value === undefined || typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try { return JSON.parse(trimmed); } catch { return value; }
  }
  return value;
}

function parseRow(row) {
  if (!row) return null;
  return {
    ...row,
    id: row.id,
    key: row.config_key,
    oldValue: deserialize(row.old_value),
    newValue: deserialize(row.new_value),
  };
}

/**
 * @param {object} options
 * @param {object} options.pool  注入数据库连接池（需 execute）
 * @param {function} [options.apply] 异步 ({key, value, operator}) => void，写回运行时配置
 * @param {object} [options.logger]
 */
export function createConfigAudit({ pool, apply, logger } = {}) {
  const log = logger || console;
  const requirePool = () => {
    if (!pool?.execute) throw serviceError(500, 'config-audit: 需要 pool.execute');
  };

  /** 记录一次配置变更 */
  async function record({ key, oldValue, newValue, operator, reason } = {}) {
    requirePool();
    if (key === undefined || key === null || String(key) === '') {
      throw serviceError(400, 'config-audit: key 必填');
    }
    const params = [
      String(key), serialize(oldValue), serialize(newValue),
      String(operator ?? ''), String(reason ?? ''),
    ];
    const [result] = await pool.execute(
      `INSERT INTO config_audit (config_key, old_value, new_value, operator, reason)
       VALUES (?,?,?,?,?)`,
      params
    );
    const entry = {
      id: result?.insertId,
      key: params[0],
      oldValue,
      newValue,
      operator: params[3],
      reason: params[4],
      createdAt: new Date().toISOString(),
    };
    log.info?.('[config-audit] 已记录配置变更', { id: entry.id, key: entry.key });
    return entry;
  }

  /** 变更历史：按 id 降序（最新在前） */
  async function history({ key, limit = 50 } = {}) {
    requirePool();
    const size = Number(limit) > 0 ? Math.trunc(Number(limit)) : 50;
    const [rows] = key
      ? await pool.execute(
        'SELECT * FROM config_audit WHERE config_key = ? ORDER BY id DESC LIMIT ?',
        [String(key), size]
      )
      : await pool.execute('SELECT * FROM config_audit ORDER BY id DESC LIMIT ?', [size]);
    return (rows || []).map(parseRow).sort((a, b) => Number(b.id) - Number(a.id));
  }

  /** 回滚到指定审计记录的旧值；旧值为空则拒绝 */
  async function rollback({ auditId, operator } = {}) {
    requirePool();
    if (auditId === undefined || auditId === null) {
      throw serviceError(400, 'config-audit: auditId 必填');
    }
    if (typeof apply !== 'function') {
      throw serviceError(500, 'config-audit: 未注入 apply 回调，无法写回运行时配置');
    }
    const [rows] = await pool.execute(
      'SELECT * FROM config_audit WHERE id = ? LIMIT 1', [auditId]
    );
    const row = rows?.[0];
    if (!row) throw serviceError(404, 'config-audit: 审计记录不存在');

    const oldValue = deserialize(row.old_value);
    if (oldValue === null || oldValue === undefined || oldValue === '') {
      throw serviceError(400, 'config-audit: 旧值为空，不允许回滚');
    }

    await apply({ key: row.config_key, value: oldValue, operator: operator ?? row.operator ?? '' });
    return record({
      key: row.config_key,
      oldValue: deserialize(row.new_value),
      newValue: oldValue,
      operator,
      reason: `回滚审计记录 #${auditId}`,
    });
  }

  return { record, history, rollback };
}
