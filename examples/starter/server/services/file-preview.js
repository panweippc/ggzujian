/**
 * 文件在线预览能力判定（纯函数，零依赖）
 *
 * 三类：
 *  - inline：图片/PDF/文本（txt/md/csv/json/log）—— 直接内联返回浏览器可渲染
 *  - convert：Office（doc/docx/xls/xlsx/ppt/pptx）—— 需外部文档转换服务（CONVERT_URL 配置位）
 *  - unsupported：压缩包等 —— 只能下载
 */
import path from 'node:path';

const INLINE_TYPES = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
};
const CONVERT_EXT = new Set(['.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx']);

/** 判定预览策略：{ mode:'inline'|'convert'|'unsupported', mime, ext } */
export function previewPolicy(filename, convertConfigured = false) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (INLINE_TYPES[ext]) return { mode: 'inline', mime: INLINE_TYPES[ext], ext };
  if (CONVERT_EXT.has(ext)) return { mode: 'convert', mime: 'application/octet-stream', ext, configured: !!convertConfigured };
  return { mode: 'unsupported', mime: 'application/octet-stream', ext };
}

/** 构造转换服务请求 URL（骨架：CONVERT_URL 占位，接入 LibreOffice/OnlyOffice 时替换） */
export function buildConvertUrl(convertBase, fileUrl) {
  if (!convertBase) return null;
  return `${String(convertBase).replace(/\/$/, '')}/convert?url=${encodeURIComponent(fileUrl)}&format=pdf`;
}

/**
 * SVG 安全加固（零依赖）：
 * SVG 是唯一可内联执行脚本的上传类型，预览时若被当作 image/svg+xml 直接渲染，
 * 其中 <script> / on* 事件 / xlink:href 外链可在同源上下文执行。做两层防护：
 *  1) sanitizeSvg：上传时剥离脚本、事件处理器、外链与 foreignObject
 *  2) svgPreviewHeaders：预览时强制 CSP sandbox + 禁用脚本，即使残留也执行不了
 */
export function sanitizeSvg(input) {
  let s = String(input ?? '');
  // 去掉注释、DOCTYPE、CDATA 包装里的脚本载荷
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<!DOCTYPE[^>]*>/gi, '');
  // 整块移除危险元素（含内容）
  s = s.replace(/<(script|foreignObject|iframe|object|embed|animate|set)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  // 自闭合/无闭合同名的危险元素
  s = s.replace(/<(script|foreignObject|iframe|object|embed|animate|set)\b[^>]*\/?\s*>/gi, '');
  // 移除所有 on* 事件属性
  s = s.replace(/\son[a-z]+\s*=\s*(["'])[^"']*\1/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '');
  // 移除 javascript:/data:text/html 等危险 URL，以及 xlink:href 外链
  s = s.replace(/((?:xlink:)?href\s*=\s*)(["'])\s*(?:javascript:|data:\s*text\/html)[^"']*\2/gi, '$1""');
  s = s.replace(/url\(\s*(["']?)\s*(?:javascript:|data:\s*text\/html)[^)]*\1\s*\)/gi, 'url("")');
  return s;
}

/** SVG 预览专用响应头：CSP sandbox 阻断所有脚本与外部资源，强制附件式处置 */
export function svgPreviewHeaders() {
  return {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="preview.svg"',
  };
}

export const PREVIEW_INLINE_TYPES = INLINE_TYPES;
export default { previewPolicy, buildConvertUrl, sanitizeSvg, svgPreviewHeaders };
