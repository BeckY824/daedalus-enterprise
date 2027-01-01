/** 结算确认后回款确认被撤销（T-1572 乙）：只提醒财务和负责人，结算和提成不动 */
import { 读项目, 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 通知里的项目名 } from "@/lib/enterprise/notice-mask";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 到卡, 金额总览落点 } from "@/lib/project/proof-card";
import { 项目列 } from "@/packs/finance/lib/board/shipment-write";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 财务收件人们 } from "@/packs/finance/lib/board/recipients";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";

const prisma = 包库("财务");

/** 事务外调：撤销已经成了，这里出错只记日志 */
export async function 提醒结算后撤了回款(操作人: string, projectId: string, paymentId: string, 原确认: Date) {
  try {
    const p = await 看全部(() => 读项目("财务").project.findFirst({ where: { id: projectId, deletedAt: null }, select: { ...项目列, settleStatus: true } }));
    if (!p || !结算开着() || p.settleStatus !== "已确认") return; // 和撤销框同一口径：页面不显示结算的单不发
    const org = await 读组织();
    // 财务板块关着时 财务收件 不筛人，这里统一再过一遍打得开的
    const 能收 = await 财务收件(org, await 财务收件人们(包库("财务")), projectId);
    const 人们 = await 分段查(能收, (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 } }, select: { id: true, role: true } }));
    const 财 = (await 看全部(() => 打得开的(org, 人们, projectId))).map((u) => u.id);
    const 收 = [...new Set([...财, p.ownerId])].filter((id) => id !== 操作人);
    const 固定了 = (await 看全部(() => prisma.entCommission.findUnique({ where: { projectId }, select: { fixedAt: true } })))?.fixedAt;
    await 发项目通知(p, 收, {
      kind: "财务待办",
      title: `项目「${通知里的项目名(p.name, p.customer)}」撤销了一笔已确认的回款，这单结算已经确认，请核对`,
      body: 固定了 ? "提成已固定，不会自己变" : "请到项目页查看。",
      link: 到卡(projectId, 金额总览落点),
      key: `settle-unpaid:${paymentId}:${原确认.getTime()}`,
    });
  } catch (e) {
    console.warn("[结算] 撤销回款的提醒没发出：", e);
  }
}
