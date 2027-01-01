/** 确认交接那一刻的跨线两道（旧单确认线、1212A-70）：判到了通知发起人，回给接手人的拒话；null = 放行。只给企业版用 */
import { prisma } from "@/lib/prisma";
import { 旧单跨线, 旧单要确认话, 线变过话 } from "./cross-line-transfer";
import { 交接跨线挡 } from "./handover-line-confirm";
import { 换成本人话 } from "@/lib/biz-core/owner-same-line-core";
import { 读ids, 是分线行 } from "@/lib/biz-core/handover-db";
import { 发起人怎么办, 移交落点 } from "@/lib/biz-core/handover-object";
import { 点名打过码 } from "@/lib/biz-core/name-mask";
import { 权限组织 } from "@/lib/biz-core/org";
import { notify } from "./notify";

export async function 确认时跨线拒(
  me: { id: string; name: string },
  h: { id: string; kind: string; way: string | null; byUserId: string; fromUserId: string; customerIds: string; projectIds: string },
  单: Parameters<typeof 旧单跨线>[3],
): Promise<string | null> {
  if (h.kind === "离职" && 单.lineConfirm) return null; // T-1752：带确认的单在确认事务里重算（确认离职交接）
  // T-1752：旧转让单按现在的线重算，需确认而单上没对上的拒；对上了的不再走下面的旧守卫（确认的线可以和接手人的不一样）
  const 要核 = h.kind === "转让" ? await 权限组织() : null;
  const 已确认线 = 要核 ? await 旧单跨线(prisma, 要核, me.id, 单) : [];
  if (已确认线 === null) {
    await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的移交：${单.lineConfirm ? 线变过话 : `${旧单要确认话}，请撤回后重新发起`}`, link: 移交落点(h, h.fromUserId, true), key: `handover:${h.id}:跨线:${me.id}` }).catch((e) => console.warn("[通知] 跨线拒收没发出：", e));
    return `你现在接不了这笔交接（${单.lineConfirm ? "客户的业务线变过了" : 旧单要确认话}）；交接还在等确认，已通知发起人撤回后重新发起`;
  }
  // 1212A-70：不跨业务线当负责人——发起后客户 / 项目的线被改了、或接手人的线被改了，在确认这一刻再判；拒了通知发起人，交接留在待确认、线索不丢
  if (!已确认线.length) {
    // 只判此刻还归交出人的（交接期间已换人 / 进公海的照旧跳过，不拦确认，1212A-70i）；离职「全部」的项目不判，别线在推的留在原负责人名下
    const 点: { 字?: string; 编号?: string } = {};
    const 原跨线 = await 交接跨线挡(me.id, h.fromUserId, { 客户: 读ids(h.customerIds), 项目: 是分线行(h.way) ? [] : 读ids(h.projectIds), ...(h.kind === "离职" && h.way === "全部" ? { 名下客户: h.fromUserId } : {}), 还归: h.fromUserId }, undefined, undefined, 点);
    const 跨线 = 原跨线 === null ? null : 换成本人话(原跨线, true);
    if (跨线) {
      await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的${h.kind === "离职" ? "离职交接" : "移交"}（跨业务线）：${跨线}。请${发起人怎么办(h)}`, link: 移交落点(h, h.fromUserId, true), key: `handover:${h.id}:跨线:${me.id}` }).catch((e) => console.warn("[通知] 跨线拒收没发出：", e));
      return `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${await 点名打过码(跨线, 点, me.id)}）；交接还在等确认，已通知发起人${发起人怎么办(h)}`;
    }
  }
  return null;
}

export { 记确认线审计 } from "./handover-line-confirm";
