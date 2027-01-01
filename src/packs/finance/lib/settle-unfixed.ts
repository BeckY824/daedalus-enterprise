/**
 * 确认结算后提成为什么没固定（从 settle-write.ts 挪出来的，T-0882）：确认结算、确认前的预告（settle-confirm-preview.ts）、首页 AI 查提成共用。
 * 单独一个文件：settle-write 要用预告核对「页面看到的还是不是现在这样」，预告又要用这个，放一起会循环引用。服务端专用，只读。
 */
import type { Project } from "@/generated/prisma";
import { 分档卡在哪, 事务里负责人的口径 } from "@/packs/finance/lib/commission-db";
import { 公式卡在哪 } from "@/packs/finance/lib/commission-formula-calc";
import { 有效底价 } from "@/packs/finance/lib/commission";
import { 是导入单不计 } from "@/packs/finance/lib/commission-import-skip";
import { 公式补齐了话, 没固定原因 } from "@/lib/project-core/settle-words";
import type { 包库型 } from "@/lib/pack-db";

const 异常结局 = "异常状态";

/** 确认没固定时给界面说的原因（按项目现状推断，只用来说话，不影响库）；首页 AI 查提成也用它（agent/commission-unfixed.ts）。藏底价 = 底价对看的人隐藏：卡在溢价分档上的只说「说不准」（缺汇率、分档坏都等于说出成交高于底价或分了档）。藏公式 = 看的人不能看公式用了什么：卡在哪一项也只说「说不准」。只看得到 = 看的人看不到全部费用时传他看得到的，不点别的（T-0836） */
export async function 没固定的原因(tx: 包库型<"财务">, p: Pick<Project, "id" | "result" | "ownerId" | "currency" | "settleCurrency" | "commissionOfflineSettledAt" | "commissionOfflinePendingAt">, 藏底价 = false, 藏公式 = 藏底价, 只看得到?: ReadonlySet<string>, /** 确认之前预告用（T-0882）：当成结算已确认来算 */ 当已确认 = false): Promise<string | undefined> {
  const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { basePrice: true, basePriceCurrency: true, fixedAt: true } });
  if (c?.fixedAt) return 没固定原因.已固定;
  if (p.result === 异常结局) return 没固定原因.异常;
  if (p.commissionOfflineSettledAt) return 没固定原因.线下结清;
  if (p.commissionOfflinePendingAt) return 没固定原因.待判定;
  if (await 是导入单不计(tx, p.id)) return 没固定原因.导入单;
  // 结算金额口径（负责人选了结算金额）不用底价：没固定只可能是比例没配，不报「没底价」
  const { 口径, 公式 = null } = await 事务里负责人的口径(tx, p.ownerId);
  if (口径 === "公式") {
    const 因 = await 公式卡在哪(tx, p.id, 公式, 只看得到, 当已确认);
    return 因 && 藏公式 && 因 !== 没固定原因.公式没算 && 因 !== 公式补齐了话 ? 没固定原因.说不准 : 因;
  }
  if (口径 === "结算金额") return 没固定原因.待配比例;
  if (!c || 有效底价(c.basePrice) == null) return 没固定原因.没底价;
  if ((c.basePriceCurrency || p.currency) !== (p.settleCurrency || p.currency)) return 没固定原因.币种对不上;
  const 卡 = await 分档卡在哪(tx, p.id, 当已确认);
  if (卡 && 藏底价) return 没固定原因.说不准;
  if (卡) return 卡.种 === "分档坏" ? 没固定原因.分档坏 : `缺 ${卡.币种} 的${没固定原因.缺赢单汇率.slice(1)}`;
  return undefined;
}
