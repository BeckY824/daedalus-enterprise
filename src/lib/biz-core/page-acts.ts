/**
 * 底层和公用动作要用到的页面动作的开机登记口（T-1798）：X³ 写库、存背调、建档后自动分配都不直接引页面的动作，由 flows-boot/agent-page-acts.ts 加载即登记。
 * 没登记就抛错：写库动作不能悄悄不写。
 */
/** 有哪些动作、各是什么类型，由登记方用 declare module 填进来（类型跟着动作本身走，这里不引页面） */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 空接口是为了让登记方用 declare module 合并类型
export interface 页面动作表 {}
/** 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份 */
const g = globalThis as unknown as { __agentPageActs?: 页面动作表 };

/** 仅 flows-boot/agent-page-acts.ts 调；传 null = 摘掉（测试用） */
export function 登记页面动作(表: 页面动作表 | null): void {
  g.__agentPageActs = 表 ?? undefined;
}

/** 取一个页面动作：调用时才查登记表 */
export function 页面动作<K extends keyof 页面动作表>(名: K): 页面动作表[K] {
  return (async (...参: unknown[]) => {
    const 动作 = g.__agentPageActs?.[名] as ((...a: unknown[]) => Promise<unknown>) | undefined;
    if (!动作) throw new Error(`页面动作「${String(名)}」没接上（启动时没登记），没有执行，请找管理员看服务启动日志`);
    return 动作(...参);
  }) as 页面动作表[K];
}
