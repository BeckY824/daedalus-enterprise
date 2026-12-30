/** 装配层：项目的动作（projects/actions.ts）要财务包做的事（解耦，T-1707）。没装时办事的回「没有开通财务」，判断回能力关着的值；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 装着 } from "./installed";
import { 勾已开票 } from "@/packs/finance/lib/invoiced";
import { 填结算, 确认结算, 撤销确认结算, 改已开票金额 } from "@/packs/finance/lib/settle-write";
import { 清看到的 } from "@/packs/finance/lib/settle-view";
import { 标提成已线下结清, 判待判定提成 } from "@/packs/finance/lib/commission-offline";
import { 存项目底价 } from "@/packs/finance/ui/projects/commission-actions";
import { 删回款 } from "@/packs/finance/ui/projects/payment-actions";
import { 只提醒话 } from "@/packs/finance/lib/finance-required-db";
import { 结清会清取消金额 } from "@/packs/finance/lib/board/cancel-revert";
import type { 包名 } from "@/lib/pack-slots";

export type { 结算填入 } from "@/packs/finance/lib/settle-write";
export type { 判定选择 } from "@/packs/finance/lib/commission-offline";

export function 项目动作口of(装: (包: 包名) => boolean = 装着) {
  const 没开通 = () => ({ ok: false as const, error: "没有开通财务" });
  return {
    勾已开票: async (...参: Parameters<typeof 勾已开票>) => (装("财务") ? 勾已开票(...参) : 没开通()),
    删回款: async (...参: Parameters<typeof 删回款>) => (装("财务") ? 删回款(...参) : 没开通()),
    填结算: async (...参: Parameters<typeof 填结算>) => (装("财务") ? 填结算(...参) : 没开通()),
    确认结算: async (...参: Parameters<typeof 确认结算>) => (装("财务") ? 确认结算(...参) : 没开通()),
    撤销确认结算: async (...参: Parameters<typeof 撤销确认结算>) => (装("财务") ? 撤销确认结算(...参) : 没开通()),
    改已开票金额: async (...参: Parameters<typeof 改已开票金额>) => (装("财务") ? 改已开票金额(...参) : 没开通()),
    标提成已线下结清: async (...参: Parameters<typeof 标提成已线下结清>) => (装("财务") ? 标提成已线下结清(...参) : 没开通()),
    判待判定提成: async (...参: Parameters<typeof 判待判定提成>) => (装("财务") ? 判待判定提成(...参) : 没开通()),
    存项目底价: async (...参: Parameters<typeof 存项目底价>) => (装("财务") ? 存项目底价(...参) : 没开通()),
    清看到的: (...参: Parameters<typeof 清看到的>) => (装("财务") ? 清看到的(...参) : null),
    结清会清取消金额: async (...参: Parameters<typeof 结清会清取消金额>) => (装("财务") ? 结清会清取消金额(...参) : false),
    只提醒话: async (...参: Parameters<typeof 只提醒话>) => (装("财务") ? 只提醒话(...参) : ""),
  };
}
export const 项目动作口 = 项目动作口of();
