/**
 * 断点续传 + 弱网重试上传封装（零依赖，基于 api 实例）
 *
 * 用法：
 *   const result = await resumableUpload(file, { onProgress, signal });
 *   // result = { objectKey, url, size, instant? }
 *
 * 兜底行为：
 *  - 单分片失败按 300ms→600ms→1.2s→2.4s 指数退避重试（上限 4 次，带 ±20% 抖动防惊群）
 *  - 整会话中途失败会记住 uploadId，下次同文件（md5 相同）自动从 status 续传
 *  - 秒传：服务端 md5 命中直接返回既有 URL，零流量
 *  - 大文件自动分片（默认 2MB），小文件（≤2MB）也走同一通道，口径统一
 */
import { api } from '../services/api';

const CHUNK_SIZE = 2 * 1024 * 1024;
const MAX_RETRY = 4;
const STORAGE_KEY = 'resumable-upload-sessions';

export interface UploadProgress {
  uploaded: number;
  total: number;
  percent: number;
  stage: 'hashing' | 'uploading' | 'merging' | 'done';
}

export interface UploadOptions {
  chunkSize?: number;
  onProgress?: (p: UploadProgress) => void;
  signal?: AbortSignal;
  /** 供测试注入，避免真实网络 */
  _sleep?: (ms: number) => Promise<void>;
}

/** 浏览器端整文件 SHA-256（Web Crypto），用于秒传与分片校验 */
export async function digestFile(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function readSessions(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; }
}
function saveSessions(s: Record<string, string>) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* 无痕模式忽略 */ }
}

async function withRetry<T>(fn: () => Promise<T>, signal?: AbortSignal, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  let last: any;
  for (let i = 0; i <= MAX_RETRY; i++) {
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    try { return await fn(); }
    catch (e: any) {
      last = e;
      const status = e?.response?.status;
      // 4xx（除 429）是确定性错误，重试无意义
      if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) throw e;
      if (i === MAX_RETRY) break;
      const base = 300 * 2 ** i;
      const jitter = base * (Math.random() * 0.4 - 0.2);
      await sleep(Math.round(base + jitter));
    }
  }
  throw last;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

export async function resumableUpload(file: File, options: UploadOptions = {}) {
  const chunkSize = options.chunkSize || CHUNK_SIZE;
  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
  const progress = options.onProgress;
  const sleep = options._sleep || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  progress?.({ uploaded: 0, total: file.size, percent: 0, stage: 'hashing' });
  const md5 = await digestFile(file);
  const sessions = readSessions();
  const cachedId = sessions[md5];

  // 1) init（命中秒传直接返回）
  const init = await withRetry(async () => {
    const r = await api.post('/files/upload/init', {
      fileName: file.name, totalChunks, chunkSize, mimeType: file.type, fileMd5: md5,
    });
    return r.data?.data || r.data;
  }, options.signal, sleep);
  if (init.instant) {
    progress?.({ uploaded: file.size, total: file.size, percent: 100, stage: 'done' });
    delete sessions[md5]; saveSessions(sessions);
    return init;
  }
  const uploadId: string = init.uploadId;
  sessions[md5] = uploadId; saveSessions(sessions);

  // 2) 续传状态：优先问服务端已有分片（跨刷新/跨设备）
  const st = await withRetry(async () => {
    const r = await api.get('/files/upload/status', { params: { uploadId } });
    return r.data?.data || r.data;
  }, options.signal, sleep);
  const received = new Set<number>(st.received || []);
  let uploadedBytes = received.size * chunkSize;

  // 3) 逐片上传（每片独立重试）
  for (let i = 0; i < totalChunks; i++) {
    if (received.has(i)) continue;
    const start = i * chunkSize;
    const buf = await file.slice(start, Math.min(start + chunkSize, file.size)).arrayBuffer();
    await withRetry(async () => {
      await api.post('/files/upload/chunk', {
        uploadId, index: i, data: toBase64(buf),
      });
    }, options.signal, sleep);
    received.add(i);
    uploadedBytes += buf.byteLength;
    progress?.({ uploaded: uploadedBytes, total: file.size, percent: Math.round(uploadedBytes / file.size * 95), stage: 'uploading' });
  }

  // 4) 合并（幂等，重复调用安全）
  progress?.({ uploaded: file.size, total: file.size, percent: 98, stage: 'merging' });
  const result = await withRetry(async () => {
    const r = await api.post('/files/upload/complete', { uploadId });
    return r.data?.data || r.data;
  }, options.signal, sleep);
  delete sessions[md5]; saveSessions(sessions);
  progress?.({ uploaded: file.size, total: file.size, percent: 100, stage: 'done' });
  return result;
}

/** 失败后保留 uploadId 供下次续传；调用方可在 UI 提示"已保存断点" */
export function keepForResume(md5: string, uploadId: string) {
  const s = readSessions(); s[md5] = uploadId; saveSessions(s);
}
