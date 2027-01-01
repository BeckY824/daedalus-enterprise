/**
 * 节点走进订单「生产备货」这一刻建一张待备货的发货单并请生产备货（T-1056，定稿二-9 第 1 步：不等负责人先提）。
 * 只管「走进来」：启用前就停在这里的老单没有这一刻，不进任何人的待办；退回来的也不算。总开关关着一次不查不写
 */
import { 改项目 } from "@/lib/pack-write/project";
import { 存通知 } from "@/lib/pack-write/notice";
import { 通知文字打码, 通知里的项目名 } from "@/lib/enterprise/notice-mask"; import { 事务里读 } from "@/lib/pack-read";
import { randomUUID } from "node:crypto";
import { 包库带原始, type 包库型 } from "@/lib/pack-db";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 读组织于 } from "@/lib/enterprise/org";
import { 发货待办通知种类 } from "@/lib/enterprise/notice-kinds";
import { 挂后台推 } from "@/lib/enterprise/notify";
import { 推送卡住分钟, 推通知们 } from "@/lib/enterprise/push-out";
import { 节点序号, 是往前推 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 已备货的备货状态 } from "@/lib/project/proj-fields";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 备货位, 还要备货 } from "@/packs/finance/lib/board/shipment-gate";
import { 发货叫客户, 发货正文, 岗位人 } from "@/packs/finance/lib/board/shipment-notify";
import { 有财务记录的自动建单人 as 自动建单人 } from "@/packs/finance/lib/board/has-records";

const prisma = 包库带原始("财务");

/**
 * 调用方的事务提交了才推飞书：库只有一条连接，这笔空事务要排到调用方那笔结束后才开得起来。
 * 等到那几行会被收成「失败」的时刻为止（T-1206：原来只等 30 秒，大批量的事务一慢就没人推了）。
 * 回滚了的那几行不在库里，推通知们 查不到、什么都不发
 */
const 提交后推 = (ids: readonly string[]) => prisma.$transaction(async () => {}, { maxWait: 推送卡住分钟 * 60_000 })
  .then(() => 推通知们(ids))
  .catch((e: unknown) => console.warn("[发货] 通知没推出：", e instanceof Error ? e.name : "未知错误"));

export async function 进生产备货建发货单(tx: 包库型<"财务">, projectId: string, 从: { phase: string; node: string }, 到: { phase: string; node: string; result: string | null }): Promise<void> {
  if (!财务板块开着() || 到.result || 到.phase !== 备货位.phase || 到.node !== 备货位.node || (节点序号(从, 企业版字典) >= 节点序号(备货位, 企业版字典) && !是往前推(到, 从, 企业版字典)) || (await 视图中跳过())) return;
  await 系统写(() => 看全部(async () => {
    // 有在走的、或已经发过签收过的（退回来重走不再建空单，真要再发由负责人点「需要发货」）
    if (await tx.entShipment.count({ where: { projectId, status: { not: "已取消" } } })) return;
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { stockStatus: true, name: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true } } } });
    if (!p) return;
    const 末 = await tx.entShipment.findFirst({ where: { projectId }, orderBy: { seq: "desc" }, select: { seq: true } });
    const 备了 = !(await 还要备货(tx, projectId, null));
    if (!备了 && p.stockStatus === 已备货的备货状态) await 改项目("财务", tx, projectId, { stockStatus: null });
    const 单 = await tx.entShipment.create({ data: { projectId, seq: (末?.seq ?? 0) + 1, status: 备了 ? "已备好" : "待备货", createdById: 自动建单人 } });
    if (备了) return;
    const org = await 读组织于(tx);
    const 收 = 岗位人("生产", org);
    // 事务里不能走 notify()（它用全局库连接，会和本事务抢写锁；标题的打码在这里自己做），直接用 tx 写同一张表、同一个唯一键；飞书等提交后推
    const 新的: string[] = [];
    for (const userId of 收) {
      const dedupeKey = `ship-ready-ask:${单.id}`;
      const id = randomUUID();
      const r = await 存通知("财务", tx, {
        where: { userId_dedupeKey: { userId, dedupeKey } }, update: {}, select: { id: true },
        create: { id, userId, dedupeKey, kind: 发货待办通知种类, title: 通知文字打码(`${发货叫客户(p.customer)}的项目「${通知里的项目名(p.name, p.customer)}」有一单进了生产备货，请备货`), body: 发货正文(userId, org, ["生产"]), link: "/shipping" },
      });
      if (r.id === id) 新的.push(id);
    }
    if (新的.length) 挂后台推(提交后推(新的));
  }));
}
