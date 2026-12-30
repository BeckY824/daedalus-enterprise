import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { 千分 } from "@/packs/board/ui/overview/data-fmt";

/**
 * 数据页签「按负责人」表的「逾期任务 / 超时未跟」两列（UI-03 2-一-3c）。
 * 数字 > 0 是链接，点进该负责人的异常清单；0 写 0（不是链接）；没开 / 没数写「—」（空值统一）
 */
export const 异常去处 = {
  /** 任务页签「逾期」卡，看这一个人的（范围由页面 看板的人 再兜一次，圈外的 id 回落全部） */
  逾期: (id: string) => `/overview?tab=todo&f=overdue&ownerId=${encodeURIComponent(id)}`,
  /** 任务页签「超时未跟进」清单，按这个负责人（范围由页面 看板的人 兜，圈外的 id 回落全部） */
  超时未跟: (id: string) => `/overview?tab=todo&f=overdue-follow&ownerId=${encodeURIComponent(id)}`,
};

export function 异常数格({ 数, 去 }: { 数: number | null | undefined; 去: string }) {
  if (数 === null || 数 === undefined) return <span className="muted">—</span>;
  if (!数) return <span>0</span>;
  return <Link href={去} className="link-strong">{千分(数)}<LinkPending /></Link>;
}
