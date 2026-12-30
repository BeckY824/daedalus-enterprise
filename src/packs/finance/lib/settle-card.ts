/**
 * 项目详情「合同与财务」订单阶段的结算卡数据（金额第一刀·界面，1212A-67D）。服务端专用。
 * 「财务管理」关着 = 返回 undefined（页面整块不摆，和现在逐字一样）；创建人只读视图（E-846）不给钱，也不给。
 * 底价照现有可见规则：看得到提成卡的人（能看提成）+ 能填结算的人（财务名单、系统管理员；T-0723 起财务也看得到提成卡，这一格仍走 读结算底价，不依赖提成卡）；别的角色底价 = null，界面不摆。
 * 提成金额一概不进这里（财务也看得到这块）。
 */
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 能填结算, 能撤销结算确认, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 隐底价开着 } from "@/lib/project/settle-pick-switch";
import { 读结算底价 } from "@/packs/finance/lib/settle-write";
import { 财务能写底价 } from "@/packs/finance/lib/commission-db";
import { 开票百分比, type 结算格 } from "@/packs/finance/lib/settle-view";
import { 预告没算出来话 } from "@/lib/project/settle-words";
import { 读赢单汇率 } from "@/packs/finance/lib/order-fx-db";
import { 开票比分母, type 可开票底子 } from "@/lib/project/invoice-amount";
import { 带自定义费用, type 算法包 } from "@/packs/finance/lib/fee-algo";
import type { 费用卡 } from "@/packs/finance/lib/fee-card";
import { 读平台单结算预填 } from "@/packs/finance/lib/board/platform-read";
export { 费用卡取 } from "@/packs/finance/lib/fee-card";
export { 确认后提成取 } from "@/packs/finance/lib/settle-confirm-preview";

export type 结算源行 = {
  id: string; phase: string; /** 不传 = 不知道负责人是谁（老用例） */ ownerId?: string; currency: string; contractCurrency: string | null;
  settleAmount: number | null; settleCurrency: string | null; settleStatus: string | null; settleConfirmedById: string | null; settleConfirmedAt: Date | null;
  invoicedAmount: number | null;
  /** 已开票金额的币种：有有效发票时是发票合计的币种（改写已开票列 带出），可能和合同币种不同（人民币合同只录了美元发票）；没有 = 取合同币种 */
  已开币种?: string | null;
  /** 结局（异常状态不计提成，也不摆填结算 / 确认）；不传按没有 */
  result?: string | null;
} & Partial<可开票底子>; // 可开票金额的底子（开票% 的分母）；老用例不传按空

const 异常结局 = "异常状态";

/**
 * 这个人看不看得到结算底价（结算卡、财务核对表导出同一处判）：能填结算的人（财务名单、系统管理员），或看得到提成卡的人。
 * 「隐藏结算底价」开着（T-0696）：只给财务、系统管理员和按底价提成的负责人本人；底价隐 = 这个人在藏的范围里（调用方按 底价对我隐藏 判好）。不传 = 不知道是不是负责人本人，按藏算
 */
export const 看得到底价 = (me: 谁, org: 组织 | null, 看得到提成卡 = false, 底价隐 = 隐底价开着() && !能填结算(me, org)): boolean => (能填结算(me, org) || 看得到提成卡) && !底价隐;

export async function 结算格of(
  me: 谁, org: 组织 | null, p: 结算源行, 叫: (id: string | null) => string | null, 看得到提成卡: boolean,
  db: Pick<Prisma.TransactionClient, "user" | "entCommission" | "entProjectFx" | "project" | "projectNodeLog" | "entProjectContract">,
  /** 可开票算法包（fee-algo.ts 读算法包；不传 = 不看算法设置，和改前一样）：调用方一批项目取一次 */
  包?: 算法包,
  /** 自定义费用卡（fee-card.ts 费用卡取(me)）：不传 = 不带；传了在这里按这一行和算法包算好挂上 */
  费用卡取?: (行: 结算源行, 包?: 算法包) => Promise<费用卡>,
  /** 隐藏结算底价开着、且这位在藏的范围里（= 提成卡 隐底价，T-0696）：底价这一格不给；不传 = 除了财务、系统管理员都藏 */
  底价隐?: boolean,
  /** 确认弹框里「提成会怎样」（settle-confirm-preview.ts 确认后提成取(me)）：不传 = 不带 */
  确认后提成取?: (projectId: string) => Promise<结算格["确认后提成"]>,
): Promise<结算格 | undefined> {
  // 结算开着() 已含企业版（新功能开着 = 企业版 + 授权 + 开关显式 true）
  if (!结算开着()) return undefined;
  const 订单 = p.phase === "订单";
  const 状态 = p.settleStatus === "已确认" ? "已确认" : p.settleStatus === "待确认" ? "待确认" : null;
  const 能填 = 能填结算(me, org);
  const 可开票币种 = p.contractCurrency || p.currency;
  const 已开票币种 = p.已开币种 || 可开票币种;
  // 读结算底价 回 { 底价, 币种, 已固定 }（C 单口径），界面格是 { 值, 币种, 已固定 }：字段名在这里换，别直接塞
  // 隐藏结算底价开着（T-0696）：只给财务、系统管理员和按底价提成的负责人本人（null = 这个人不看）
  const 读 = 订单 && 看得到底价(me, org, 看得到提成卡, 底价隐) ? await 读结算底价(db, p.id) : null;
  // 底价原币种为空 = 项目币种（老数据没记币种的按项目币种算）
  const 底价 = 读 ? { 值: 读.底价, 币种: 读.币种 ?? (读.底价 != null ? p.currency : null), 已固定: 读.已固定,
    // 财务只补空的（T-0696）：和两条写入路同一个判定，页面照它摆只读
    财务能写: (!!p.ownerId && me.id === p.ownerId) || (await 财务能写底价(db, p.ownerId ?? "", { basePrice: 读.底价, updatedById: 读.记录人 }, org)),
  } : null;
  const 异常 = p.result === 异常结局;
  const 分母 = 开票比分母(带自定义费用(p as typeof p & { id: string }, 包), 费用口径of(), 包?.算法);
  const 可填 = 订单 && 能填 && !异常;
  let 确认后提成: 结算格["确认后提成"], 确认不了: string | undefined;
  if (可填 && 状态 === "待确认") {
    // 这一句算不出来不能连累整个项目页：按没有这句显示，「确认」灰着写原因。日志只记错误的种类，原文可能带数
    try { 确认后提成 = await 确认后提成取?.(p.id); } catch (e) { console.error("[确认结算预告] 没算出来", p.id, e instanceof Error ? e.name : "未知错误"); 确认不了 = 预告没算出来话; }
  }
  const 赢单汇率 = await 读赢单汇率(db, me, org, p.id, 叫);
  // 平台单默认值（T-1162）：只给没填过、没确认、这个人能填的
  const 预填 = 订单 && 能填 && !异常 && p.settleAmount == null && 状态 !== "已确认" ? await 读平台单结算预填(p.id) : null;
  // 提成在这次确认之前就固定了（老单）：撤销框里写明提成不跟着变
  let 提成早固定 = false;
  if (状态 === "已确认" && 订单 && 能撤销结算确认(me, org)) {
    const c = await 看全部(() => db.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true } }));
    提成早固定 = !!c?.fixedAt && (!p.settleConfirmedAt || c.fixedAt.getTime() < p.settleConfirmedAt.getTime());
  }
  return {
    ...(提成早固定 ? { 提成早固定: true as const } : {}),
    订单,
    金额: p.settleAmount,
    币种: p.settleCurrency,
    状态,
    确认人: 状态 === "已确认" ? 叫(p.settleConfirmedById) : null,
    确认于: 状态 === "已确认" && p.settleConfirmedAt ? p.settleConfirmedAt.toISOString() : null,
    已开票金额: p.invoicedAmount,
    已开票币种,
    可开票金额: 分母,
    可开票币种,
    开票比: 开票百分比(p.invoicedAmount, 分母, 已开票币种, 可开票币种),
    底价,
    // 异常状态的项目不摆填结算 / 确认 / 补底价
    能填: 可填,
    // 异常状态的项目也不摆撤销确认（服务端本来就拒，不摆一个点了必失败的按钮）
    能撤销: 订单 && 能撤销结算确认(me, org) && !异常,
    ...(确认后提成 ? { 确认后提成 } : {}),
    ...(确认不了 ? { 确认不了 } : {}),
    ...(赢单汇率 ? { 赢单汇率 } : {}),
    ...(预填 ? { 预填 } : {}),
    ...(费用卡取 ? { 费用卡: await 费用卡取(p, 包) } : {}),
  };
}
