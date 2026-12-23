import { ref, computed } from 'vue';
import { opsApi } from '../services/api';

/**
 * 底座能力开关状态（单例）。侧栏显隐、路由守卫、设置抽屉共用。
 * 设计原则：fail-open —— 拉取失败/未登记的能力一律视为启用，绝不因开关接口异常把用户锁在门外。
 */
export interface Capability {
  id: string;
  name: string;
  category: string;
  menuPath: string;
  routeName: string;
  core: boolean;
  optional: boolean;
  defaultOn: boolean;
  enabled: boolean;
  apiPrefixes: string[];
  packages: string[];
  flagKey: string;
}

const capabilities = ref<Capability[]>([]);
const loaded = ref(false);
let pending: Promise<void> | null = null;

export function useCapabilities() {
  async function load(force = false): Promise<void> {
    if (loaded.value && !force) return;
    if (pending) return pending;
    pending = (async () => {
      try {
        const res: any = await opsApi.capabilities();
        const list = res?.data?.capabilities || res?.capabilities || [];
        capabilities.value = Array.isArray(list) ? list : [];
      } catch {
        capabilities.value = []; // fail-open
      } finally {
        loaded.value = true;
        pending = null;
      }
    })();
    return pending;
  }

  const disabledIds = computed(() => capabilities.value.filter((c) => !c.enabled).map((c) => c.id));

  /** 菜单路径是否启用：未登记/未加载 → 放行；命中已关闭能力 → 拦截 */
  const isPathEnabled = (path: string): boolean => {
    if (!loaded.value || !capabilities.value.length) return true;
    const hit = capabilities.value.find((c) => c.menuPath && (path === c.menuPath || (c.menuPath !== '/' && path.startsWith(c.menuPath + '/'))));
    return hit ? hit.enabled : true;
  };

  async function toggle(id: string, enabled: boolean): Promise<{ ok: boolean; message?: string }> {
    try {
      await opsApi.toggleCapability(id, enabled);
      const c = capabilities.value.find((x) => x.id === id);
      if (c) c.enabled = enabled;
      return { ok: true };
    } catch (e: any) {
      return { ok: false, message: e?.response?.data?.message || e?.message || '切换失败' };
    }
  }

  return { capabilities, loaded, disabledIds, load, isPathEnabled, toggle };
}
