/** 项目列表的排序键和认法（从 list.ts 抽出） */
import type { Prisma } from "@/generated/prisma";
import { 新排序们 } from "./sort-extra";

/** 项目列表能排的列（服务端在全部筛选结果里排）：创建时间、预计成交、负责人，加进程 / 金额 / 级别（sort-extra.ts）；不给 = 列表新建的在前、看板最近改过在前，每种都带主键兜底翻页稳定 */
export const 项目排序们 = ["created-asc", "created-desc", "deal-asc", "deal-desc", "owner-asc", "owner-desc", ...新排序们] as const;
export type 项目排序 = (typeof 项目排序们)[number] | "";
export const 认项目排序 = (v: unknown): 项目排序 => ((项目排序们 as readonly unknown[]).includes(v) ? (v as 项目排序) : "");
/** 列表（/projects 列表视图、/leads）认的排序：负责人列已无箭头（无天然先后），旧链接里的 owner-* 在这一步丢掉回默认；看板「再看」（读看板一列）仍用 认项目排序 认 owner-* */
export const 认列表排序 = (v: unknown): 项目排序 => {
  const 排 = 认项目排序(v);
  return 排 === "owner-asc" || 排 === "owner-desc" ? "" : 排;
};

/** 看板列里（和负责人排序的同值）：最近改过在前 */
export const 默认序: Prisma.ProjectOrderByWithRelationInput[] = [{ updatedAt: "desc" }, { id: "desc" }];
/** 列表的默认序：新建的在前、再按编号，同客户列表（customers/query.ts）。记沟通、改下一步、改进程不挪位置 */
export const 列表默认序: Prisma.ProjectOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];

export function 排序of(排: 项目排序): Prisma.ProjectOrderByWithRelationInput[] {
  if (排 === "created-asc") return [{ createdAt: "asc" }, { id: "asc" }];
  if (排 === "created-desc") return [{ createdAt: "desc" }, { id: "desc" }];
  // 预计成交：没填的两头都在最后（同原来浏览器里的 按预计成交排）；同一天的照列表默认序
  if (排 === "deal-asc" || 排 === "deal-desc") return [{ expectedDealAt: { sort: 排 === "deal-asc" ? "asc" : "desc", nulls: "last" } }, ...列表默认序];
  return 默认序;
}
/** 列表用：没点表头 = 列表默认序（排序of 的空值留给看板列，仍是最近改过在前） */
export const 列表排序of = (排: 项目排序) => (排 ? 排序of(排) : 列表默认序);
/** 已经取到内存里的行按看板列的默认序重排（同 默认序） */
export const 按最近改过排 = <T extends { id: string; updatedAt: Date }>(行们: readonly T[]) => [...行们].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? 1 : -1));
/** 已经取到内存里的行按列表默认序重排（同 列表默认序） */
export const 按列表默认排 = <T extends { id: string; createdAt: Date }>(行们: readonly T[]) => [...行们].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
