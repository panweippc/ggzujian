/**
 * 轻量请求包装：统一 loading 与成功/失败提示（零依赖，仅 vue + element-plus）
 *
 * 用法：
 *   const { loading, run } = useRequest({ successMessage: '保存成功' });
 *   const result = await run(() => saveConfig(payload));   // 失败返回 undefined，不抛出
 *   await run(() => removeItem(id), { silent: true });      // 跳过所有提示
 */
import { ref, type Ref } from 'vue';
import { ElMessage } from 'element-plus';

interface RequestOptions {
  successMessage?: string | false;
  errorMessage?: string | false;
  defaultLoading?: boolean;
}

interface RunOptions {
  successMessage?: string | false;
  silent?: boolean;
}

export function useRequest(options?: RequestOptions): {
  loading: Ref<boolean>;
  run: <T>(fn: () => Promise<T>, opts?: RunOptions) => Promise<T | undefined>;
} {
  // defaultLoading 作为 loading 的初始值（如页面挂载即加载的场景）
  const loading = ref(options?.defaultLoading ?? false);

  const run = async <T>(fn: () => Promise<T>, opts?: RunOptions): Promise<T | undefined> => {
    const silent = opts?.silent === true;
    loading.value = true;
    try {
      const result = await fn();
      if (!silent) {
        const msg = opts?.successMessage !== undefined ? opts.successMessage : options?.successMessage;
        if (msg !== false) ElMessage.success(typeof msg === 'string' ? msg : '操作成功');
      }
      return result;
    } catch (err: any) {
      if (!silent) {
        const msg = options?.errorMessage;
        if (msg !== false) {
          ElMessage.error(
            typeof msg === 'string'
              ? msg
              : err?.response?.data?.message || err?.message || '操作失败'
          );
        }
      }
      return undefined;
    } finally {
      loading.value = false;
    }
  };

  return { loading, run };
}
