/** 装配层：项目详情页读数（projects/[id]/load.ts）要财务、教练两个包给的东西（解耦，T-1707）。没装时回「能力关着」的值；顶层不许调用口；出错照原样往外抛，不许 catch */
import { 装着 } from "./installed";
import { 读财务挂载 } from "@/packs/finance/ui/projects/id/finance/load";
import { 读未到账 } from "@/packs/finance/lib/board/commission-unpaid";
import { 读验收日格 } from "@/packs/finance/lib/board/accept-day";
import { 挂备货灰项 } from "@/packs/finance/lib/board/stock-pick";
import { 事务里负责人的口径, 读底价提示, 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 底价谁填, 商机漏底价 } from "@/packs/finance/lib/base-price-required";
import { 结算格of, 费用卡取, 确认后提成取 } from "@/packs/finance/lib/settle-card";
import { 读算法包, 其他费用已迁出 } from "@/packs/finance/lib/fee-algo";
import { 关着可开票格of } from "@/packs/finance/lib/invoice-closed";
import { 读项目主题 } from "@/packs/coach/lib/coach-topic-db";
import { 列回款, 列已退 } from "@/packs/finance/lib/payment-db";
import { 已开票格of, 已开票了, 开票按金额开着, 费用口径of } from "@/packs/finance/lib/invoiced";
import { 改写已开票列 } from "@/packs/finance/lib/proof-db";
import { 凭证卡数据of, 撤销确认入口of } from "@/packs/finance/lib/proof-card-db";
import { 待判定改由谁办 } from "@/packs/finance/lib/commission-offline";
import type { 包名 } from "@/lib/pack-slots";

export function 项目页口of(装: (包: 包名) => boolean = 装着) {
  return {
    读财务挂载: async (...参: Parameters<typeof 读财务挂载>) => (装("财务") ? 读财务挂载(...参) : {}),
    读未到账: async (...参: Parameters<typeof 读未到账>) => (装("财务") ? 读未到账(...参) : null),
    读验收日格: async (...参: Parameters<typeof 读验收日格>) => (装("财务") ? 读验收日格(...参) : {}),
    挂备货灰项: async <T extends Parameters<typeof 挂备货灰项>[0]>(格: T, p: Parameters<typeof 挂备货灰项>[1], 人: Parameters<typeof 挂备货灰项>[2]) => (装("财务") ? 挂备货灰项(格, p, 人) : 格),
    事务里负责人的口径: async (...参: Parameters<typeof 事务里负责人的口径>) => (装("财务") ? 事务里负责人的口径(...参) : { 口径: "底价" as const, 结算金额比例: null, 底价视同: "底价" as const }),
    读底价提示: async (...参: Parameters<typeof 读底价提示>) => (装("财务") ? 读底价提示(...参) : null),
    读项目提成: async (...参: Parameters<typeof 读项目提成>) => (装("财务") ? 读项目提成(...参) : null),
    底价谁填: (...参: Parameters<typeof 底价谁填>) => (装("财务") ? 底价谁填(...参) : { 能填: false, 话: "" }),
    商机漏底价: async (...参: Parameters<typeof 商机漏底价>) => (装("财务") ? 商机漏底价(...参) : null),
    结算格of: async (...参: Parameters<typeof 结算格of>) => (装("财务") ? 结算格of(...参) : undefined),
    费用卡取: (...参: Parameters<typeof 费用卡取>) => (装("财务") ? 费用卡取(...参) : undefined),
    确认后提成取: (...参: Parameters<typeof 确认后提成取>) => (装("财务") ? 确认后提成取(...参) : undefined),
    读算法包: async (...参: Parameters<typeof 读算法包>) => (装("财务") ? 读算法包(...参) : undefined),
    其他费用已迁出: async (...参: Parameters<typeof 其他费用已迁出>) => (装("财务") ? 其他费用已迁出(...参) : false),
    关着可开票格of: (...参: Parameters<typeof 关着可开票格of>) => (装("财务") ? 关着可开票格of(...参) : null),
    读项目主题: async (...参: Parameters<typeof 读项目主题>) => (装("教练") ? 读项目主题(...参) : null),
    列回款: async (...参: Parameters<typeof 列回款>) => (装("财务") ? 列回款(...参) : []),
    列已退: async (...参: Parameters<typeof 列已退>) => (装("财务") ? 列已退(...参) : []),
    已开票格of: async (...参: Parameters<typeof 已开票格of>) => (装("财务") ? 已开票格of(...参) : undefined),
    已开票了: (...参: Parameters<typeof 已开票了>) => (装("财务") ? 已开票了(...参) : false),
    开票按金额开着: (...参: Parameters<typeof 开票按金额开着>) => (装("财务") ? 开票按金额开着(...参) : false),
    费用口径of: (...参: Parameters<typeof 费用口径of>) => (装("财务") ? 费用口径of(...参) : { 居间费: true, 其他费用: true }),
    改写已开票列: <T extends Parameters<typeof 改写已开票列>[0][number]>(行们: T[]) => (装("财务") ? 改写已开票列(行们) : Promise.resolve<(T & { 已开币种?: string | null })[]>(行们)),
    凭证卡数据of: async (...参: Parameters<typeof 凭证卡数据of>) => (装("财务") ? 凭证卡数据of(...参) : null),
    待判定改由谁办: async (...参: Parameters<typeof 待判定改由谁办>) => (装("财务") ? 待判定改由谁办(...参) : null),
    撤销确认入口of: async (...参: Parameters<typeof 撤销确认入口of>) => (装("财务") ? 撤销确认入口of(...参) : null),
  };
}
export const 项目页口 = 项目页口of();
