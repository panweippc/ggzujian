#!/usr/bin/env node
/**
 * 等保三级专属控制点核验（零依赖）。
 *
 * 与 check-compliance.mjs 的关系：
 *  - check-compliance.mjs：面覆盖，输出 pass/missing/manual 的证据包
 *  - 本脚本：三级**专属**控制点的代码落地闭环核验，重点查"挂着三级名但没有真实现"的缺口
 *
 * 覆盖：
 *   1) 入侵防范：IP 维度自动阻断（检测 + 自动阻断 + 告警 + 误封保护）
 *   2) 审计防篡改：哈希链落地（外部存证/第三方时间戳属制度项，标 manual）
 *   3) 密钥管理：独立密钥 + 轮换位 + 生产环境拒绝回退
 *   4) 多因素：TOTP 机制落地（是否强制启用属策略项，标 manual）
 *   5) 剩余信息保护：服务端会话清理 + 客户端敏感数据清除
 *   6) 通信保密性：helmet/HSTS 代码层（生产强制 HTTPS 属部署项，标 manual）
 *   7) 备份恢复：定期恢复演练（需真实演练记录，标 manual）
 *
 * 用法：node scripts/check-level3.mjs [--json] [--strict]
 *   --strict 时 manual/warn 也视为未通过。
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, finish, readOr, rel, walk, SERVER, ROOT, WEB } from './_check-utils.mjs';

const args = parseArgs();
const findings = [];
const add = (level, message, file) => findings.push({ level, message, ...(file ? { file: rel(file) } : {}) });

const serverJs = readOr(path.join(SERVER, 'server.js'));
const envExample = readOr(path.join(SERVER, '.env.example'));
const auditChain = readOr(path.join(SERVER, 'services', 'audit-chain.js'));
const signature = readOr(path.join(SERVER, 'services', 'signature.js'));
const sessionRegistry = readOr(path.join(SERVER, 'services', 'session-registry.js'));
const guardFile = path.join(SERVER, 'services', 'intrusion-guard.js');
const guardSrc = readOr(guardFile);
const webFiles = walk(path.join(WEB, 'src'), { exts: ['.ts', '.vue', '.js'], skip: ['node_modules'] });
const webSrc = webFiles.map((f) => readOr(f)).join('\n');
const sqlSrc = ['db-all.sql', 'db-extend-password-policy.sql'].map((f) => readOr(path.join(SERVER, f))).join('\n');

// ===== 1. 入侵防范：IP 自动阻断 =====
const guardWired = fs.existsSync(guardFile)
  && /isBlocked\(req\.ip\)/.test(serverJs)
  && /recordFailure\(req\.ip/.test(serverJs)
  && /recordSuccess\(req\.ip\)/.test(serverJs)
  && /ip_auto_blocked/.test(serverJs);
if (guardWired) {
  add('pass', 'IP 维度自动阻断：服务已实现 + 登录入口拦截/累计/成功清除 + 自动阻断告警', guardFile);
} else {
  add('critical', 'IP 维度自动阻断缺失或未接入登录（三级要求检测入侵行为并自动阻断，账号锁定无法覆盖跨账号喷洒）', guardFile);
}
if (/recordSuccess\(ip\)/.test(guardSrc) && /sweep\(\)/.test(guardSrc)) {
  add('pass', '误封保护：认证成功清除累计 + 封锁/计数到期自动回收', guardFile);
} else {
  add('warn', '误封保护缺失：IP 累计无成功清除或无到期回收', guardFile);
}
if (/INTRUSION_IP_MAX_FAILS/.test(envExample) && /INTRUSION_IP_BLOCK_MS/.test(envExample)) {
  add('pass', '阻断策略可配置：INTRUSION_IP_MAX_FAILS / INTRUSION_IP_BLOCK_MS 已在 .env.example', path.join(SERVER, '.env.example'));
} else {
  add('warn', '阻断策略未配置化：阈值/时长硬编码，生产无法按基线调整', path.join(SERVER, '.env.example'));
}
add('manual', '入侵阻断生产有效性（封禁时长、误封率、告警到达）需真机抽查（材料：安全告警记录）');

// ===== 2. 审计防篡改 =====
if (/rowHashOf/.test(auditChain) && /verifyChain/.test(auditChain) && /sha256/i.test(auditChain)) {
  add('pass', '审计哈希链已实现（rowHash=SHA256(prevHash+字段)，verifyChain 逐行重算发现篡改）', path.join(SERVER, 'services', 'audit-chain.js'));
} else {
  add('critical', '审计哈希链缺失（三级要求审计记录不可被删除/修改/覆盖）', path.join(SERVER, 'services', 'audit-chain.js'));
}
if (/withChainLock/.test(auditChain)) {
  add('pass', '哈希链并发安全：串行锁避免并发请求取到同一 prevHash 导致断链', path.join(SERVER, 'services', 'audit-chain.js'));
} else {
  add('warn', '哈希链无串行锁：高并发下可能断链', path.join(SERVER, 'services', 'audit-chain.js'));
}
add('manual', '审计记录外部存证/第三方时间戳（防内部重算）需制度与外部服务配合（材料：只写介质或可信时间戳配置）');
// 审计归档服务需要删除已归档的过期记录，不能简单加 BEFORE DELETE 触发器一刀切禁止；
// 「防非授权删除」依赖 DB 账号权限最小化（应用账号无直接 DELETE 权限），属部署/DBA 制度项。
add('manual', '审计记录防非授权删除（归档服务需删过期记录，不能一刀切禁删）依赖 DB 账号权限最小化，需人工确认（材料：应用账号授权清单）');

// ===== 3. 密钥独立管理与轮换 =====
const keySlots = ['JWT_SECRET', 'REFRESH_SECRET', 'SIGN_SECRET', 'DATA_ENCRYPT_KEY', 'BACKUP_ENCRYPT_KEY'];
const missingSlots = keySlots.filter((k) => !new RegExp('^\\s*' + k + '\\s*=', 'm').test(envExample));
if (missingSlots.length === 0) {
  add('pass', '密钥独立配置：JWT/刷新/签章/字段加密/备份加密 5 类密钥各有独立配置位', path.join(SERVER, '.env.example'));
} else {
  add('critical', `密钥独立配置缺失：${missingSlots.join(' / ')} 未单列配置位`, path.join(SERVER, '.env.example'));
}
const prevSlots = ['JWT_SECRET_PREVIOUS', 'REFRESH_SECRET_PREVIOUS', 'DATA_ENCRYPT_KEY_PREVIOUS'];
if (prevSlots.every((k) => new RegExp('^\\s*' + k + '\\s*=', 'm').test(envExample))) {
  add('pass', '密钥轮换位：JWT/刷新/字段加密均预留 PREVIOUS 旧密钥位（无缝轮换）', path.join(SERVER, '.env.example'));
} else {
  add('warn', '密钥轮换位不全：缺少 PREVIOUS 位会导致轮换时旧数据无法解密', path.join(SERVER, '.env.example'));
}
if (/isProd/.test(signature) && /throw new Error/.test(signature) && /SIGN_SECRET/.test(signature)) {
  add('pass', '生产密钥兜底拒绝：未独立配置 SIGN_SECRET 时生产环境拒绝启动', path.join(SERVER, 'services', 'signature.js'));
} else {
  add('critical', '生产密钥兜底拒绝缺失：可能用内置/回退密钥签出"看似有效"的记录', path.join(SERVER, 'services', 'signature.js'));
}
add('manual', '密钥轮换台账与保管记录（轮换周期、经办人、保管介质）需人工维护（材料：密钥台账）');

// ===== 4. 多因素认证 =====
if (/totp\/(bind|enable|verify)|totpSecret/i.test(serverJs) || /totp/i.test(webSrc)) {
  add('pass', 'TOTP 机制已落地：绑定/校验端点 + 前端设置组件存在', path.join(SERVER, 'server.js'));
} else {
  add('critical', 'TOTP 机制缺失（三级要求重要系统启用双因素身份鉴别）', path.join(SERVER, 'server.js'));
}
add('manual', '是否强制启用第二因素（全员/管理员/敏感操作）属安全策略，需人工确认（材料：登录策略配置）');

// ===== 5. 剩余信息保护 =====
if (/kickSession/.test(serverJs) && /purgeStaleSessions/.test(sessionRegistry)) {
  add('pass', '服务端会话清理：登出精确踢会话 + 过期会话定时清除', path.join(SERVER, 'server.js'));
} else {
  add('warn', '服务端会话清理不完整', path.join(SERVER, 'server.js'));
}
if (/localStorage\.(removeItem|clear)/.test(webSrc)) {
  add('pass', '客户端敏感数据清除：登出/超时清理 token 与 localStorage', path.join(WEB, 'src'));
} else {
  add('warn', '客户端未见 localStorage 清理逻辑', path.join(WEB, 'src'));
}

// ===== 6. 通信保密性 =====
if (/helmet\(/.test(serverJs)) {
  add('pass', '通信加固代码层：helmet 已挂载（默认含 HSTS/X-Content-Type-Options 等）', path.join(SERVER, 'server.js'));
} else {
  add('warn', 'helmet 未挂载', path.join(SERVER, 'server.js'));
}
add('manual', '生产强制 HTTPS/TLS 与证书有效性需部署层确认（材料：nginx/TLS 配置）');

// ===== 7. 备份恢复 =====
add('manual', '定期恢复演练（三级要求定期演练并留存记录）需人工执行（材料：恢复演练记录与耗时/RTO 报告）');

finish('等保三级专属控制点核验', '三级专项：入侵阻断/审计防篡改/密钥管理/多因素/剩余信息/通信/备份', findings, args, {
  disclaimer: '技术项自查预检，非等级保护测评结论',
});
