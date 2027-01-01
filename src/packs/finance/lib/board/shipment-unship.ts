/**
 * 「已发货」点错，签收前撤回（T-1386）。只有点的那个人或系统管理员，不限当天。
 * 单子回已安排（叫车信息、单号留着）；点发货时带出去的物流状态和单号、备着的货、节点、应收日一起收回，告诉负责人
 */
import { 读组织 } from "@/lib/enterprise/org"; import { 事务里读 } from "@/lib/pack-read";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 已签收物流状态 } from "@/lib/enterprise/dict";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 看全部, 系统写, 财务板块写 } from "@/lib/team-scope";
import { 岗位开头, 记日志, type 发货操作人 } from "@/packs/finance/lib/board/shipment-db";
import { 改单, 写项目货, 发货话 } from "@/packs/finance/lib/board/shipment-write";
import { 读备着的货, 记备着的货 } from "@/packs/finance/lib/board/shipment-gate";
import { 退回推进, 退完重算 } from "@/packs/finance/lib/board/shipment-push";
import { 给负责人, 收件 } from "@/packs/finance/lib/board/shipment-notify";
import { 发前们, 追原, 货同 } from "@/packs/finance/lib/board/shipment-ship-before";
import { 签前们, 没用过的, 记用过, 补签前 } from "@/packs/finance/lib/board/shipment-sign-before";
import { 撤签话 } from "@/packs/finance/lib/board/shipment-unsign";
import { 重算发货应收在 } from "@/packs/finance/lib/board/ship-due";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";

const prisma = 包库("财务");

export const 撤发话 = {
  签收了: "已经签收了，撤不了",
  只本人: "只有点「已发货」的人或系统管理员能撤",
  应收没动: "应收日改过或已收过款，没有动，请看一眼",
} as const;
const 先取消 = (seq: number | null) => `先取消${seq === null ? "后提的那" : `第 ${seq} `}批，再撤这一批`;

/** 撤回「已发货」（T-1386）：发货起算的应收日按剩下的批次重算。手填过、到账冲在上面的不动，回 false */
async function 撤发货事件在(tx: 包库型<"财务">, projectId: string, 发于: Date): Promise<boolean> {
  if (!财务板块开着()) return true;
  // 调用方在发运的写段里，碰不到阶段表：照 stage-db 写快照 换成只限这一个项目的财务段
  return 财务板块写("财务", [projectId], async () => {
    const 留着 = await tx.entPaymentStage.count({ where: { projectId, voidedAt: null, triggerEvent: "发货", eventAt: 发于, OR: [{ dueManual: true }, { allocs: { some: {} } }] } });
    await 重算发货应收在(tx, projectId, true);
    return !留着;
  });
}

export async function 撤销已发货(me: 发货操作人, shipmentId: string, 现在: Date = new Date()): Promise<{ ok: true; 提示?: string } | { ok: false; error: string }> {
  const 拒 = (error: string) => ({ ok: false as const, error });
  if (await 视图中跳过()) return 拒("切换视图时不能撤销");
  const 读 = () => 看全部(() => prisma.entShipment.findUnique({ where: { id: String(shipmentId ?? "") } }));
  const 签收了 = async () => 能办("发运", me, await 读组织()) && (await 读())?.status === "已签收";
  const 头 = await 岗位开头("发运", me, shipmentId);
  if (!头.ok) return (await 签收了()) ? 拒(撤发话.签收了) : 头;
  const { 单, p, org } = 头;
  if (单.status === "已签收") return 拒(撤发话.签收了);
  // 回包丢了重点的：已经撤回了就算成，不再发通知
  if (单.status === "已安排" && !单.shippedAt) return { ok: true };
  if (单.status !== "已发货") return 拒(发货话.处理过);
  if (单.returnedAt) return 拒("记了客户退回的批次不能撤，记错了先去掉退回");
  const 代 = 单.shippedById !== me.id;
  if (代 && !(org && 是系统管理员(me, org))) return 拒(撤发话.只本人);
  const 别的在走 = () => 看全部(() => prisma.entShipment.findFirst({ where: { projectId: p.id, id: { not: 单.id }, status: { notIn: ["已取消", "已签收", "已发货"] } }, select: { seq: true } }));
  const 挡 = await 别的在走();
  if (挡) return 拒(先取消(挡.seq));

  let r;
  try {
    r = await 头.写(async (tx) => {
      const { shippedById, shippedAt } = 单;
      const 改好 = await 改单(tx, {
        动作: "撤发货", id: 单.id, me, 见: 单, 条件: { shippedById, shippedAt, returnedAt: null },
        data: { shippedById: null, shippedAt: null, adminDoneById: 代 ? me.id : null },
      });
      if (!改好.ok) return 改好;
      const 话: string[] = [];
      const 别批 = await 看全部(() => tx.entShipment.findMany({ where: { projectId: p.id, id: { not: 单.id }, shippedAt: { not: null } }, select: { id: true, shippedAt: true, signedAt: true, returnedAt: true }, orderBy: { shippedAt: "asc" } }));
      const 更晚 = !!shippedAt && 别批.some((x) => x.shippedAt! > shippedAt);
      const 全 = await 发前们(tx, p.id);
      const 这 = 全.find((x) => x.单号 === 单.id && x.发于 === shippedAt?.getTime());
      // 更晚发出的别批在：项目上的值说的是那一批，不动
      if (!更晚) {
        const 现 = await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: p.id }, select: { logisticsStatus: true, trackingNo: true } }));
        if (这 && 货同(现, 这.写)) {
          const 路上 = 别批.some((x) => !x.signedAt && !x.returnedAt), 还对 = !路上 && 别批.some((x) => x.signedAt);
          const 名们 = [...(await 已签收物流状态(tx)).名们];
          const 退 = 追原(这, 全, new Map(别批.map((x) => [x.id, x.shippedAt!.getTime()])), { 们: await 没用过的(tx, p.id, await 签前们(tx, p.id)), 还对, 路上, 名们 });
          if (退) await 写项目货(tx, p.id, 退.货);
          for (const 签 of 退?.用了 ?? []) await 记用过(tx, me, p.id, 签);
          // 又回到「已签收」：算在眼下最后签的那批头上，以后撤它才退得回来
          if (退 && 还对 && 名们.includes(退.货.logisticsStatus ?? "")) await 补签前(tx, me, p.id, 别批, { 原: 这.写.logisticsStatus, 写: 退.货.logisticsStatus! });
          if (!退) 话.push(撤签话.没记);
          else if (退.没记) 话.push(撤签话.没记照退);
          else if (退.用了.some((x) => x.猜)) 话.push(撤签话.猜的);
        } else 话.push(发货话.物流改过);
        if (这?.备着 && !(await 读备着的货(tx, p.id))) await 记备着的货(tx, me, p.id, 这.备着);
      }
      // 应收日按批次重算（ship-due.ts）；发运看不到项目，由系统写
      if (shippedAt && !(await 系统写(() => 看全部(() => 撤发货事件在(tx, p.id, shippedAt))))) 话.push(撤发话.应收没动);
      const 客户 = await 退回推进(tx, me, p.id, `shipped:${单.id}`);
      await 记日志(tx, me, p, `撤回了已发货${代 ? "（系统管理员代办）" : ""}`);
      return { ok: true as const, 客户, 话 };
    });
  } catch (e) {
    // 检查之后别人刚提了下一批：唯一索引拦下，不露数据库报错
    if ((e as { code?: string }).code !== "P2002") throw e;
    return 拒(先取消((await 别的在走())?.seq ?? null));
  }
  if (!r.ok) {
    // 别人比这次先到：签收了；同一次撤回重发的，已经撤回就算成
    const 现 = await 读();
    if (现?.status === "已签收") return 拒(撤发话.签收了);
    return 现?.status === "已安排" && !现.shippedAt ? { ok: true } : r;
  }
  await 退完重算(r.客户);
  await 标这些已读({ 前缀: [`ship-shipped:${单.id}:`], 键: [`ship-shipped:${单.id}`] });
  await 给负责人(await 收件(["负责人"], org, p), p, "发货撤回了，货还没发出", `ship-unshipped:${单.id}:${现在.getTime()}`);
  return { ok: true, ...(r.话.length ? { 提示: r.话.join("；") } : {}) };
}
