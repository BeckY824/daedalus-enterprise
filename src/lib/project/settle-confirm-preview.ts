/**
 * 确认结算之前，弹框里说这一确认提成会怎样（T-0882）。只读、服务端专用。
 * 会不会固定：和真正固定同一个 算固定；为什么不固定：和确认之后那句提示同一个 没固定的原因（都当成结算已确认来算），不另写一份判断。
 * 只给能确认的人（财务名单、系统管理员）；不带任何提成金额、比例；他看不到的费用项不点名，也不提还有别的项。
 */
import { prisma } from "@/lib/prisma";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 算固定 } from "./commission-db";
import { 全部费用看得到, 我看得到的费用字段集 } from "./fee-values";
import { 确认汇率门 } from "./order-fx-db";
import { 没固定的原因 } from "./settle-write";
import { 每人选口径开着 } from "./settle-pick-switch";
import { 确认会固定话, 确认不固定话 } from "./settle-words";

export type 确认后提成 = { 会固定: boolean; 话: string };

/** 交给 结算格of 的取法（同 费用卡取）：只有摆「确认」按钮时才调 */
export const 确认后提成取 = (me: 谁) => async (projectId: string): Promise<确认后提成 | undefined> => {
  const 只看得到 = 每人选口径开着() && !(await 全部费用看得到(me)) ? await 我看得到的费用字段集(me) : undefined;
  return 看全部(async () => {
    const p = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, result: true, ownerId: true, currency: true, settleAmount: true, settleCurrency: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
    if (!p) return undefined;
    // 外币没有赢单日汇率：点确认会被拒，先把那句说出来
    const 汇率错 = await 确认汇率门(prisma, p.id, p.settleCurrency);
    if (汇率错) return { 会固定: false, 话: `现在还不能确认：${汇率错}` };
    const c = await prisma.entCommission.findUnique({ where: { projectId }, select: { basePrice: true, basePriceCurrency: true } });
    const r = await 算固定(prisma, p.id, undefined, { settleAmount: p.settleAmount, settleCurrency: p.settleCurrency, basePrice: c?.basePrice ?? null, basePriceCurrency: c?.basePriceCurrency ?? null }, undefined, true);
    if ("数据" in r) {
      const 空费 = (r.缺费 ?? []).filter((v) => !v.字段Id || !只看得到 || 只看得到.has(v.字段Id)).map((v) => v.名);
      return { 会固定: true, 话: 确认会固定话(r.数据.fixedMode, r.数据.fixedBase != null, 空费) };
    }
    return { 会固定: false, 话: 确认不固定话((await 没固定的原因(prisma, p, false, false, 只看得到, true)) ?? r.因) };
  });
};
