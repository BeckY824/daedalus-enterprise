/**
 * 发货申请（T-1056）。负责人建 / 改 / 再提 / 撤回 / 取消 / 签收 → 生产点备好 → 财务放行 → 发运安排、发货。
 * 项目上的备货状态、物流状态、物流单号跟着这里走。给生产、发运的通知只写客户名，不带金额、欠款、原因、合同、项目名。
 * 改发货单一律走 shipment-write.ts 改单（按 states.ts 发货表）。总开关关着：一次不查、一次不写
 */
import { 分段写 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { 包库带原始 } from "@/lib/pack-db";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 是币种 } from "@/lib/currency";
import { 认回打码名, type 名字读 } from "@/lib/enterprise/name-restore";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 运输中物流状态, 已签收物流状态 } from "@/lib/enterprise/dict";
import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";
import { 改项目节点 } from "@/lib/project/node-write";
import { 已备货的备货状态 } from "@/lib/project/proj-fields";
import { 必填叫法 } from "@/lib/project/required";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 按身份写, 按单办, 看不到, 看不到项目话 } from "@/packs/finance/lib/board/write";
import { 当场推进, 记推过, 强退备货, 退完重算, 记放行时已过, type 推进结果 } from "@/packs/finance/lib/board/shipment-push";
import { 发货停了, 放行依据, 还要备货, 过了备货, 备货位, 查真发过, 读备着的货, 记备着的货 } from "@/packs/finance/lib/board/shipment-gate";
import { 改单, 清备货, 补备着的货, 写项目货, 结清了, 发货话, 项目列, type 项目 } from "@/packs/finance/lib/board/shipment-write";
import { 岗位人, 发, 给岗位, 给叫车岗位, 岗位键, 收件, 给负责人 } from "@/packs/finance/lib/board/shipment-notify";
import { 收件串 } from "@/packs/finance/lib/board/receiver-key";
import { 在岗位待办里 } from "@/packs/finance/lib/board/shipment-read";
import { 重算发货应收, 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 放行摆数, 放行摆数们, type 放行数 } from "@/packs/finance/lib/board/shipment-amounts";
import { 发货表, 原状态, 提货方式们, 放行结论们, type 发货收, type 发货动作 } from "@/lib/project/finance-board/states";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 读点前, 记点前 } from "@/packs/finance/lib/board/shipment-ready-before";
import { 读发前, 写并记发前 } from "@/packs/finance/lib/board/shipment-ship-before";
import { 放行后改收件, 撤回发货, 财务撤回放行, 取消发货 } from "@/packs/finance/lib/board/shipment-withdraw";

const prisma = 包库带原始("财务");

export { 发货话, 写项目货, 放行摆数, 放行摆数们 };
export { 撤回发货, 财务撤回放行, 取消发货 };
export type { 放行数 };

type 错 = { ok: false; error: string };
type 结果 = ({ ok: true; 提示?: string } & 推进结果) | (错 & { 原单号?: string; 安排版本?: string });
/** 给生产、发运的返回：还差的项只透出发货相关的这几样，别的只说有 */
const 岗位能看的项 = [...["已备货", "已签收", "物流单号"].map(必填叫法), "财务同意发货"];
const 给岗位看 = (x: 推进结果): 推进结果 => {
  if (!x.还差) return x;
  const 能说 = x.还差.filter((s) => 岗位能看的项.includes(s));
  return { ...x, 还差: 能说.length < x.还差.length ? [...能说, "别的必填项（请负责人在项目页看）"] : 能说 };
};
const 拒 = (error: string): 错 => ({ ok: false, error });
export type 发货操作人 = 谁 & { name: string };
type 事务 = Prisma.TransactionClient;

const 读项目 = (id: unknown) => 看全部(() => prisma.project.findFirst({ where: { id: String(id ?? ""), deletedAt: null }, select: 项目列 }));
const 读单 = (id: unknown) => 看全部(() => prisma.entShipment.findUnique({ where: { id: String(id ?? "") } }));
const 是负责人 = (me: 谁, p: 项目) => p.ownerId === me.id && !p.pooledAt;
const 走着 = { notIn: ["已取消", "已签收"] };
/** 还占着位、不能另提一批的：发出去的那批不占（T-1387） */
const 占着 = { notIn: ["已取消", "已签收", "已发货"] };
const 没结论 = { verdict: null, verdictById: null, verdictAt: null, verdictReason: null };

const 字 = (v: unknown, 长: number): string => (typeof v === "string" ? v.trim().slice(0, 长) : "");
/** 日期框交上来的那一天 / 那一刻（北京时间）；认不出 = null */
function 时间(v: unknown): Date | null {
  const s = 字(v, 16);
  if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2})?$/.test(s)) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00+08:00` : `${s.replace(" ", "T")}:00+08:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const 记日志 = (tx: Pick<事务, "auditLog">, me: 发货操作人, p: 项目, 摘要: string, at?: Date) =>
  tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "shipment", entity: "Project", entityId: p.id, at, summary: `${摘要}（${p.name}）` } });

// ---------------------------------------------------------------- 负责人：建、改、再提

export type 发货表单 = { expectedDay?: unknown; method?: unknown; address?: unknown; receiverName?: unknown; receiverPhone?: unknown; content?: unknown };

export function 规整(x: 发货表单) {
  const expectedAt = 时间(x?.expectedDay), method = 字(x?.method, 4);
  const content = 字(x?.content, 500), receiverName = 字(x?.receiverName, 30), receiverPhone = 字(x?.receiverPhone, 30), address = 字(x?.address, 200) || null;
  if (!expectedAt && 字(x?.expectedDay, 16)) return 拒("预计发货日期写得不对"); // 可以不填
  if (!(提货方式们 as readonly string[]).includes(method)) return 拒("选自提还是叫车");
  if (!content) return 拒("写发什么、多少");
  if (!receiverName || !receiverPhone) return 拒("收货人和电话要填");
  if (method === "叫车" && !address) return 拒("叫车要填收货地址");
  return { ok: true as const, 值: { expectedAt, method, content, receiverName, receiverPhone, address } };
}

async function 负责人开头(me: 发货操作人, projectId: unknown) {
  if (!财务板块开着()) return 拒(发货话.关着);
  const p = await 读项目(projectId);
  if (!p || !是负责人(me, p)) return 拒(发货话.只负责人);
  return { ok: true as const, p, org: await 读组织() };
}

/** 收货人是页面默认填的打码名时认回原名（T-1099） */
async function 认收货人<T extends { receiverName: string }>(projectId: string, 值: T): Promise<{ ok: true; 值: T } | 错> {
  const 认 = await 看全部(async () => {
    const 旧 = await prisma.entShipment.findMany({ where: { projectId }, select: { receiverName: true } });
    const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
    return 认回打码名(prisma as unknown as 名字读, p!.customerId, 旧.map((x) => x.receiverName), [值.receiverName]);
  });
  return 认.ok ? { ok: true, 值: { ...值, receiverName: 认.值[0] } } : 拒(认.error);
}

/** 离开待放行（放行、不放行、撤回、取消、改货重备）：「等财务放行」那条办完了（T-1237） */
export const 放行办结 = (id: string) => 标这些已读({ 前缀: [`ship-ask:${id}:`] });

/** 进了待放行：告诉财务和系统管理员 */
const 通知待放行 = async (收: readonly string[], p: 项目, id: string, at: Date) => {
  const n = { kind: "财务待办", title: `项目「${p.name}」等财务放行发货`, key: `ship-ask:${id}:${at.getTime()}` };
  try {
    // 提申请的人自己不收
    const 提 = (await 看全部(() => prisma.entShipment.findUnique({ where: { id }, select: { requestedById: true } })))?.requestedById;
    // 进得了财务页的直达待办页签
    for (const 组 of 按财务页分(await 读组织(), 收.filter((u) => u !== 提), `/projects/${p.id}`, "待办", `放行:${id}`)) await 发(p, 组.人们, { ...n, link: 组.link, body: 组.直达 ? "请到财务页处理。" : "请到项目页处理。" });
  } catch (e) { console.warn("[发货] 通知没发出：", e); }
};

/** 点「需要发货」。货已经备好（项目上「已备货」）直接到待放行，否则先请备货 */
export async function 需要发货(me: 发货操作人, projectId: string, x: 发货表单, 现在: Date = new Date()): Promise<{ ok: true; id: string } | 错> {
  const 头 = await 负责人开头(me, projectId);
  if (!头.ok) return 头;
  const { p, org } = 头;
  if (发货停了(p)) return 拒(发货话.只订单);
  const 判 = 规整(x);
  if (!判.ok) return 判;
  const 认 = await 认收货人(p.id, 判.值);
  if (!认.ok) return 认;
  const 值 = { ...认.值, requestedById: me.id, requestedAt: 现在, afterClose: !!p.closedAt };
  const r = await prisma.$transaction(async (tx) => {
    const 有 = await tx.entShipment.findFirst({ where: { projectId: p.id, status: 占着 } });
    const 末 = await tx.entShipment.findFirst({ where: { projectId: p.id }, orderBy: { seq: "desc" }, select: { seq: true, status: true, requestedAt: true } });
    // 系统建单时通知过一次的，负责人头一回填申请不再发第二遍
    const 头一回 = !有 || (!有.requestedAt && !有.readyAt);
    // 单上先存过货、这次换了：生产照旧货在备，通知键带上新货，不被建单那条去重掉
    const 换了货 = !!有 && !有.requestedAt && !!有.content && 有.content !== 值.content;
    let id = 有?.id, 通知: readonly 发货收[];
    if (有) {
      // 进生产备货时系统建的 / 生产先备好的那一张：填上申请；备好和申请两样齐了才送财务
      const 改好 = await 改单(tx, { 动作: "需要发货", id: 有.id, me, 见: 有, 内容: 值.content, 条件: { requestedAt: 有.requestedAt }, data: 值, 拒话: 发货话.在途 });
      if (!改好.ok) return 改好;
      通知 = 改好.分支.通知;
    } else {
      // 另建新单：上一张发出去了 / 签收了 / 取消了 / 从没建过
      const 格 = 发货表.需要发货[末 ? (原状态(末) as "已发货" | "已签收" | "已取消") : "已取消"];
      const 分 = "备着" in 格 ? ((await 还要备货(tx, p.id, 值.content)) ? 格.重备 : 格.备着) : 格;
      id = (await tx.entShipment.create({ data: { projectId: p.id, seq: (末?.seq ?? 0) + 1, status: 分.到, ...值, createdById: me.id, createdAt: 现在 } })).id;
      if (分.清备货) await 清备货(tx, p.id);
      else if ("备着" in 格) await 补备着的货(tx, me, p.id, id, 值.content);
      通知 = 分.通知;
    }
    await 记日志(tx, me, p, "提了发货申请");
    return { ok: true as const, id: id!, 通知, 头一回, 换了货 };
  }).catch((e: unknown) => {
    if ((e as { code?: string } | null)?.code === "P2002" || /UNIQUE constraint failed/i.test(e instanceof Error ? e.message : "")) return 拒(发货话.在途);
    throw e;
  });
  if (!r.ok) return r;
  if (r.通知.includes("财务")) await 通知待放行(await 收件(r.通知, org, p), p, r.id, 现在);
  else if (r.换了货) await 给岗位(await 收件(r.通知, org, p), p, "有一单发货的货改了，请按新内容备货", `ship-ready-ask:${r.id}:${createHash("sha1").update(值.content).digest("hex").slice(0, 12)}`, r.通知);
  else await 给岗位(await 收件(r.通知, org, p), p, "有一单要发货，请备货", r.头一回 ? `ship-ready-ask:${r.id}` : `ship-ready-ask:${r.id}:${现在.getTime()}`, r.通知);
  return { ok: true, id: r.id };
}

export async function 单开头(me: 发货操作人, shipmentId: unknown) {
  if (!财务板块开着()) return 拒(发货话.关着);
  const 单 = await 读单(shipmentId);
  const p = 单 && (await 读项目(单.projectId));
  if (!单 || !p) return 拒(发货话.处理过);
  return { ok: true as const, 单, p, org: await 读组织() };
}
export async function 我的单(me: 发货操作人, shipmentId: unknown) {
  const 头 = await 单开头(me, shipmentId);
  return !头.ok ? 头 : 是负责人(me, 头.p) ? 头 : 拒(发货话.只负责人);
}

/** 收货人和电话还没有的时候，先只存货（含数量）和地址，让生产管理照着备（E-1606）；之后补齐点「需要发货」 */
export async function 只存货(me: 发货操作人, projectId: string, x: { content?: unknown; address?: unknown }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 负责人开头(me, projectId);
  if (!头.ok) return 头;
  const { p, org } = 头;
  if (p.phase !== 备货位.phase || p.node !== 备货位.node || p.result) return 拒(发货话.只备货);
  const 值 = { content: 字(x?.content, 500), address: 字(x?.address, 200) || null };
  if (!值.content) return 拒("写发什么、多少");
  const r = await prisma.$transaction(async (tx) => {
    const 有 = await tx.entShipment.findFirst({ where: { projectId: p.id, status: 占着 } });
    let id = 有?.id, 到: string, 重备 = false;
    if (有) {
      const 改好 = await 改单(tx, { 动作: "存货", id: 有.id, me, 见: 有, 内容: 值.content, 条件: { requestedAt: null }, data: 值, 拒话: 发货话.在途 });
      if (!改好.ok) return 改好;
      到 = 改好.分支.到;
      重备 = 改好.重备;
    } else {
      const 末 = await tx.entShipment.findFirst({ where: { projectId: p.id }, orderBy: { seq: "desc" }, select: { seq: true } });
      const 要备 = await 还要备货(tx, p.id, 值.content);
      到 = 要备 ? "待备货" : "已备好";
      id = (await tx.entShipment.create({ data: { projectId: p.id, seq: (末?.seq ?? 0) + 1, status: 到, ...值, createdById: me.id, createdAt: 现在 } })).id;
      if (要备) await 清备货(tx, p.id);
      else await 补备着的货(tx, me, p.id, id, 值.content);
    }
    await 记日志(tx, me, p, 重备 ? "先存了发货的货，退回重新备货" : "先存了发货的货", 现在);
    // 只改地址不打扰生产
    return { ok: true as const, id: id!, 告生产: 到 === "待备货" && 有?.content !== 值.content, 重备 };
  }).catch((e: unknown) => {
    if ((e as { code?: string } | null)?.code === "P2002" || /UNIQUE constraint failed/i.test(e instanceof Error ? e.message : "")) return 拒(发货话.在途);
    throw e;
  });
  if (!r.ok) return r;
  if (r.告生产) await 给岗位(岗位人("生产", org), p, r.重备 ? "有一单发货的货改了，请按新内容备货" : "有一单的货填好了，请备货", `ship-goods:${r.id}:${现在.getTime()}`, ["生产"]);
  return { ok: true };
}

/** 放行前改内容 */
export async function 改发货申请(me: 发货操作人, shipmentId: string, x: 发货表单, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 我的单(me, shipmentId);
  if (!头.ok) return 头;
  const 判 = 规整(x);
  if (!判.ok) return 判;
  const { 单, p, org } = 头;
  const 认 = await 认收货人(p.id, 判.值);
  if (!认.ok) return 认;
  if (单.status === "已放行" || 单.status === "已安排") return 放行后改收件(me, 单, p, org, 认.值, 现在);
  const 改了货 = 判.值.content !== 单.content;
  const r = await prisma.$transaction(async (tx) => {
    // 备好的货按旧内容备的：退回待备货、重新备（申请保留）；只改时间、地址、车辆不退
    const 改好 = await 改单(tx, {
      动作: 改了货 ? "改货" : "改地址", id: 单.id, me, 见: 单, 内容: 判.值.content,
      data: (重备) => ({ ...认.值, ...(重备 ? 没结论 : {}) }),
    });
    if (!改好.ok) return 改好;
    await 记日志(tx, me, p, 改好.重备 ? "改了发货的货，退回重新备货" : "改了发货申请", 现在);
    return 改好;
  });
  if (!r.ok) return r;
  if (r.重备) await 放行办结(单.id);
  if (r.分支.通知.length) await 给岗位(await 收件(r.分支.通知, org, p), p, "有一单发货的货改了，请按新内容备货", `ship-reready:${单.id}:${现在.getTime()}`, r.分支.通知);
  return { ok: true };
}

/** 被财务「不同意」以后，或撤回以后，再送财务 */
export async function 再提发货(me: 发货操作人, shipmentId: string, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 我的单(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  const r = await prisma.$transaction(async (tx) => {
    const 改好 = await 改单(tx, { 动作: "再提", id: 单.id, me, 见: 单, data: { requestedById: me.id, requestedAt: 现在, ...(p.closedAt ? { afterClose: true } : {}), ...没结论 } });
    if (!改好.ok) return 改好;
    await 记日志(tx, me, p, "再提了发货申请");
    return 改好;
  });
  if (!r.ok) return r;
  const 收 = await 收件(r.分支.通知, org, p);
  if (r.重备) await 给岗位(收, p, "有一单要发货，请备货", `ship-ready-ask:${单.id}:${现在.getTime()}`, ["生产"]);
  else await 通知待放行(收, p, 单.id, 现在);
  return { ok: true };
}

/** 填写框还开着就点「再提」（T-1444）：先存填的，再送财务；改了货要重新备的，单子已回生产，不用再送 */
export async function 改完再提(me: 发货操作人, shipmentId: string, x: 发货表单, 现在: Date = new Date()): Promise<结果> {
  const 改 = await 改发货申请(me, shipmentId, x, 现在);
  if (!改.ok) return 改;
  const 单 = await prisma.entShipment.findUnique({ where: { id: shipmentId }, select: { status: true } });
  // 生产刚撤了「已备好」也会停在待备货：备好以后自动送财务，话两种情况都对
  return 单?.status === "待备货" ? { ok: true, 提示: "改的已存。货还要生产备好，备好后自动送财务" } : 再提发货(me, shipmentId, 现在);
}

/** 撤回、取消共用：按表写单子、退节点，回要通知的人 */
/** 先签了第一批、后取消第二批：剩下的都签收了，项目这时才记「已签收」。只动还停在运输中的，手改过的不碰 */
export async function 补记签收(tx: 事务, projectId: string): Promise<boolean> {
  const 单们 = await tx.entShipment.findMany({ where: { projectId, status: { not: "已取消" }, returnedAt: null }, select: { status: true } });
  if (!单们.length || 单们.some((x) => x.status !== "已签收")) return false;
  const 运输中 = [...(await 运输中物流状态(tx)).名们], 已签收名 = (await 已签收物流状态(tx)).现名;
  const r = await 分段写(运输中, (段) => tx.project.updateMany({ where: { id: projectId, logisticsStatus: { in: 段 } }, data: { logisticsStatus: 已签收名 } }));
  return r.count > 0;
}

export async function 请代办(me: 发货操作人, shipmentId: string, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 我的单(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (!(await 收件(["管理员"], org, p)).length) return 拒("现在没有在职的系统管理员，请不到人代办");
  const r = await prisma.$transaction(async (tx) => {
    const 改好 = await 改单(tx, { 动作: "请代办", id: 单.id, me, 见: 单, data: { adminAsked: true, adminAskedById: me.id, adminAskedAt: 现在 } });
    if (!改好.ok) return 改好;
    await 记日志(tx, me, p, "请系统管理员代办发货");
    return 改好;
  });
  if (!r.ok) return r;
  await 给岗位(await 收件(r.分支.通知, org, p), p, `的发货单请您代办（现在：${单.status}）`, `ship-admin:${单.id}:${单.status}:${现在.getTime()}`, r.分支.通知);
  return { ok: true, 提示: "已请系统管理员代办" };
}

/** 自提：负责人填到车时间 */
export async function 填自提时间(me: 发货操作人, shipmentId: string, x: { pickupAt?: unknown; note?: unknown }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 我的单(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (单.method !== "自提") return 拒(发货话.只自提);
  if (发货停了(p)) return 拒(发货话.停了);
  const pickupAt = 时间(x?.pickupAt);
  if (!pickupAt) return 拒("填几点来提货");
  const r = await prisma.$transaction(async (tx) => {
    const 改好 = await 改单(tx, { 动作: "填自提时间", id: 单.id, me, data: { pickupAt, arrangeNote: 字(x?.note, 200) || null, arrangedById: me.id, arrangedAt: 现在 } });
    if (!改好.ok) return 改好;
    await 记日志(tx, me, p, "填了自提时间");
    return 改好;
  });
  if (!r.ok) return r;
  await 给岗位(await 收件(r.分支.通知, org, p), p, "的自提时间定了", `ship-pickup:${单.id}:${现在.getTime()}`, r.分支.通知);
  return { ok: true };
}

export async function 签收(me: 发货操作人, shipmentId: string, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 我的单(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p } = 头;
  const r = await prisma.$transaction(async (tx) => {
    const 改好 = await 改单(tx, { 动作: "签收", id: 单.id, me, 条件: { returnedAt: null }, data: { signedById: me.id, signedAt: 现在 } });
    if (!改好.ok) return 改好;
    // 还有别的批没签收：项目不算签收完，等最后一批
    if (!(await tx.entShipment.count({ where: { projectId: p.id, status: 走着, returnedAt: null } }))) await tx.project.update({ where: { id: p.id }, data: { logisticsStatus: (await 已签收物流状态(tx)).现名 } });
    await 记日志(tx, me, p, "点了已签收");
    return { ok: true as const };
  });
  if (!r.ok) return r;
  if (!(await 视图中跳过())) await 系统写(() => 看全部(() => 重算发货应收(me, p.id))); // 签收的是负责人，不一定写得了付款阶段
  return { ok: true, ...(await 当场推进(me, p.id, 单.id)) };
}

// ---------------------------------------------------------------- 生产、发运

/** 名单里的人，或系统管理员代办（代办记在单上和日志里） */
export async function 岗位开头(岗位: "生产" | "发运", me: 发货操作人, shipmentId: unknown) {
  const 头 = await 单开头(me, shipmentId);
  if (!头.ok) return 头;
  if (!能办(岗位, me, 头.org)) return 拒(`只有${岗位 === "生产" ? "生产管理" : "发运"}名单里的人或系统管理员能办这一步`);
  if (发货停了(头.p)) return 拒(发货话.停了);
  if (!(await 在岗位待办里(头.单.id))) return 拒(发货话.处理过);
  const 代 = !指定人们(岗位, 头.org).includes(me.id);
  const 写 = <R,>(fn: (tx: 事务) => Promise<R>) => 按身份写(岗位, me, 头.org, () => 看全部(() => prisma.$transaction(fn)));
  return { ...头, 代办: 代 ? { adminDoneById: me.id } : {}, 代话: 代 ? "（系统管理员代办）" : "", 写 };
}

export async function 货已备好(me: 发货操作人, shipmentId: string, version: string, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 岗位开头("生产", me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (version !== 内容版本(单)) return 拒(发货话.内容改过);
  const r = await 头.写(async (tx) => {
    const { content, method, address, receiverName, receiverPhone, expectedAt, requestedAt } = 单;
    const 前 = await 读点前(tx, p.id);
    const 改好 = await 改单(tx, { 动作: "备好", id: 单.id, me, 见: 单, 条件: { content, method, address, receiverName, receiverPhone, expectedAt, requestedAt }, data: { readyById: me.id, readyAt: 现在, ...头.代办 } });
    if (!改好.ok) return 改好;
    await 写项目货(tx, p.id, { stockStatus: 已备货的备货状态 });
    await 记日志(tx, me, p, `点了货已备好${头.代话}`);
    await 记点前(tx, me, p.id, 单.id, 前);
    return 改好;
  });
  if (!r.ok) return r;
  // 负责人早就提过申请的，备好就直接送财务（生产只能改到「已备好」，这一步是系统带的）
  const 送 = (await 视图中跳过()) ? { ok: false as const } : await 系统写(() => 看全部(() => prisma.$transaction((tx) => 改单(tx, { 动作: "送财务", id: 单.id, me }))));
  await 给负责人(await 收件(r.分支.通知, org, p), p, "的货备好了", `ship-ready:${单.id}:${现在.getTime()}`);
  if (送.ok) await 通知待放行(await 收件(送.分支.通知, org, p), p, 单.id, 现在);
  return { ok: true, ...给岗位看(await 当场推进(me, p.id, 单.id)) };
}

/** T-1756：发货待办里待备货的行，生产名单里的人和系统管理员标「未生产 / 生产中」（「已备货」只走 货已备好） */
export async function 改备货状态(me: 发货操作人, shipmentId: string, 值: unknown): Promise<结果> {
  const 头 = await 岗位开头("生产", me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p } = 头;
  if (值 !== "未生产" && 值 !== "生产中") return 拒("备货状态只能选「未生产」或「生产中」");
  return 头.写(async (tx) => {
    // 事务里再认一次：别人刚点了「货已备好」的不许盖回去
    if (!(await tx.entShipment.count({ where: { id: 单.id, status: "待备货" } }))) return 拒(发货话.处理过);
    await 写项目货(tx, p.id, { stockStatus: 值 });
    await 记日志(tx, me, p, `把备货状态改成「${值}」${头.代话}`);
    return { ok: true as const };
  });
}

/** 叫车：发运填到车时间、单号 */
export async function 安排发运(me: 发货操作人, shipmentId: string, x: { pickupAt?: unknown; note?: unknown; trackingNo?: unknown; overwrite?: unknown; 看过安排?: unknown }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 岗位开头("发运", me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (单.method !== "叫车") return 拒(发货话.只叫车);
  const pickupAt = 时间(x?.pickupAt), trackingNo = 字(x?.trackingNo, 100) || null;
  if (!pickupAt) return 拒("填几点到车");
  if (单.status === "已安排" && 单.arrangedById && 单.arrangedById !== me.id) {
    // 确认只对看过的那一版（安排时刻）有效：这中间又改过就带回新的再提示
    const 版 = 单.arrangedAt?.toISOString() ?? "";
    if (x.overwrite !== true || x.看过安排 !== 版) {
      const 到车 = 单.pickupAt && new Date(单.pickupAt.getTime() + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
      const 现安排 = [`到车 ${到车 ?? "—"}`, `单号 ${单.trackingNo || "—"}`, `备注 ${单.arrangeNote || "—"}`].join(" · ");
      return { ...拒(`别人已经安排过了（${现安排}），确认要改成您填的再点一次`), 安排版本: 版 };
    }
  }
  let 通知: readonly 发货收[] = [];
  const r = await 头.写(async (tx) => {
    const 改好 = await 改单(tx, { 动作: "安排", id: 单.id, me, 见: 单, 条件: { arrangedAt: 单.arrangedAt }, data: { pickupAt, trackingNo, arrangeNote: 字(x?.note, 200) || null, arrangedById: me.id, arrangedAt: 现在, ...头.代办 } });
    if (!改好.ok) return 改好;
    通知 = 改好.分支.通知;
    await 记日志(tx, me, p, `安排了发运${头.代话}`);
    return { ok: true as const };
  });
  if (r.ok) {
    const key = `ship-arrange:${单.id}:${现在.getTime()}`;
    await 给岗位(await 收件(通知.filter((x) => x !== "负责人"), org, p), p, "的车叫好了", key, 通知.filter((x) => x !== "负责人"));
    await 给负责人(await 收件(通知.filter((x) => x === "负责人"), org, p), p, "的车叫好了", key);
  }
  return r;
}

export async function 点已发货(me: 发货操作人, shipmentId: string, x: { trackingNo?: unknown; overwrite?: unknown; 看过单号?: unknown; 看过收件?: unknown } = {}, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 岗位开头("发运", me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p } = 头;
  const r = await 头.写(async (tx) => {
    // 单号在事务里读：刚被另一位发运改过的不写回旧号
    const 现 = await tx.entShipment.findUnique({ where: { id: 单.id }, select: { status: true, trackingNo: true, arrangedById: true, address: true, receiverName: true, receiverPhone: true } });
    // 打开页面后收货信息改过：让发运看过新的再点。旧页面没传这一项的照旧放
    if ((现?.status === "已放行" || 现?.status === "已安排") && typeof x?.看过收件 === "string" && x.看过收件 !== 收件串(现)) return 拒("收货信息刚改过，请看过新地址再点");
    const 填的 = 字(x?.trackingNo, 100), 单号 = 填的 || 现?.trackingNo;
    // 已经发走的不问要不要改单号，往下照「被别人处理过」拒
    if (现?.status === "已安排" && 填的 && 现.trackingNo && 填的 !== 现.trackingNo && 现.arrangedById && 现.arrangedById !== me.id && (x.overwrite !== true || x.看过单号 !== 现.trackingNo)) {
      // 确认只对看过的那个号有效：这中间又改过就再提示新号
      return { ...拒(`别人安排的单号是 ${现.trackingNo}，确认要改成您填的再点一次`), 原单号: 现.trackingNo };
    }
    if (单.method === "叫车" && !单号) return 拒(发货话.要单号);
    const 前 = await 读发前(tx, p.id);
    const 改好 = await 改单(tx, { 动作: "发货", id: 单.id, me, data: { trackingNo: 单号, shippedById: me.id, shippedAt: 现在, ...头.代办 } });
    if (!改好.ok) return 改好;
    await 写并记发前(tx, me, p.id, { 单号: 单.id, 发于: 现在.getTime(), ...前 }, { logisticsStatus: (await 运输中物流状态(tx)).现名, trackingNo: 单号 || 前.原.trackingNo });
    await 记日志(tx, me, p, `点了已发货${头.代话}`);
    return { ok: true as const };
  });
  if (r.ok && !(await 视图中跳过())) {
    // 发运看不到项目：阶段的应收日由系统记
    await 系统写(() => 看全部(() => 重算发货应收(me, p.id)));
    await 给负责人([p.ownerId], p, "发货了，收到后请点已签收", `ship-shipped:${单.id}:${现在.getTime()}`);
  }
  return r.ok ? { ok: true, ...给岗位看(await 当场推进(me, p.id, `shipped:${单.id}`)) } : r;
}
// ---------------------------------------------------------------- 财务放行

/** version = 页面上看到的那一版（states.ts 内容版本）；confirmUnjudged = 系统判不了款齐时财务看过了、确认同意 */
export type 放行表单 = { version?: unknown; confirmUnjudged?: unknown; verdict?: unknown; reason?: unknown; owedAmount?: unknown; owedCurrency?: unknown; promisedDay?: unknown; chasedById?: unknown };

export async function 放行发货(me: 发货操作人, shipmentId: string, x: 放行表单, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 单开头(me, shipmentId);
  if (!头.ok) return 头;
  const { 单, p, org } = 头;
  if (!能办("财务", me, org)) return 拒("只有财务能放行发货");
  const verdict = 字(x?.verdict, 4);
  if (!(放行结论们 as readonly string[]).includes(verdict)) return 拒("选同意、款没到同意先发或不同意");
  const reason = 字(x?.reason, 200);
  if (verdict === "不同意" && !reason) return 拒("不同意要写原因");
  let 欠 = { owedAmount: null as number | null, owedCurrency: null as string | null, promisedPayAt: null as Date | null, chasedById: null as string | null };
  if (verdict === "先发") {
    const n = typeof x.owedAmount === "number" && Number.isFinite(x.owedAmount) ? Math.round(x.owedAmount * 100) / 100 : 0;
    const 日 = 时间(x.promisedDay), 追 = 字(x.chasedById, 40) || p.ownerId;
    if (!(n > 0 && n <= 1e12)) return 拒("写欠多少");
    if (!是币种(x.owedCurrency)) return 拒("币种不认得");
    if (!日) return 拒("写哪天付");
    if (!(await prisma.user.count({ where: { id: 追, active: true } }))) return 拒("追款人不在了，换一位");
    欠 = { owedAmount: n, owedCurrency: x.owedCurrency as string, promisedPayAt: 日, chasedById: 追 };
  }
  if (x.version !== 内容版本(单)) return 拒(发货话.内容改过);
  if (verdict !== "不同意" && 发货停了(p)) return 拒(发货话.停了);
  if (verdict === "同意") {
    const 数 = await 放行摆数(me, p.id);
    if (数?.款齐 === false) return 拒(发货话.款没到);
    if (数?.款齐 !== true && x.confirmUnjudged !== true) return 拒(`系统判不了款齐不齐（${数?.不自动判 ?? "看不到款项"}），看过确认后再同意`);
  }
  const 动作: 发货动作 = verdict === "不同意" ? "不同意" : "放行";
  const 代 = !指定人们("财务", org).includes(me.id);
  const r = await 按单办(me, org, p.id, () => 看全部(() => prisma.$transaction(async (tx) => {
    // 放行前这一刻负责人可能撤回又改过：带着读到的内容一起比
    const { content, method, address, receiverName, receiverPhone, expectedAt, requestedAt } = 单;
    const 改好 = await 改单(tx, { 动作, id: 单.id, me, 见: 单, 条件: { content, method, address, receiverName, receiverPhone, expectedAt, requestedAt }, data: { verdict, verdictById: me.id, verdictAt: 现在, verdictReason: verdict === "不同意" ? reason : null, ...欠, ...(代 ? { adminDoneById: me.id } : {}) } });
    if (!改好.ok) return 改好;
    // 节点用事务里读到的：财务另一位刚退过标记、节点已经退回的，不能还记「放行时已过」
    if (动作 === "放行" && 过了备货(改好.项目)) await 记放行时已过(tx, me, p.id, 单.id, 现在);
    await 记日志(tx, me, p, `发货放行：${verdict}${代 ? "（系统管理员代办）" : ""}`);
    return 改好;
  })));
  if (!r.ok) return r;
  await 放行办结(单.id);
  const key = `ship-verdict:${单.id}:${现在.getTime()}`;
  const 负责边 = await 收件(r.分支.通知.filter((x) => x === "负责人" || x === "追款人"), org, p, 欠.chasedById);
  if (动作 === "不同意") {
    await 给负责人(负责边, p, "的发货财务没同意", key, `原因：${reason}`);
    return { ok: true };
  }
  await 给负责人(负责边, p, verdict === "先发" ? "财务同意先发货，款要追" : "财务同意发货了", key);
  const 岗 = r.分支.通知.filter((x) => x === "生产" || x === "发运"), 岗收 = await 收件(岗, org, p);
  await (单.method === "叫车" ? 给叫车岗位(岗收, p, 岗位键(key), 岗) : 给岗位(岗收, p, "可以发货了，等自提时间", 岗位键(key), 岗));
  return { ok: true, ...(await 当场推进(me, p.id, 单.id)) };
}

export type 批量结果 = { id: string; ok: boolean; error?: string }[];

/** 勾多单一次同意：只放款齐的 */
export async function 批量放行(me: 发货操作人, 单们: readonly { id: string; version: string }[], 现在: Date = new Date()): Promise<批量结果> {
  const 出: 批量结果 = [];
  if (!Array.isArray(单们) || !单们.length || !单们.every((x) => typeof x?.id === "string" && x.id)) return [{ id: "", ok: false, error: "先勾要放行的单" }];
  const 全 = [...new Map(单们.map((x) => [x.id, x.version])).entries()];
  for (const [id, version] of 全.slice(0, 200)) {
    const 单 = await 读单(id);
    if (!单 || (await 放行摆数(me, 单.projectId))?.款齐 !== true) { 出.push({ id, ok: false, error: "款没齐或判不了，单独处理" }); continue; }
    出.push({ id, ...(await 放行发货(me, id, { verdict: "同意", version }, 现在)) });
  }
  return [...出, ...全.slice(200).map(([id]) => ({ id, ok: false, error: 发货话.分批 }))];
}

// ---------------------------------------------------------------- 开通前已发货

/** 老单：一次过生产备货和物流运输，不要备好、放行、单号。负责人点；负责人停用的由系统管理员代点 */
export async function 开通前已发货(me: 发货操作人, projectId: string, 大概日期?: unknown, 现在: Date = new Date()): Promise<结果> {
  if (!财务板块开着()) return 拒(发货话.关着);
  const org = await 读组织();
  const p = await 读项目(projectId);
  if (!p) return 拒(发货话.只负责人);
  const 代 = !是负责人(me, p);
  if (代 && !(org && 是系统管理员(me, org) && !(await prisma.user.count({ where: { id: p.ownerId, active: true } })))) return 拒(发货话.只负责人);
  const 节 = p.node;
  if (p.phase !== "订单" || p.result || !["生产备货", "物流运输"].includes(节) || !(await 老单吗(p.id))) return 拒(发货话.只老单);
  const 日 = 字(大概日期, 10) ? 时间(大概日期) : null;
  const 跑 = () => prisma.$transaction(async (tx) => {
    if (await tx.entShipment.count({ where: { projectId: p.id, status: 走着 } })) return 拒(发货话.在途);
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { preShipped: true } });
    const 值 = { preShipped: true, preShippedDay: 日, preShippedById: me.id, preShippedAt: 现在 };
    if (f?.preShipped) return 拒(发货话.处理过);
    if (f) await tx.entProjectFinance.updateMany({ where: { projectId: p.id, preShipped: false }, data: 值 });
    else await tx.entProjectFinance.create({ data: { projectId: p.id, ...值 } });
    await tx.project.update({ where: { id: p.id }, data: { stockStatus: 已备货的备货状态, logisticsStatus: (await 已签收物流状态(tx)).现名 } });
    await 改项目节点(tx, {
      projectId: p.id, 从: { phase: "订单", node: 节, result: null }, 到: { phase: "订单", node: "安装实施", result: null }, 操作人: me, 另写: {},
      留痕: { userId: me.id, at: 现在, reason: "开通前已发货（历史补录）" }, 不提醒点评人: true,
    });
    await 记备着的货(tx, me, p.id, null);
    await 记推过(tx, me, p.id, "开通前已发货", { phase: "订单", node: 节 }, { phase: "订单", node: "安装实施" });
    await 记日志(tx, me, p, `标了开通前已发货（历史补录）${代 ? "（系统管理员代点）" : ""}`);
    return { ok: true as const };
  });
  return 代 ? 看全部(跑) : 跑();
}

export async function 批量开通前已发货(me: 发货操作人, ids: readonly string[], 现在: Date = new Date(), 大概日期?: unknown): Promise<批量结果> {
  const 出: 批量结果 = [];
  const 全 = [...new Set(ids)];
  // 一单出错（库忙、超时）不带倒整批：这单回没办成，后面的照办
  for (const id of 全.slice(0, 500)) {
    出.push({ id, ...(await 开通前已发货(me, id, 大概日期, 现在).catch((e: unknown) => {
      console.warn("[发货] 批量开通前已发货有一单没办成：", e);
      return 拒("没办成，稍后再点");
    })) });
  }
  return [...出, ...全.slice(500).map((id) => ({ id, ok: false, error: 发货话.分批 }))];
}

/** 财务退回：标记改回否，备货状态和物流状态一起清掉 */
export async function 退回开通前已发货(me: 发货操作人, projectId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  if (!财务板块开着()) return 拒(发货话.关着);
  const org = await 读组织();
  const p = await 读项目(projectId);
  if (!p || !能办("财务", me, org)) return 拒("只有财务能退回");
  const reason = 字(原因, 200);
  if (!reason) return 拒("退回要写原因");
  let 客户: string | null = null;
  const 结清拦 = new Error(发货话.先改回);
  // 看不到项目的财务按单办（公海、删了的单不办）；看得到的照原样
  const 盲 = await 看不到(p.id);
  const 办 = () => prisma.$transaction(async (tx) => {
    if (盲 && !(await tx.project.findFirst({ where: { id: p.id, deletedAt: null, ...项目不在公海 }, select: { id: true } }))) return 拒(看不到项目话);
    const 赢 = await tx.entProjectFinance.updateMany({ where: { projectId: p.id, preShipped: true }, data: { preShipped: false, preShippedBackById: me.id, preShippedBackAt: 现在, preShippedBackReason: reason } });
    if (!赢.count) return 拒(发货话.不能退);
    // 后来走的新单放行了、或真发过货：只撤标记。两样都没有才退节点、清物流；新单备好过的备货状态留着
    if (!(await 看全部(() => 放行依据(tx, p.id))) && !(await 看全部(() => 查真发过(tx, p.id)))) {
      if (结清了(p)) throw 结清拦;
      if (!(await 读备着的货(tx, p.id))) await 写项目货(tx, p.id, { stockStatus: null });
      客户 = await 强退备货(tx, me, p.id);
    }
    await 记日志(tx, me, p, "退回了开通前已发货");
    return { ok: true as const };
  });
  const r = await (盲 ? 按单办(me, org, p.id, () => 看全部(办)) : 按身份写("财务", me, org, 办, [p.id])).catch((e: unknown) => {
    if (e === 结清拦) return 拒(发货话.先改回);
    throw e;
  });
  if (r.ok) await 退完重算(客户);
  if (r.ok) await 给负责人([p.ownerId], p, "的「开通前已发货」财务退回了", `ship-preback:${p.id}:${现在.getTime()}`, `原因：${reason}`);
  return r;
}
