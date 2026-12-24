"use server";

import { requireUser } from "@/lib/auth";
import { 取提醒项, 数提醒 } from "@/lib/reminders-db";
import { 算提醒 } from "@/lib/reminders";
import { 本人勾完成挡 } from "@/lib/enterprise/follow-perm";

export type 首页待办项 = { id: string; kind: "plan" | "task"; 标题: string; 时间: Date | null; 明确钟点: boolean | null; 状态: "逾期" | "今天" | ""; customerId: string; 客户: string; 能勾: boolean };

/**
 * 首页「待办 N」抽屉（T-1092）：本人没做完的计划和待办，点开才取。能不能勾和 toggleTask / completePlan 同一道判断，服务端那两个照旧拦。
 * 项目 = 今天到期或逾期的项目下一步个数（角标里算了它，抽屉里得说得清）
 */
export async function 取首页待办(): Promise<{ 项: 首页待办项[]; 项目: number }> {
  const user = await requireUser();
  const [原, 数] = await Promise.all([取提醒项(user.id), 数提醒(user.id)]);
  const 能 = new Map<string, Promise<boolean>>();
  const 能勾of = (cid: string) => {
    if (!能.has(cid)) 能.set(cid, 本人勾完成挡(user, cid, user.id).then((挡) => !挡));
    return 能.get(cid)!;
  };
  const 序 = { 逾期: 0, 今天: 1, "": 2 } as const;
  const 项 = await Promise.all(原.map(async (x): Promise<首页待办项> => {
    const s = 算提醒([x]);
    return { id: x.id, kind: x.kind, 标题: x.标题, 时间: x.时间, 明确钟点: x.明确钟点 ?? null, 状态: s.逾期 ? "逾期" : s.今天 ? "今天" : "", customerId: x.customerId, 客户: x.客户, 能勾: await 能勾of(x.customerId) };
  }));
  项.sort((a, b) => 序[a.状态] - 序[b.状态] || (a.时间?.getTime() ?? Infinity) - (b.时间?.getTime() ?? Infinity));
  return { 项, 项目: 数.项目 };
}
