/**
 * 确认与反馈组件（后果框、就地确认、长按确认、撤销条、保存按钮）共用的「做完了没有」。
 *
 * 各处的 server action 回的是 `{ ok: true } | { ok: false, error }`，也有直接 throw 的、什么都不回的。
 * 组件只关心一件事：成了，还是没成、为什么没成。这里把三种写法收成一个判断。
 */
import { 给人看的错 } from "@/lib/action-error";
import { 登录失效话 } from "@/lib/login-expired";

/** 提示：成了但有一句要说的；有没撤成：撤销成了一部分、有没撤成的（撤销条按出错样式留久一点、悬停停表，UndoBar） */
export type 做的结果 = void | undefined | { ok: boolean; error?: string | null; 提示?: string | null; 有没撤成?: boolean | null; /** 批量被整批拦下的那几条（T-1217，转让框给「去掉这几位」） */ 挡住?: string[] | null; /** 撤销中途出错、还有能再撤的：撤销条留着「撤销」键，再点跑这个（T-0993） */ 再撤?: (() => 做的结果 | Promise<做的结果>) | null };

/** 没成的话，给人看的那句原因 */
export const 没说原因 = "没做成，请稍后再试";

/** 跑一下 fn：成了回 null，没成回原因（回了 ok:false 或者抛错都算没成） */
export async function 跑出原因(fn: () => 做的结果 | Promise<做的结果>): Promise<string | null> {
  try {
    const r = await fn();
    if (r && typeof r === "object" && "ok" in r && !r.ok) return r.error?.trim() || 没说原因;
    return null;
  } catch (e) {
    // 发版后老页面交的动作（lib/stale-deploy.ts）：Next 抛的是英文，换成「页面已更新，请点「刷新」」；
    // 别的英文原文（生产构建里服务端出错那句、断网）也不给人看，换成中文、原文进日志（lib/action-error.ts，25C）
    return (await 登录失效话()) ?? 给人看的错(e, 没说原因, "保存");
  }
}

/** 批量撤销中途出错的（服务端回 没撤完，T-0993）：再点一次只交剩下的那几条 */
export function 能再撤<T extends { id: string }>(原: T[], 跑: (这些: T[]) => Promise<{ ok: boolean; error?: string; 提示?: string; 有没撤成?: boolean; 没撤完?: string[] }>): () => Promise<做的结果> {
  return async () => {
    const r = await 跑(原);
    const 剩 = new Set(r.没撤完);
    return 剩.size ? { ...r, 再撤: 能再撤(原.filter((x) => 剩.has(x.id)), 跑) } : r;
  };
}
