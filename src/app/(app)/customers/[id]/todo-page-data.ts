/** 客户页待办、计划这一块给页面的数据（从 page.tsx 挪出来） */
import { 联系人负责人 } from "@/lib/enterprise/contact-holder";
import { 项目字们 } from "@/lib/enterprise/todo-project";
import { 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 别线内容不显示 } from "@/lib/enterprise/pool-line-view";
import { scheduleValue } from "@/lib/schedule-date";

/** T-1360 各条待办 / 计划上的项目字；T-1359 联系人负责人 */
export async function 读项目话和联系人负责人(me: { id: string; role?: string }, 客户: { id: string } & NonNullable<Parameters<typeof 联系人负责人>[1]>, 企: boolean, 条们: readonly { id: string; tagProjectId: string | null }[]) {
  const [项目话, 负责人] = await Promise.all([
    项目字们(me, 条们.map((x) => ({ id: x.id, customerId: 客户.id, tagProjectId: x.tagProjectId }))),
    企 ? 联系人负责人(客户.id, 客户) : null,
  ]);
  return { 项目话, 负责人 };
}

type 计划行 = {
  id: string; subject: string; plannedAt: Date | null; plannedOn: string | null; plannedHasTime: boolean | null;
  carriedFrom?: string | null; 他人: boolean; 可操作: boolean; 标签?: string | null;
};

export function 页面待办计划<T extends 计划行>(行们: readonly T[] | undefined, 项目话: ReadonlyMap<string, string>, 遮主题: { has(id: string): boolean }, 在公海: boolean) {
  return 行们
    ?.map((p) => ({ id: p.id, 项目: 项目话.get(p.id), subject: 遮主题.has(p.id) ? 别线内容不显示 : 公海文字打码(p.subject, 在公海), plannedAt: scheduleValue(p.plannedAt, p.plannedOn), plannedHasTime: p.plannedHasTime, ...(p.carriedFrom ? { 接手自: p.carriedFrom } : {}), 他人: p.他人, 可操作: p.可操作, 标签: p.标签 }))
    .sort((a, b) => (a.plannedAt ?? "").localeCompare(b.plannedAt ?? ""));
}
