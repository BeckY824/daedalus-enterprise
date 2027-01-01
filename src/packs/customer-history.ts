/** 装配层：客户页历史和离职交接要财务包给的东西（解耦，T-1707）。没装时动作、字段都是空的，底价按藏着；顶层不许调用口；出错照原样往外抛 */
import { 在用, 装着 } from "./installed";
import { 开票和结算动作们, 已开票历史文, 已开票明细人 } from "@/packs/finance/lib/invoiced";
import { 提成负责人 } from "@/packs/finance/lib/commission";
import { 能看提成, 底价对我隐藏 } from "@/packs/finance/lib/commission-db";
import { 费用值动作, 我看得到的费用字段ids, 我看得到的费用字段集 } from "@/packs/finance/lib/fee-values";
import { 告诉接手人退回的开票 } from "@/packs/finance/lib/board/invoice-ask-taken";
import type { 包名 } from "@/lib/pack-slots";

export function 客户历史口of(装: (包: 包名) => boolean = 装着, 用: (包: 包名) => boolean = 装 === 装着 ? 在用 : 装) {
  return {
    开票和结算动作们: (): readonly string[] => (装("财务") ? 开票和结算动作们 : []),
    费用值动作: (): string => (装("财务") ? 费用值动作 : ""),
    已开票历史文: (...参: Parameters<typeof 已开票历史文>) => (装("财务") ? 已开票历史文(...参) : { 文: "", 因: [] as string[] }),
    已开票明细人: (...参: Parameters<typeof 已开票明细人>) => (装("财务") ? 已开票明细人(...参) : []),
    提成负责人: (...参: Parameters<typeof 提成负责人>) => (装("财务") ? 提成负责人(...参) : 参[0]),
    能看提成: (...参: Parameters<typeof 能看提成>) => (装("财务") ? 能看提成(...参) : false),
    底价对我隐藏: async (...参: Parameters<typeof 底价对我隐藏>) => (装("财务") ? 底价对我隐藏(...参) : true),
    我看得到的费用字段ids: async (...参: Parameters<typeof 我看得到的费用字段ids>) => (装("财务") ? 我看得到的费用字段ids(...参) : []),
    我看得到的费用字段集: async (...参: Parameters<typeof 我看得到的费用字段集>): Promise<ReadonlySet<string>> => (装("财务") ? 我看得到的费用字段集(...参) : new Set<string>()),
    告诉接手人退回的开票: async (...参: Parameters<typeof 告诉接手人退回的开票>) => (用("财务") ? 告诉接手人退回的开票(...参) : undefined),
  };
}
export const 客户历史口 = 客户历史口of();
