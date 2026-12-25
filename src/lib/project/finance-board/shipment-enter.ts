/**
 * 节点走进订单「生产备货」这一刻建一张待备货的发货单并请生产备货（T-1056，定稿二-9 第 1 步：不等负责人先提）。
 * 只管「走进来」：启用前就停在这里的老单没有这一刻，不进任何人的待办；退回来的也不算。总开关关着一次不查不写
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 读组织于 } from "@/lib/enterprise/org";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 指定人们 } from "@/lib/enterprise/finance-people";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 节点序号 } from "../nodes";
import { 企业版字典 } from "../stage-dict";
import { 已备货的备货状态 } from "../proj-fields";
import { 财务板块开着 } from "./switch";
import { 备货位, 还要备货 } from "./shipment-gate";
import { 有财务记录的自动建单人 as 自动建单人 } from "./has-records";

export async function 进生产备货建发货单(tx: Prisma.TransactionClient, projectId: string, 从: { phase: string; node: string }, 到: { phase: string; node: string; result: string | null }): Promise<void> {
  if (!财务板块开着() || 到.result || 到.phase !== 备货位.phase || 到.node !== 备货位.node || 节点序号(从, 企业版字典) >= 节点序号(备货位, 企业版字典) || (await 视图中跳过())) return;
  await 系统写(() => 看全部(async () => {
    // 有在走的、或已经发过签收过的（退回来重走不再建空单，真要再发由负责人点「需要发货」）
    if (await tx.entShipment.count({ where: { projectId, status: { not: "已取消" } } })) return;
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { stockStatus: true, customer: { select: { name: true } } } });
    if (!p) return;
    const 末 = await tx.entShipment.findFirst({ where: { projectId }, orderBy: { seq: "desc" }, select: { seq: true } });
    const 备了 = !(await 还要备货(tx, projectId, null));
    if (!备了 && p.stockStatus === 已备货的备货状态) await tx.project.update({ where: { id: projectId }, data: { stockStatus: null } });
    const 单 = await tx.entShipment.create({ data: { projectId, seq: (末?.seq ?? 0) + 1, status: 备了 ? "已备好" : "待备货", createdById: 自动建单人 } });
    if (备了) return;
    const org = await 读组织于(tx);
    const 名单 = 指定人们("生产", org);
    const 收 = 名单.length ? 名单 : [...(org?.成员.keys() ?? [])].filter((id) => 是系统管理员({ id, role: "" }, org!));
    // 事务里不能走 notify()（它用全局库连接，会和本事务抢写锁），直接用 tx 写同一张表、同一个唯一键；不推飞书
    for (const userId of 收) {
      const dedupeKey = `ship-ready-ask:${单.id}`;
      await tx.entNotice.upsert({
        where: { userId_dedupeKey: { userId, dedupeKey } }, update: {},
        create: { userId, dedupeKey, kind: "财务待办", title: 通知文字打码(`客户「${p.customer?.name ?? ""}」有一单进了生产备货，请备货`), body: "请到「发货待办」处理。", link: "/shipping" },
      });
    }
  }));
}
