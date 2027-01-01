/**
 * 发货堵旁路（T-1056）：开关开着才拦。「已备货」只能由发货申请点出来；财务没放行（也不是「开通前已发货」），
 * 物流状态改不成运输中 / 已签收，停在「生产备货」的也走不下去。总开关关着第一行就返回，一个库不读
 */
import { 查一条操作, 记操作 } from "@/lib/pack-write/notice";
import type { Prisma } from "@/generated/prisma"; import { 事务里读 } from "@/lib/pack-read";
import type { 包库型 } from "@/lib/pack-db";
import { 运输中物流状态, 已签收物流状态 } from "@/lib/enterprise/dict";
import { 看全部 } from "@/lib/team-scope";
import { 节点序号, 是交付 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 已备货的备货状态 } from "@/lib/project/proj-fields";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 能办 } from "@/lib/enterprise/finance-people";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

export const 备货只能点话 = "「已备货」要在发货申请里由生产管理点「货已备好」，这里改不了";
export const 发了不能改备货话 = "这一单已经发过货了，「已备货」改不掉";
/** T-1756：备货状态归生产管理（名单里的人和系统管理员）；名单还没设人时说清去哪里设 */
export const 备货归生产话 = "备货状态由生产管理在「发货待办」里改，系统管理员也能改";
export const 生产名单空话 = "备货状态由生产管理改，生产名单还没设人：请系统管理员到「设置 · 特殊职责」的生产管理名单里添加";
/** 发货待办里没有这一单（没有「待备货」的发货单）：不指过去 */
export const 备货找管理员话 = "备货状态归生产管理，要改请找系统管理员";
export const 谁改备货话 = (org: 组织 | null, 待办里有: boolean): string => (!org?.指定人?.生产?.size ? 生产名单空话 : 待办里有 ? 备货归生产话 : 备货找管理员话);
export const 没放行物流话 = "财务还没同意发货，物流状态改不成运输中、已签收。先在项目上点「需要发货」";
export const 没放行推进话 = "财务还没同意发货，这一单过不了「生产备货」。先在项目上点「需要发货」；开通前就发过货的点「开通前已发货」";


/** 生产、发运待办里挂哪些单：列表和点按钮同一个条件 */
export const 待办条件 = (): Prisma.EntShipmentWhereInput => ({
  status: { notIn: ["已取消", "已签收"] }, project: { deletedAt: null },
  // 系统自动建、负责人还没提的：项目离开「生产备货」、结束、进公海了就不再挂在待办里
  OR: [{ requestedAt: { not: null } }, { status: { not: "待备货" } }, { project: { phase: "订单", node: "生产备货", result: null, ...项目不在公海 } }],
});
/** 发货待办清单里有没有这个项目「待备货」的单（清单另滤掉停了的单）：指不指去那里只问它 */
async function 待办里有待备货(tx: Pick<包库型<"财务">, "entShipment">, projectId: string): Promise<boolean> {
  const 单们 = await 看全部(() => tx.entShipment.findMany({ where: { AND: [{ projectId, status: "待备货" }, 待办条件()] }, select: { project: { select: { phase: true, result: true } } } }));
  return 单们.some((x) => !发货停了(x.project));
}

type 库 = Pick<包库型<"财务">, "entShipment" | "entProjectFinance" | "entDictItem" | "project">;
type 位 = { phase: string; node: string };

export const 备货位 = { phase: "订单", node: "生产备货" };
/** 不在订单阶段，或标了异常结局（不是交付结清的结局）：发货单不能再往下走 */
export const 发货停了 = (p: { phase: string; result: string | null }): boolean => p.phase !== "订单" || (!!p.result && !是交付(p.result));

export const 过了备货 = (p: 位) => 节点序号(p, 企业版字典) > 节点序号(备货位, 企业版字典);
export const 过了运输 = (p: 位) => 节点序号(p, 企业版字典) > 节点序号({ phase: "订单", node: "物流运输" }, 企业版字典);

const 放过的 = ["已放行", "已安排", "已发货", "已签收"];
export const 放过了 = (status: string): boolean => 放过的.includes(status);

type 查单库 = Pick<包库型<"财务">, "entShipment" | "entProjectFinance">;
const 读标记 = (tx: 查单库, projectId: string) => tx.entProjectFinance.findUnique({ where: { projectId }, select: { preShipped: true, preShippedAt: true } });

/** 这个项目有没有真发过货：有任何一张已发货 / 已签收的单，或仍有效的「开通前已发货」标记。全仓只问这一处 */
export const 有真发过的 = (单们: readonly { status: string }[], 标记?: { preShipped: boolean } | null): boolean =>
  !!标记?.preShipped || 单们.some((x) => x.status === "已发货" || x.status === "已签收");
export async function 查真发过(tx: 查单库, projectId: string): Promise<boolean> {
  return 有真发过的(await tx.entShipment.findMany({ where: { projectId }, select: { status: true } }), await 读标记(tx, projectId));
}

/**
 * 规矩一：此刻有没有有效的放行依据。撤回 / 取消 / 退回停在哪、能不能往下走，都只问这一处。
 * 认最新的那张单放没放行过；没有比「开通前已发货」标记晚的单，才认标记。
 * 取消时已经有财务结论的单也算「新单」（不退回去认上一张）；没到过财务就取消的不算
 */
export async function 放行依据(tx: 查单库, projectId: string): Promise<boolean> {
  const f = await 读标记(tx, projectId);
  const 末 = await tx.entShipment.findFirst({
    where: { projectId, OR: [{ status: { not: "已取消" } }, { verdictAt: { not: null } }], ...(f?.preShipped && f.preShippedAt ? { createdAt: { gte: f.preShippedAt } } : {}) },
    orderBy: { seq: "desc" }, select: { status: true },
  });
  return 末 ? 放过了(末.status) : !!f?.preShipped;
}

// ---------------------------------------------------------------- 现在备着的是什么货

/**
 * 直接记，不从发货单倒推：记在操作日志里（同「记推过」），只认最后一条。只有 记备着的货 写、读备着的货 读。
 * 货 = null：备好时单子还没填内容，按整单备的，第一次提申请时补上
 */
export type 备着的 = { 货: string | null; 单: string };
const 备记号 = "shipment-stock";
type 记账库 = Pick<包库型<"财务">, "auditLog" | "user">;

/** 没有记录、或已经作废 = null */
export async function 读备着的货(tx: Pick<记账库, "auditLog">, projectId: string): Promise<(备着的 & { 时: Date }) | null> {
  const 末 = await 看全部(() => 查一条操作("财务", tx, { where: { action: 备记号, entity: "Project", entityId: projectId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true, detail: true } }));
  const x = JSON.parse(末?.detail ?? "null") as 备着的 | null;
  return x && { ...x, 时: 末!.at };
}

/** x = null：作废（本来就没有的不写） */
export async function 记备着的货(tx: 记账库, me: { id: string; name?: string }, projectId: string, x: 备着的 | null): Promise<void> {
  if (!x && !(await 读备着的货(tx, projectId))) return;
  const userName = me.name ?? (await 事务里读("财务", "人员", tx).user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "";
  await 记操作("财务", tx, { userId: me.id, userName, action: 备记号, entity: "Project", entityId: projectId, summary: x ? "记下备着的这批货" : "备着的货作废，再发要重新备货", detail: JSON.stringify(x) });
}

/** 人手改备货状态、把「已备货」改掉了：记录作废。改项目写库以后、同一事务里调 */
export async function 手清备货(tx: 记账库, me: { id: string }, projectId: string, 原: string | null, 新: string | null | undefined): Promise<void> {
  if (财务板块开着() && 原 === 已备货的备货状态 && 新 !== 已备货的备货状态) await 记备着的货(tx, me, projectId, null);
}

/**
 * 规矩二：这次要发的货算不算备好了，false = 进「待备货」、通知生产。提申请、再提、改货、走进生产备货都只问这一处。
 * 内容 = 这次要发的货和数量（走进生产备货时还没有，给 null）。「已备货」还在、记录有效，就只比内容
 */
export async function 还要备货(tx: 查单库 & Pick<包库型<"财务">, "project" | "auditLog">, projectId: string, 内容: string | null): Promise<boolean> {
  const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { stockStatus: true } });
  if (p?.stockStatus !== 已备货的备货状态) return true;
  const 记 = await 读备着的货(tx, projectId);
  if (记) return 记.货 !== null && 记.货 !== 内容;
  // 没有有效记录：发过货、标过的，项目上的「已备货」说的是发出去的那批
  if (await 查真发过(tx, projectId)) return true;
  // 开通前就备好、从没点过「货已备好」
  const 末 = await tx.entShipment.findFirst({ where: { projectId }, orderBy: { seq: "desc" }, select: { status: true, content: true } });
  if (!末) return false;
  return 末.status === "待备货" || (末.content !== null && 末.content !== 内容);
}

/** 往下走另要知道财务有没有退回过「开通前已发货」 */
async function 退回过标记(tx: 库, projectId: string): Promise<boolean> {
  const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { preShippedBackAt: true } });
  return !!f?.preShippedBackAt;
}

/** 眼下这批货发出去了没有：在走的最新一张是已发货 / 已签收；标了「开通前已发货」、之后没提过新单的也算 */
async function 发过货(tx: 查单库, projectId: string): Promise<boolean> {
  const f = await 读标记(tx, projectId);
  const 末 = await tx.entShipment.findFirst({
    where: { projectId, status: { not: "已取消" }, ...(f?.preShipped && f.preShippedAt ? { createdAt: { gte: f.preShippedAt } } : {}) },
    orderBy: { seq: "desc" }, select: { status: true },
  });
  return 有真发过的(末 ? [末] : [], 末 ? null : f);
}

/** 手上改不成「已备货」（只能在发货申请里点出来）。服务端拦和页面置灰都只问这一处 */
export async function 备货点不了(tx: 查单库, projectId: string): Promise<boolean> {
  return 财务板块开着() && !(await 发过货(tx, projectId));
}

/** 改项目字段这一路：这次改了备货状态 / 物流状态才判。回拒绝话，null = 放 */
export async function 发货堵改(tx: 库, p: 位 & { id: string }, 变了: readonly string[], 新: { stockStatus?: string | null; logisticsStatus?: string | null }, 人?: { me: 谁; org: 组织 | null }): Promise<string | null> {
  if (!财务板块开着()) return null;
  if (变了.includes("stockStatus")) {
    const 原 = (await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: p.id }, select: { stockStatus: true } }))?.stockStatus;
    // 发过货、这一格不是「已备货」的（误提又取消、发货前手改过、取消的那批留下「生产中」），谁能改项目谁能补成「已备货」：货已发出，备货必然完成
    const 补 = 原 !== 已备货的备货状态 && 新.stockStatus === 已备货的备货状态 && (await 发过货(tx, p.id));
    if (!补) {
      if (!(人 && 能办("生产", 人.me, 人.org))) return 谁改备货话(人?.org ?? null, await 待办里有待备货(tx, p.id));
      if (新.stockStatus === 已备货的备货状态) {
        if (await 备货点不了(tx, p.id)) return 备货只能点话;
      } else if (原 === 已备货的备货状态 && (await 发过货(tx, p.id))) return 发了不能改备货话;
    }
  }
  const v = 变了.includes("logisticsStatus") ? 新.logisticsStatus : null;
  if (!v || ![...(await 运输中物流状态(tx)).名们, ...(await 已签收物流状态(tx)).名们].includes(v)) return null;
  // 开通前就走过备货的老单（在物流运输等）不要放行记录，照原来点；财务退回过「开通前已发货」的除外
  return (await 放行依据(tx, p.id)) || (过了备货(p) && !(await 退回过标记(tx, p.id))) ? null : 没放行物流话;
}

/** 推进节点这一路（手动、拖动、自动推）：从生产备货及以前往后走、或直接点交付结清 */
export async function 发货堵走(tx: 库, p: 位 & { id: string }, 到: 位, 点交付 = false): Promise<string | null> {
  if (!财务板块开着() || 过了备货(p) || !(过了备货(到) || 点交付)) return null;
  return (await 放行依据(tx, p.id)) ? null : 没放行推进话;
}
