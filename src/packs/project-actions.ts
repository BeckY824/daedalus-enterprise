/** 装配层：项目的动作（projects/actions.ts）要财务包做的事（解耦，T-1707）。没装时办事的回「没有开通财务」，判断回能力关着的值；顶层不许调用口；停付费时写的回停用话（项目表不算财务自己的表，底层不拦），读的照旧；出错照原样往外抛，不许 catch */
import { 装着 } from "./installed";
import { 包停了, 停用话 } from "@/lib/packs-off";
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
  /** 写动作开头问它：没装、停付费回一句话，照常用回 null */
  const 不让写 = () => (!装("财务") ? { ok: false as const, error: "没有开通财务" } : 包停了("财务") ? { ok: false as const, error: 停用话("财务") } : null);
  return {
    勾已开票: async (...参: Parameters<typeof 勾已开票>) => 不让写() ?? 勾已开票(...参),
    删回款: async (...参: Parameters<typeof 删回款>) => 不让写() ?? 删回款(...参),
    填结算: async (...参: Parameters<typeof 填结算>) => 不让写() ?? 填结算(...参),
    确认结算: async (...参: Parameters<typeof 确认结算>) => 不让写() ?? 确认结算(...参),
    撤销确认结算: async (...参: Parameters<typeof 撤销确认结算>) => 不让写() ?? 撤销确认结算(...参),
    改已开票金额: async (...参: Parameters<typeof 改已开票金额>) => 不让写() ?? 改已开票金额(...参),
    标提成已线下结清: async (...参: Parameters<typeof 标提成已线下结清>) => 不让写() ?? 标提成已线下结清(...参),
    判待判定提成: async (...参: Parameters<typeof 判待判定提成>) => 不让写() ?? 判待判定提成(...参),
    存项目底价: async (...参: Parameters<typeof 存项目底价>) => 不让写() ?? 存项目底价(...参),
    清看到的: (...参: Parameters<typeof 清看到的>) => (装("财务") ? 清看到的(...参) : null),
    结清会清取消金额: async (...参: Parameters<typeof 结清会清取消金额>) => (装("财务") ? 结清会清取消金额(...参) : false),
    只提醒话: async (...参: Parameters<typeof 只提醒话>) => (装("财务") ? 只提醒话(...参) : ""),
  };
}
export const 项目动作口 = 项目动作口of();
