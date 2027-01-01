/** 放行后到账被撤销确认（T-1429）：只提醒财务和负责人，单子不动、不拦发货 */
import { 查一条通知 } from "@/lib/pack-write/notice";
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 项目列 } from "@/packs/finance/lib/board/shipment-write";
import { 收件, 给负责人 } from "@/packs/finance/lib/board/shipment-notify";

const prisma = 包库("财务");

/** 事务外调：撤销已经成了，这里出错只记日志 */
export async function 提醒撤了到账(操作人: string, projectId: string, paymentId: string, 原确认: Date) {
  if (!财务板块开着()) return;
  try {
    // 货还没发的单里：放行在这笔确认之后的；或这次放行之后为这笔到账提醒过的（撤了再确认、再撤）。放行后才头一回确认的不发
    const 没发的 = await 看全部(() => prisma.entShipment.findMany({ where: { projectId, status: { in: ["已放行", "已安排"] }, verdictAt: { not: null } }, select: { id: true, verdictAt: true } }));
    const 单们: typeof 没发的 = [];
    for (const 单 of 没发的) {
      if (单.verdictAt! >= 原确认 || (await 查一条通知("财务", prisma, { where: { dedupeKey: { startsWith: `ship-unpaid:${单.id}:${paymentId}:` }, createdAt: { gte: 单.verdictAt! } }, select: { id: true } }))) 单们.push(单);
    }
    if (!单们.length) return;
    const p = await 看全部(() => 读项目("财务").project.findFirst({ where: { id: projectId, deletedAt: null }, select: 项目列 }));
    if (!p) return;
    const 收 = (await 收件(["财务", "负责人"], await 读组织(), p)).filter((id) => id !== 操作人);
    for (const 单 of 单们) await 给负责人(收, p, "放行后有一笔到账撤销了确认，货还没发，请核对", `ship-unpaid:${单.id}:${paymentId}:${原确认.getTime()}`);
  } catch (e) {
    console.warn("[发货] 撤销到账的提醒没发出：", e);
  }
}
