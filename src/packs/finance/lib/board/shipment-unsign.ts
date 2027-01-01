/**
 * 「已签收」点错撤回（T-1879）。现任负责人或系统管理员，原因必填。
 * 单子回已发货；这次签收改的物流状态退回，签收起算的应收日重算；节点不自动退，回执说现在在哪
 */
import { 事务里读 } from "@/lib/pack-read";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 已签收物流状态 } from "@/lib/enterprise/dict";
import { 包库带原始, type 包库型 } from "@/lib/pack-db";
import { 看全部, 系统写, 财务板块写 } from "@/lib/team-scope";
import { 本套位置 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 单开头, 记日志, type 发货操作人 } from "@/packs/finance/lib/board/shipment-db";
import { 改单, 写项目货, 结清了, 发货话 } from "@/packs/finance/lib/board/shipment-write";
import { 发货停了, 过了运输 } from "@/packs/finance/lib/board/shipment-gate";
import { 签前们, 没用过的, 记用过 } from "@/packs/finance/lib/board/shipment-sign-before";
import { 字 } from "@/packs/finance/lib/board/shipment-form";
import { 重算发货应收在 } from "@/packs/finance/lib/board/ship-due";

const prisma = 包库带原始("财务");

export const 撤签话 = {
  谁能撤: "只有项目现在的负责人或系统管理员能撤已签收",
  要原因: "写撤回原因",
  结清: "项目已经交付结清，撤不了已签收",
  结束: "项目已经结束或不在订单阶段，撤不了已签收",
  退货: "记了客户退回的批次撤不了，记错了先去掉退回",
  应收没动: "应收日改过或已收过款，没有动，请看一眼",
  物流改过: "物流状态在签收后改过，没有退回，请核对",
  没记: "签收前的物流状态没有记录，没有退回，请核对",
  猜的: "签收前的物流状态没有记录，先退到发货时的，请核对",
  没记照退: "签收前的物流状态没有记录，还是「已签收」，请核对",
  节点: (名: string) => `项目现在在「${名}」节点，节点没有自动退，要退请自己退`,
} as const;

type 项 = { ownerId: string; pooledAt: Date | null; phase: string; result: string | null };
export const 有权撤签 = (p: 项, me: 谁, org: 组织 | null): boolean =>
  (p.ownerId === me.id && !p.pooledAt) || (!!org && 是系统管理员(me, org));
/** 这张已签收的单为什么不给撤；能撤回 null。动作和发货卡同一处判 */
export const 撤签挡 = (x: { returnedAt: Date | null }, p: 项): string | null =>
  结清了(p) ? 撤签话.结清 : 发货停了(p) ? 撤签话.结束 : x.returnedAt ? 撤签话.退货 : null;

/** 签收起算的应收日重算。手填过、到账冲在上面的不动，回 false */
async function 撤签收事件在(tx: 包库型<"财务">, projectId: string, 签于: Date): Promise<boolean> {
  return 财务板块写("财务", [projectId], async () => {
    const 留着 = await tx.entPaymentStage.count({ where: { projectId, voidedAt: null, triggerEvent: "签收", eventAt: 签于, OR: [{ dueManual: true }, { allocs: { some: {} } }] } });
    await 重算发货应收在(tx, projectId, true);
    return !留着;
  });
}

/** 物流状态只退这几批签收改出来的值；回要给的提示 */
async function 退物流(tx: 包库型<"财务">, me: 发货操作人, projectId: string, 单号: string, 签于: Date): Promise<string | null> {
  const 现 = (await 看全部(() => 事务里读("财务", "项目", tx).project.findUniqueOrThrow({ where: { id: projectId }, select: { logisticsStatus: true } }))).logisticsStatus;
  const 全 = await 签前们(tx, projectId);
  const 别批 = await 看全部(() => tx.entShipment.findMany({ where: { projectId, signedAt: { not: null } }, select: { id: true, signedAt: true } }));
  // 作数的记录：这一次签收的，和别批眼下还算数的签收（分批时最后签的那一批才改项目，撤哪一批项目都不算签收完了）
  const 作数 = 全.filter((r) => (r.单号 === 单号 && r.签于 === 签于.getTime()) || 别批.some((x) => x.id === r.单号 && x.signedAt!.getTime() === r.签于));
  // 连着撤来撤去，写下「已签收」的那次可能已经撤掉了：这一批现在就在路上，「已签收」总归不对，用最近一次还没用掉的签收前的值
  const 没用 = await 没用过的(tx, projectId, 全);
  const 这 = 作数.find((r) => r.写 === 现 && 没用.includes(r)) ?? 没用.find((r) => r.写 === 现);
  if (这) { await 写项目货(tx, projectId, { logisticsStatus: 这.原 }); await 记用过(tx, me, projectId, 这); return 这.猜 ? 撤签话.猜的 : null; }
  if (作数.some((r) => r.原 === 现)) return null; // 已经是签收前的样子（连着撤两批）
  if (作数.length) return 撤签话.物流改过;
  return 现 === (await 已签收物流状态(tx)).现名 ? 撤签话.没记 : null;
}

export async function 撤销已签收(me: 发货操作人, shipmentId: string, 原因: unknown): Promise<{ ok: true; 提示?: string } | { ok: false; error: string }> {
  const 拒 = (error: string) => ({ ok: false as const, error });
  if (await 视图中跳过()) return 拒("切换视图时不能撤销");
  const 头 = await 单开头(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (!有权撤签(p, me, org)) return 拒(撤签话.谁能撤);
  if (单.status !== "已签收") return 拒(发货话.处理过);
  const 挡 = 撤签挡(单, p);
  if (挡) return 拒(挡);
  const 为 = 字(原因, 200);
  if (!为) return 拒(撤签话.要原因);

  const { signedById, signedAt } = 单;
  const r = await 系统写(() => 看全部(() => prisma.$transaction(async (tx) => {
    // 排队时项目可能刚结清、结束或换了人
    const 新 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: p.id }, select: { ownerId: true, pooledAt: true, phase: true, result: true } });
    if (!新 || !有权撤签(新, me, org)) return 拒(撤签话.谁能撤);
    const 又挡 = 撤签挡(单, 新);
    if (又挡) return 拒(又挡);
    const 改好 = await 改单(tx, { 动作: "撤签收", id: 单.id, me, 见: 单, 条件: { signedById, signedAt, returnedAt: null }, data: { signedById: null, signedAt: null } });
    if (!改好.ok) return 改好;
    const 话: string[] = [];
    if (signedAt) {
      const 物 = await 退物流(tx, me, p.id, 单.id, signedAt);
      if (物) 话.push(物);
      if (!(await 撤签收事件在(tx, p.id, signedAt))) 话.push(撤签话.应收没动);
    }
    if (过了运输(p)) 话.push(撤签话.节点(本套位置({ phase: p.phase, node: p.node, result: null }, 企业版字典).node));
    await 记日志(tx, me, p, `撤回了已签收：${为}`);
    return { ok: true as const, 话 };
  })));
  if (!r.ok) return r;
  return { ok: true, ...(r.话.length ? { 提示: r.话.join("；") } : {}) };
}
