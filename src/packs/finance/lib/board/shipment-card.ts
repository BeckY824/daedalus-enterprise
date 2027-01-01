/**
 * 项目页「发货」卡的读法（T-1056）。看得到哪些单按 项目发货单们（金额和放行原因在那里抹掉）；
 * 每颗按钮显不显只看这里回的「能」，和服务端动作判的是同一套条件（动作自己照拦）
 */
import { 有权撤签, 撤签挡 } from "@/packs/finance/lib/board/shipment-unsign";
import { 读项目, 读人员 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 还能追的 } from "@/lib/project/finance-board/visible";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import type { SessionUser } from "@/lib/auth";
import { 读组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 在财务名单, 是系统管理员 } from "@/lib/enterprise/permissions";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 项目发货单们, 能撤发货 } from "@/packs/finance/lib/board/shipment-read";
import { 放行摆数, type 放行数 } from "@/packs/finance/lib/board/shipment-db";
import { 发货停了, 过了备货, 备货位 } from "@/packs/finance/lib/board/shipment-gate";
import { 发货表, 原状态, type 发货原状态 } from "@/lib/project/finance-board/states";
import { 老单吗 } from "@/packs/finance/lib/board/stage-db";

const prisma = 包库("财务");

export type 发货行 = {
  id: string; seq: number; status: string; 版本: string;
  content: string | null; method: string | null; expectedDay: string | null; address: string | null; receiverName: string | null; receiverPhone: string | null;
  trackingNo: string | null; pickupAt: string | null; arrangeNote: string | null; shippedDay: string | null; signedDay: string | null;
  verdict: string | null; verdictReason: string | null; owedAmount: number | null; owedCurrency: string | null; promisedDay: string | null; 追款人: string | null;
  cancelReason: string | null; withdrawReason: string | null; 撤回人: string | null; 已请代办: boolean; 可撤: boolean; 可撤签: boolean; 撤签挡: string | null; 退回原因: string | null; 可记退回: boolean;
};

export type 发货能 = { 存货: boolean; 提: boolean; 改: boolean; 再提: boolean; 撤回: boolean; 取消: boolean; 财务撤回: boolean; 请代办: boolean; 填自提时间: boolean; 签收: boolean; 放行: boolean; 标开通前: boolean; 退回: boolean };

export type 发货卡数据 = {
  /** 从旧到新 */
  单们: 发货行[];
  /** 按钮对着的那一张：在走的；没有就是最后一张 */
  当前: string | null;
  能: 发货能;
  /** 开通前的老单被自己存的草稿挡着：页面提示先取消这张 */
  先取消才能标: boolean;
  开通前: { day: string | null } | null;
  /** 财务退回「开通前已发货」的那一行，只给负责人和财务；重填过、或之后提了发货申请就没有 */
  退回话?: string;
  /** 只给能放行的财务 */
  摆数: 放行数 | null;
  追款人们: { id: string; name: string }[];
  默认追款人: string;
  默认币: string;
};

const 北京 = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString();
const 日 = (d: Date | null) => (d ? 北京(d).slice(0, 10) : null);
const 时刻 = (d: Date | null) => (d ? 北京(d).slice(0, 16).replace("T", " ") : null);

/** 看不到、又没有可办的 = null（不画卡） */
export async function 读发货卡(me: SessionUser, projectId: string): Promise<发货卡数据 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const p = await 看全部(() => 读项目("财务").project.findFirst({
    where: { id: projectId, deletedAt: null }, select: { id: true, ownerId: true, pooledAt: true, phase: true, node: true, result: true, currency: true, contractCurrency: true },
  }));
  if (!p) return null;
  const 原单 = await 项目发货单们(me, org, projectId);
  const 在走 = [...原单].reverse().find((x) => !["已取消", "已签收", "已发货"].includes(x.status)) ?? null; // 发出去的不占位，能提下一批（T-1387）
  const 当 = 在走 ?? 原单.at(-1) ?? null;

  const 负责 = p.ownerId === me.id && !p.pooledAt;
  const 财务 = 能办("财务", me, org);
  const 订单中 = p.phase === "订单" && !p.result;
  const 到了备货 = p.phase === 备货位.phase && (p.node === 备货位.node || 过了备货(p));
  const 态 = 在走 ? 原状态(在走) : null;
  const 表里有 = (格: Partial<Record<发货原状态, unknown>>) => !!态 && !!格[态];
  /** 负责人还没提申请的单（系统建的、生产先备好的） */
  const 没提 = !!在走 && !在走.requestedAt;
  const 已提 = 负责 && !!在走 && !没提;

  const 标记 = await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { preShipped: true, preShippedDay: true, preShippedBackAt: true, preShippedBackReason: true } }));
  const 代 = !负责 && !!org && 是系统管理员(me, org) && !(await 读人员("财务").user.count({ where: { id: p.ownerId, active: true } }));
  const 可补录 = (负责 || 代) && 订单中 && ["生产备货", "物流运输"].includes(p.node) && !标记?.preShipped && (await 老单吗(p.id));
  const 标开通前 = 可补录 && !原单.some((x) => x.status !== "已取消" && x.status !== "已签收");
  // 负责人自己存过货、还没提申请的草稿（系统建的空单没有货）：也能取消
  const 草稿 = 负责 && 没提 && !!在走?.content;

  const 提 = 负责 && !发货停了(p) && 到了备货 && (!在走 || (没提 && !!发货表.需要发货[态 as "没提待备货" | "没提已备好"]));
  const 能: 发货能 = {
    存货: 提 && !p.result && p.node === 备货位.node,
    提,
    改: 已提 && 表里有(发货表.改地址),
    再提: 已提 && 表里有(发货表.再提),
    撤回: 已提 && 表里有(发货表.撤回放行),
    取消: (已提 || 草稿) && 表里有(发货表.取消),
    财务撤回: 财务 && !p.pooledAt && (态 === "已放行" || 态 === "已安排"),
    请代办: 负责 && 表里有(发货表.请代办),
    填自提时间: 负责 && 在走?.method === "自提" && 表里有(发货表.填自提时间) && !发货停了(p),
    签收: 负责 && 原单.some((x) => x.status === "已发货" && !x.returnedAt),
    放行: 财务 && !没提 && 表里有(发货表.放行),
    标开通前,
    退回: 财务 && !!标记?.preShipped,
  };
  const 退于 = 标记?.preShippedBackAt;
  // 名单外的系统管理员虽能代办财务的事，这一行不多给
  const 退因 = !标记?.preShipped && (负责 || (财务 && 在财务名单(me.id, org))) && !原单.some((x) => x.requestedAt && 退于 && x.requestedAt >= 退于) ? 标记?.preShippedBackReason : null;
  if (!原单.length && !能.提 && !能.标开通前 && !标记?.preShipped && !退因) return null;

  const 追款号 = [...new Set(原单.flatMap((x) => [x.chasedById, x.withdrawnById, x.chasedById && p.ownerId].filter((id): id is string => !!id)))];
  const 追款名 = new Map(追款号.length ? (await 分段查(追款号, (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]) : []);
  // 原来那位停用了、或已经打不开这个项目：催款改发现任负责人，卡上也写现任
  const 还能追 = org ? await 还能追的(org, 原单.filter((x) => x.verdict === "先发").map((x) => ({ id: x.id, projectId, chasedById: x.chasedById }))) : null;
  return {
    单们: 原单.map((x) => ({
      id: x.id, seq: x.seq, status: x.status, 版本: x.版本,
      content: x.content, method: x.method, expectedDay: 日(x.expectedAt), address: x.address, receiverName: x.receiverName, receiverPhone: x.receiverPhone,
      trackingNo: x.trackingNo, pickupAt: 时刻(x.pickupAt), arrangeNote: x.arrangeNote, shippedDay: 日(x.shippedAt), signedDay: 日(x.signedAt),
      verdict: x.verdict, verdictReason: x.verdictReason, owedAmount: x.owedAmount, owedCurrency: x.owedCurrency, promisedDay: 日(x.promisedPayAt),
      追款人: !x.chasedById ? null : !org || !还能追 || x.verdict !== "先发" || 还能追.has(x.id) ? (追款名.get(x.chasedById) ?? null)
        : p.pooledAt ? "财务" : org.成员.has(p.ownerId) ? (追款名.get(p.ownerId) ?? null) : "负责人的上级和系统管理员",
      cancelReason: x.cancelReason, withdrawReason: x.withdrawReason, 撤回人: x.withdrawnById ? (追款名.get(x.withdrawnById) ?? null) : null, 已请代办: x.adminAsked, 可撤: 能撤发货(x, p, me, org),
      ...(x.status === "已签收" && 有权撤签(p, me, org) ? { 可撤签: !撤签挡(x, p), 撤签挡: 撤签挡(x, p) } : { 可撤签: false, 撤签挡: null }),
      退回原因: x.returnedAt ? x.returnReason : null, 可记退回: (负责 || 代) && (x.status === "已发货" || x.status === "已签收"),
    })),
    当前: 当?.id ?? null,
    能,
    ...(退因 ? { 退回话: `${负责 ? "财务退回开通前已发货" : "已退回"}：${退因}` } : {}),
    先取消才能标: 可补录 && 能.取消 && 没提,
    开通前: 标记?.preShipped ? { day: 日(标记.preShippedDay) } : null,
    摆数: 能.放行 ? await 放行摆数(me, projectId) : null,
    追款人们: 能.放行 ? await 读人员("财务").user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    默认追款人: p.ownerId,
    默认币: p.contractCurrency ?? p.currency ?? "CNY",
  };
}
