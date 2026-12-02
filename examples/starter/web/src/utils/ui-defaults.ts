/**
 * 全局 UI 公共设置（单一来源，单一职责）
 *
 * 把散落在各页面的一致性约定收口到这里，新增页面/菜单直接引用即可，
 * 不需要各自硬编码。对应 server/scripts/check-ui-conventions.mjs 自动门禁：
 * 新增代码若绕过这些约定（硬编码 pageSize、裸 toLocaleString 等）会被检出。
 *
 * 覆盖：分页大小 / 时间格式 / 空态与错误文案 / 状态色 / ID 与操作列 / 数字金额 / 校验时机 / 导出文件名。
 */

// ========== 1. 分页 ==========
/** 所有表格默认每页条数 */
export const PAGE_SIZE = 20;
/** 可选页码档位（供支持切换 pageSize 的表格使用） */
export const PAGE_SIZES = [10, 20, 50, 100];

// ========== 2. 时间格式 ==========
/** 统一时间格式：YYYY-MM-DD HH:mm:ss */
export function formatDateTime(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  const d = v instanceof Date ? v : new Date(String(v).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
/** 统一日期格式：YYYY-MM-DD */
export function formatDateOnly(v: unknown): string {
  const s = formatDateTime(v);
  return s === '—' ? s : s.slice(0, 10);
}

// ========== 3. 空态与错误文案 ==========
export const EMPTY_TEXT = '暂无数据';
export const EMPTY_TEXT_TABLE = '暂无数据';
export const EMPTY_TEXT_SELECT = '暂无选项';
export const LOADING_TEXT = '加载中…';
export const ERROR_LOAD = '加载失败，请重试';
export const ERROR_SAVE = '保存失败，请重试';
export const ERROR_DELETE = '删除失败，请重试';
export const CONFIRM_DELETE = '确定要删除吗？此操作不可恢复。';
export const NO_MORE = '没有更多了';

// ========== 4. 状态枚举与颜色映射 ==========
/** 通用状态色（Element Plus tag type）*/
export const STATUS_TAGS: Record<string, string> = {
  // 英文枚举（后端原始值）
  success: 'success', ok: 'success', enabled: 'success', active: 'success', online: 'success',
  pending: 'warning', warn: 'warning', running: 'warning', paused: 'warning',
  fail: 'danger', failed: 'danger', error: 'danger', disabled: 'danger', offline: 'danger', danger: 'danger',
  info: 'info', unknown: 'info',
  // 中文显示值
  启用: 'success', 在职: 'success', 正常: 'success', 已完成: 'success', 成功: 'success', 通过: 'success', 在线: 'success',
  停用: 'info', 禁用: 'info', 离职: 'info', 关闭: 'info', 已撤销: 'info',
  待处理: 'warning', 处理中: 'warning', 待办: 'warning', 待审批: 'warning', 暂停: 'warning', 警告: 'warning',
  失败: 'danger', 异常: 'danger', 驳回: 'danger', 已删除: 'danger', 离线: 'danger', 故障: 'danger',
};
export const statusTag = (status: unknown): string => STATUS_TAGS[String(status ?? '')] || 'info';

// ========== 5. ID 列与操作列规范 ==========
/** ID 列统一宽度与对齐 */
export const ID_COLUMN = { width: 80, align: 'center' } as const;
/** 操作列统一宽度（按按钮数量选档）与固定右侧 */
export const ACTION_COLUMN = { width: 220, fixed: 'right' as const, align: 'center' as const };
/** 操作按钮统一顺序：查看 → 编辑 → 其他 → 删除 */
export const ACTION_ORDER = ['查看', '编辑', '权限', '重置密码', '删除'] as const;

// ========== 6. 数字与金额格式 ==========
/** 金额：¥ + 千分位 + 2 位小数 */
export function formatAmount(v: unknown): string {
  const n = Number(v || 0);
  return `¥${n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
/** 数字：千分位 */
export function formatNumber(v: unknown): string {
  const n = Number(v || 0);
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}
/** 字节数：自动单位 */
export function formatBytes(b: unknown): string {
  const n = Number(b || 0);
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

// ========== 7. 表单校验时机 ==========
/** 输入框/文本域：失焦校验；下拉/单选/多选/开关：变更即校验 */
export const RULE_TRIGGER_INPUT = 'blur' as const;
export const RULE_TRIGGER_SELECT = 'change' as const;

// ========== 8. 导出文件名 ==========
/**
 * 导出文件名：原样保留传入名称（含中文），追加时间戳避免覆盖。
 * 不做 transliterate/去中文 —— 用户要求中文文件名原样保留。
 */
export function buildExportFilename(name: string): string {
  const base = String(name || '导出数据').trim() || '导出数据';
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${base}_${ts}`;
}

// ========== 9. 后端错误码（前端按 code 分类处理）==========
export const CODE_OK = 0;
export const ERROR_CODES = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 400,
  BUSINESS: 1,
} as const;
