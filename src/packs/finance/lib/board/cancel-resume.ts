/** 取消的订单改回进行中：告诉收过「先停下」的生产、发运接着办（T-1617）。叫停在 cancel-tell.ts。只发站内 */
import { 查通知, 存通知, 收起通知 } from "@/lib/pack-write/notice";
import { 还没发出, 已取消项目 } from "@/lib/project/finance-board/states"; import { 事务里读 } from "@/lib/pack-read";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织于 } from "@/lib/enterprise/org";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 发货待办通知种类 } from "@/lib/enterprise/notice-kinds";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 岗位人 } from "@/packs/finance/lib/board/shipment-notify";
import type { 包库型 } from "@/lib/pack-db";

const 时刻 = (键们: readonly { dedupeKey: string }[]) => 键们.reduce((m, x) => Math.max(m, Number(x.dedupeKey.split(":")[2]) || 0), 0);

/**
 * 改项目节点里调：事务里，只用 tx，项目已经写成改回后的样子。改到别的结局不发。
 * 只有上一次叫停以后还没说过「接着办」的单才发（中间先改到项目停滞、再改回进行中的也算）。
 * 发给现在办得了这一步的人：停用、移出名单的不发，换上来的发。
 */
export async function 改回接着发货(tx: 包库型<"财务">, projectId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, result: true, exceptionCategoryId: true } });
    if (!p || p.result || 已取消项目(p)) return;
    // 已发货的也收：叫停、货在路上都不算数了，再取消会重新发（T-1880）
    for (const { id } of await tx.entShipment.findMany({ where: { projectId }, select: { id: true } })) await 收起通知("财务", tx, { dedupeKey: { startsWith: `ship-stop:${id}:` } }, 现在);
    const 单们 = await tx.entShipment.findMany({ where: { projectId, status: 还没发出 }, select: { id: true, status: true } });
    if (!单们.length) return;
    const org = await 读组织于(tx);
    const title = 通知文字打码(`项目「${p.name}」又改回进行中，发货接着办`);
    for (const { id, status } of 单们) {
      const 键们 = (头: string) => 查通知("财务", tx, { where: { dedupeKey: { startsWith: `${头}:${id}:` } }, select: { dedupeKey: true }, distinct: ["dedupeKey"] });
      const 停时 = 时刻(await 键们("ship-stop"));
      if (!停时 || 时刻(await 键们("ship-resume")) >= 停时) continue;
      // 放行以后生产、发运都有份；之前只是备货的事
      const 岗 = status === "已放行" || status === "已安排" ? (["生产", "发运"] as const) : (["生产"] as const);
      const 在职 = await 分段查([...new Set(岗.flatMap((k) => 岗位人(k, org)))], (段) => 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
      const dedupeKey = `ship-resume:${id}:${现在.getTime()}`;
      for (const { id: userId } of 在职) {
        await 存通知("财务", tx, {
          where: { userId_dedupeKey: { userId, dedupeKey } }, update: {}, select: { id: true },
          create: { userId, dedupeKey, kind: 发货待办通知种类, title, body: "", link: "/shipping", feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
        });
      }
    }
  });
}
