/** 项目列表的排序键和认法（从 list.ts 抽出） */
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
