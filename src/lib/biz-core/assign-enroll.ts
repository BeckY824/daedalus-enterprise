/**
 * 系统分配动作的开机登记口（T-1798）：原函数留在 leads/assign-actions、customers/pool-actions，页面动作文件加载即登记。
 * 这些都要写库，没登记时直接抛错，不能当成功。
 */
import type { SessionUser } from "@/lib/auth";

type 失败 = { ok: false; error: string };
type 转出结果 = { ok: true; 接手人Id: string; 接手人: string; 留下?: { customerId: string; 原: string } };
export type 分配动作 = {
  超时转出: (令牌: unknown, 谁: SessionUser, projectId: string, 原: string, 排除: readonly string[], 附: string, 现在?: Date, 计回收?: boolean, 延后记?: (记: () => Promise<void>) => void) => Promise<转出结果 | (失败 & { 挑不到?: true })>;
  定时分出去: (令牌: unknown, 谁: SessionUser, projectId: string, 接手人: string | null, 附: string, 分错线改派?: true) => Promise<{ ok: true; 接手人: string } | 失败>;
  重复咨询转出: (令牌: unknown, 谁: SessionUser, projectId: string, 原: string, 附: string, 另排除?: readonly string[]) => Promise<转出结果 | (失败 & { 挑不到?: true; 已被分配?: true; 判不出线?: true })>;
  重复咨询收回后分配: (令牌: unknown, 谁: SessionUser, projectId: string, 原: string, 附: string, 算名额: boolean, 另排除?: readonly string[]) => Promise<{ ok: true; 接手人Id: string; 接手人: string } | (失败 & { 挑不到?: true; 判不出线?: true })>;
  重复咨询收回公海: (令牌: unknown, customerId: string, 原因: string) => Promise<{ ok: true; 项目: string[]; 原负责人: string } | (失败 & { 拦?: true })>;
};

/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __assignActions?: Partial<分配动作>; __assignActionsPinned?: boolean };

/** 仅两个页面动作文件调 */
export function 登记分配动作(f: Partial<分配动作>): void {
  if (!g.__assignActionsPinned) g.__assignActions = { ...g.__assignActions, ...f };
}

/** 仅测试用：换成给定的一份，之后页面动作文件加载不再覆盖（按模块路径打的桩才不会被原函数顶掉）；传 null = 全摘掉 */
export function 固定分配动作(f: 分配动作 | null): void {
  g.__assignActions = f ?? undefined;
  g.__assignActionsPinned = f !== null;
}

function 取<K extends keyof 分配动作>(名: K): 分配动作[K] {
  const f = g.__assignActions?.[名];
  if (!f) throw new Error(`[分配动作] 「${名}」没接上：页面动作文件还没加载，这次没有写库`);
  return f;
}

export const 超时转出: 分配动作["超时转出"] = async (...a) => 取("超时转出")(...a);
export const 定时分出去: 分配动作["定时分出去"] = async (...a) => 取("定时分出去")(...a);
export const 重复咨询转出: 分配动作["重复咨询转出"] = async (...a) => 取("重复咨询转出")(...a);
export const 重复咨询收回后分配: 分配动作["重复咨询收回后分配"] = async (...a) => 取("重复咨询收回后分配")(...a);
export const 重复咨询收回公海: 分配动作["重复咨询收回公海"] = async (...a) => 取("重复咨询收回公海")(...a);
