"use server";

import { requireUser } from "@/lib/auth";
import { 取首页提醒项, 数本人到期, 数本人没做完, 数提醒 } from "@/lib/enterprise/reminders-db";
import { 项目字们 } from "@/lib/enterprise/todo-project";
import { 算提醒 } from "@/lib/reminders";
import { 名字打过码 } from "@/lib/enterprise/name-mask";
import { 本人能勾的客户 } from "@/lib/enterprise/follow-perm";

export type 首页待办项 = { id: string; kind: "plan" | "task"; 标题: string; 时间: Date | null; 明确钟点: boolean | null; 状态: "逾期" | "今天" | ""; customerId: string; 客户: string; 能勾: boolean; 项目?: string };

/** 抽屉里最多列这么多条（最早到期的在前）；名下更多的给总数和去处 */
const 列几条 = 50;

/**
 * 首页「待办 N」抽屉（T-1092）：本人没做完的计划和待办，点开才取。能不能勾和 toggleTask / completePlan 同一道判断，服务端那两个照旧拦。
 * 相关客户 = 本次对话提到的客户（只用来多带回本人在他们名下的条目）。项目 = 今天到期或逾期的项目下一步个数（角标里算了它，抽屉里得说得清）
 */
export async function 取首页待办(相关客户?: string[]): Promise<{ 项: 首页待办项[]; 项目: number; 总数: number; 到期: { 逾期: number; 今天: number } }> {
  const user = await requireUser();
  const 相关 = Array.isArray(相关客户) ? 相关客户.filter((x) => typeof x === "string" && x).slice(0, 20) : [];
  const [原, 总数, 数, 到期] = await Promise.all([取首页提醒项(user.id, 列几条, 相关), 数本人没做完(user.id), 数提醒(user.id), 数本人到期(user.id)]);
  const 能 = await 本人能勾的客户(user, 原);
  const 序 = { 逾期: 0, 今天: 1, "": 2 } as const;
  const 项目话 = await 项目字们(user, 原);
  const 项 = 原.map((x): 首页待办项 => {
    const s = 算提醒([x]);
    return { id: x.id, kind: x.kind, 标题: x.标题, 时间: x.时间, 明确钟点: x.明确钟点 ?? null, 状态: s.逾期 ? "逾期" : s.今天 ? "今天" : "", customerId: x.customerId, 客户: x.客户, 能勾: 能.has(x.customerId), ...(项目话.has(x.id) ? { 项目: 项目话.get(x.id) } : {}) };
  });
  项.sort((a, b) => 序[a.状态] - 序[b.状态] || (a.时间?.getTime() ?? Infinity) - (b.时间?.getTime() ?? Infinity));
  // 分段和标题上的数在库里数（和首页同一个 数本人到期），不拿取回来的这几十条当总数
  return { 项: await 名字打过码(项), 项目: 数.项目, 总数, 到期 };
}
