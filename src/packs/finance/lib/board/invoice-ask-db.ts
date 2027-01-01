/**
 * 开票状态和开票申请（T-1056）。意向在 EntProjectFinance，申请在 EntInvoiceRequest，抬头和付款方记在客户下。
 * 负责人改意向、提申请、撤回；财务改意向、退回；录发票时对上申请（proof-db 建发票）→ 已开，发票作废 → 回到待开。税点只记下来，不进提成。
 * 总开关关着：一次不查、一次不写。通知不带金额。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读项目 as 读项目表, 读人员 } from "@/lib/pack-read";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 到卡, 发票卡落点, 开票申请落点 } from "@/lib/project/proof-card";
import { 包库带原始, type 包库型 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 是币种 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 认回打码名, type 名字读 } from "@/lib/enterprise/name-restore";
import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";
import { notify } from "@/lib/enterprise/notify";
import { 附言尾 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 分段查 } from "@/lib/sql-chunk";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 还能开of } from "@/packs/finance/lib/board/invoice-room";
import { 按身份写, 按单办, 接拒 } from "@/packs/finance/lib/board/write";
import { 应收of, 算一份, 分, 填了合同金额, type 币额, type 到账 } from "@/packs/finance/lib/board/money";
import { 能核取消 } from "@/packs/finance/lib/board/cancel-pending";
import { 开票意向们, 订单取消了, type 开票意向, type 开票申请状态 } from "@/lib/project/finance-board/states";
import { 开票办结, 退回开票办结 } from "@/packs/finance/lib/board/notice-settle-finance";
import { 停用话, 发项目通知 } from "@/packs/finance/lib/board/owner-notify";
import { 告诉收到过的人 } from "@/packs/finance/lib/board/told-correction";
import { 外贸项目 } from "@/lib/project/foreign-line";
import { 丢了 } from "@/packs/finance/lib/board/change-guard";
import { 丢单留了钱 } from "@/packs/finance/lib/board/change-lost";

const prisma = 包库带原始("财务");

export const 不能改意向话 = "只有项目负责人和财务能改要不要开票";
export const 只负责人话 = "只有项目负责人能提、撤回开票申请";
export const 只财务话 = "只有财务能退回开票申请";
export const 只要票话 = "这一单还没标「要票」，先改开票状态再申请";
export const 已有在途话 = "这一单已经有一张在途的开票申请，要改先撤回";
export const 先撤回话 = "有一张在途的开票申请，先撤回，再改开票状态";
export const 处理过话 = (状态?: string | null) => `这张开票申请${状态 === "已开" ? "已经开过票了" : 状态 === "已退回" ? "已经被退回了" : 状态 === "已撤回" ? "已经撤回了" : "已经处理过了"}，刷新看看`;
const 现在处理过话 = async (db: Pick<包库型<"财务">, "entInvoiceRequest">, id: string) => 处理过话((await db.entInvoiceRequest.findUnique({ where: { id }, select: { status: true } }))?.status);
export const 取消先别开话 = "订单已取消，先别开";
export const 已有新申请话 = "这一单已有新申请在途，原来那张申请不退回待开";
export const 丢单不开话 = "项目已经丢单，不能申请开票";
export const 丢单不退回话 = "项目已经丢单，原来那张开票申请不退回待开";
export const 不要票了话 = "这一单现在不是「要票」，原来那张开票申请不退回待开";

type 结果 = { ok: true } | { ok: false; error: string };
const 拒 = (error: string): { ok: false; error: string } => ({ ok: false, error });
type 操作人 = 谁 & { name: string };
type 项目 = { id: string; name: string; ownerId: string; pooledAt: Date | null; customerId: string };

const 是负责人 = (me: 谁, p: 项目) => p.ownerId === me.id && !p.pooledAt;
const 读项目 = (projectId: unknown) =>
  看全部(() => 读项目表("财务").project.findFirst({ where: { id: String(projectId ?? ""), deletedAt: null }, select: { id: true, name: true, ownerId: true, pooledAt: true, customerId: true } }));

/** 关着返回拒绝话；财务（含系统管理员）的写走 按身份写，负责人走平时的写权限 */
async function 开头(me: 操作人, projectId: unknown) {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const org = await 读组织();
  const p = await 读项目(projectId);
  const 财务 = 能办("财务", me, org);
  if (!p || (!财务 && !是负责人(me, p))) return 拒(不能改意向话);
  const 写 = <T,>(fn: () => Promise<T>) => (财务 ? 按身份写("财务", me, org, fn, [p.id]) : fn());
  return { p, org, 财务, 写 };
}

const 记日志 = (tx: Pick<包库型<"财务">, "auditLog">, me: 操作人, p: { id: string; name: string }, action: string, 摘要: string) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, summary: `${摘要}（${p.name}）` });

export async function 存开票意向(me: 操作人, projectId: string, 意向: unknown, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  if (!开票意向们.includes(意向 as 开票意向)) return 拒("选要票、不要票或还没定");
  const v = 意向 as 开票意向, { p } = 头;
  return 头.写(() => prisma.$transaction(async (tx) => {
    const 旧 = (await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { invoiceWish: true } }))?.invoiceWish ?? "还没定";
    if (旧 === v) return { ok: true as const };
    if (v !== "要票" && (await tx.entInvoiceRequest.count({ where: { projectId: p.id, status: "待开" } }))) return 拒(先撤回话);
    const 值 = { invoiceWish: v, invoiceWishById: me.id, invoiceWishAt: 现在 };
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, ...值 }, update: 值 });
    await 记日志(tx, me, p, "invoice-wish", `开票状态由「${旧}」改为「${v}」`);
    return { ok: true as const };
  }));
}

export type 申请表单 = { title?: unknown; taxNo?: unknown; billingInfo?: unknown; invoiceKind?: unknown; taxRate?: unknown; amount?: unknown; currency?: unknown; note?: unknown; payerName?: unknown };

const 字 = (v: unknown, 长: number): string => (typeof v === "string" ? v.trim().slice(0, 长) : "");

function 规整申请(x: 申请表单) {
  const title = 字(x?.title, 100), taxNo = 字(x?.taxNo, 40) || null, billingInfo = 字(x?.billingInfo, 300) || null;
  if (!title) return 拒("开票抬头要填");
  if (x.invoiceKind !== "专票" && x.invoiceKind !== "普票") return 拒("选专票还是普票");
  if (x.invoiceKind === "专票" && !taxNo) return 拒("开专票要填税号");
  const 率 = x.taxRate;
  if (率 != null && !(typeof 率 === "number" && 率 >= 0 && 率 < 100)) return 拒("税点填 0 到 100 之间的数");
  const amount = typeof x.amount === "number" && Number.isFinite(x.amount) ? Math.round(x.amount * 100) / 100 : 0;
  if (!(amount > 0 && amount <= 1e12)) return 拒("开票金额要大于 0");
  if (!是币种(x.currency)) return 拒("币种不认得");
  return { ok: true as const, 值: { title, taxNo, billingInfo, invoiceKind: x.invoiceKind, taxRate: (率 ?? null) as number | null, amount, currency: x.currency as string, note: 字(x.note, 500) || null }, 付款方: 字(x.payerName, 100) };
}

async function 记客户资料(tx: 包库型<"财务">, me: 操作人, customerId: string, kind: "抬头" | "付款方", name: string, 补: Record<string, unknown>, 现在: Date) {
  const 有 = await tx.entCustomerBilling.findFirst({ where: { customerId, kind, name }, select: { id: true } });
  if (有) await tx.entCustomerBilling.update({ where: { id: 有.id }, data: { ...补, lastUsedAt: 现在 } });
  else await tx.entCustomerBilling.create({ data: { customerId, kind, name, ...补, createdById: me.id, createdAt: 现在, lastUsedAt: 现在 } });
}

export async function 提开票申请(me: 操作人, projectId: string, x: 申请表单, 现在: Date = new Date()): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  const { p, org } = 头;
  if (!是负责人(me, p)) return 拒(只负责人话);
  const 判 = 规整申请(x);
  if (!判.ok) return 判;
  const 资料 = await 看全部(() => prisma.entCustomerBilling.findMany({ where: { customerId: p.customerId }, select: { name: true } }));
  const 认 = await 看全部(() => 认回打码名(prisma as unknown as 名字读, p.customerId, 资料.map((x) => x.name), [判.值.title, 判.付款方]));
  if (!认.ok) return 认;
  const [title, 付款方] = 认.值, 值 = { ...判.值, title };
  const r = await 头.写(() => prisma.$transaction(async (tx) => {
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { invoiceWish: true, cancelStatus: true, cancelKeepAmount: true } });
    const 项 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: p.id }, select: { result: true } });
    if (项 && 丢了(项) && !丢单留了钱(f)) return 拒(丢单不开话);
    if (f?.invoiceWish !== "要票") return 拒(只要票话);
    if (await tx.entInvoiceRequest.count({ where: { projectId: p.id, status: "待开" } })) return 拒(已有在途话);
    const 单 = await tx.entInvoiceRequest.create({ data: { projectId: p.id, ...值, payerName: 付款方 || null, byUserId: me.id, createdAt: 现在 } });
    await 记客户资料(tx, me, p.customerId, "抬头", 值.title, { taxNo: 值.taxNo, billingInfo: 值.billingInfo, invoiceKind: 值.invoiceKind, taxRate: 值.taxRate }, 现在);
    if (付款方) await 记客户资料(tx, me, p.customerId, "付款方", 付款方, {}, 现在);
    await 记日志(tx, me, p, "invoice-ask", "提了开票申请");
    return { ok: true as const, id: 单.id };
  })).catch((e: unknown) => {
    // 两边同时提，都数到 0：库里的唯一索引只放进一张
    if ((e as { code?: string } | null)?.code === "P2002" || /UNIQUE constraint failed/i.test(e instanceof Error ? e.message : "")) return 拒(已有在途话);
    throw e;
  });
  if (r.ok) {
    await 退回开票办结(p.id);
    // 进得了财务页的直达开票页签，进不了的照旧去项目页
    const n = { kind: "财务待办", title: `项目「${p.name}」有一张开票申请`, key: `invoice-ask:${r.id}` };
    try {
      const 收 = (await 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), p.id, 现在)).filter((u) => u !== me.id);
      for (const 组 of 按财务页分(org, 收, `/projects/${p.id}`, "开票", `开票:${r.id}`)) {
        await 发(async () => 组.人们, { ...n, link: 组.link, body: 组.直达 ? "请到财务页开票。" : "请到项目页查看后开票。" });
      }
    } catch (e) { console.warn("[开票申请] 通知没发出：", e); }
  }
  return r;
}

async function 发(收: () => Promise<string[]>, n: Parameters<typeof notify>[1]) {
  try { await notify(await 收(), n); } catch (e) { console.warn("[开票申请] 通知没发出：", e); }
}

const 读申请 = (id: unknown) => 看全部(() => prisma.entInvoiceRequest.findUnique({ where: { id: String(id ?? "") }, select: { id: true, projectId: true, byUserId: true } }));

export async function 撤回开票申请(me: 操作人, requestId: string): Promise<结果> {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const 单 = await 读申请(requestId);
  const 头 = await 开头(me, 单?.projectId);
  if ("ok" in 头 || !单) return 拒(只负责人话);
  const { p } = 头;
  if (!是负责人(me, p)) return 拒(只负责人话);
  const r = await 头.写(() => prisma.$transaction(async (tx) => {
    const 赢 = await tx.entInvoiceRequest.updateMany({ where: { id: 单.id, projectId: p.id, status: "待开" }, data: { status: "已撤回" } });
    if (!赢.count) return 拒(await 现在处理过话(tx, 单.id));
    await 记日志(tx, me, p, "invoice-ask-withdraw", "撤回了开票申请");
    return { ok: true as const };
  }));
  if (r.ok) await 开票办结(单.id);
  return r;
}

export async function 退回开票申请(me: 操作人, requestId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const 单 = await 读申请(requestId);
  const 头 = await 开头(me, 单?.projectId);
  if ("ok" in 头 || !单 || !头.财务) return 拒(只财务话);
  const { p } = 头;
  const reason = 字(原因, 200);
  if (!reason) return 拒("退回要写原因");
  // 待办里列给财务的单（项目号按申请编号从库里认的）：看不到项目也能退；公海里的照旧
  const 写 = <T,>(fn: () => Promise<T>) => (p.pooledAt ? 头.写(fn) : 按单办(me, 头.org, p.id, () => 看全部(fn))).catch(接拒);
  const r = await 写(() => prisma.$transaction(async (tx) => {
    const 赢 = await tx.entInvoiceRequest.updateMany({ where: { id: 单.id, projectId: p.id, status: "待开" }, data: { status: "已退回", returnReason: reason, handledById: me.id, handledAt: 现在 } });
    if (!赢.count) return 拒(await 现在处理过话(tx, 单.id));
    await 记日志(tx, me, p, "invoice-ask-return", "退回了开票申请");
    return { ok: true as const };
  }));
  if (r.ok) {
    await 开票办结(单.id);
    const 主在职 = !p.ownerId || !!(await 读人员("财务").user.findUnique({ where: { id: p.ownerId }, select: { active: true } }))?.active;
    await 发项目通知(p, [单.byUserId, p.ownerId], { kind: "财务待办", title: `项目「${p.name}」的开票申请被退回`, body: 主在职 ? `原因：${reason}` : `原因：${reason}\n负责人已停用，要由上级先把项目转给在职同事，接手的人改好重提`, link: 到卡(p.id, 开票申请落点), key: `invoice-ask-return:${单.id}` });
  }
  return r;
}

// ---------------------------------------------------------------- 和发票的对应（proof-db 在它的事务里调）

type 事务 = 包库型<"财务">;

/** 录发票前核：申请还在待开、是这一单的。回拒绝话，null = 能对 */
export async function 对申请话(tx: 事务, askId: string, projectId: string): Promise<string | null> {
  return (await tx.entInvoiceRequest.count({ where: { id: askId, projectId, status: "待开" } })) ? null : 现在处理过话(tx, askId);
}

/** 发票录成了：申请变已开，票种、税点抄到发票上。要在财务写段里调 */
export async function 对上申请(tx: 事务, askId: string, projectId: string, invoiceId: string, byId: string, 现在: Date) {
  const 单 = await tx.entInvoiceRequest.findUnique({ where: { id: askId }, select: { invoiceKind: true, taxRate: true } });
  const 赢 = await tx.entInvoiceRequest.updateMany({ where: { id: askId, projectId, status: "待开" }, data: { status: "已开", invoiceId, handledById: byId, handledAt: 现在 } });
  if (!单 || !赢.count) throw new Error(await 现在处理过话(tx, askId));
  await tx.entProjectInvoice.update({ where: { id: invoiceId }, data: { invoiceKind: 单.invoiceKind, taxRate: 单.taxRate } });
}

/** 发票作废：对着它的申请回到待开；这一单已改成不要票、已丢单（没留下钱）、或已有在途的就不退（在途只有一张），回给财务看的话。调用方判过总开关 */
export async function 退回待开(tx: 事务, projectId: string, invoiceId: string, 回来了: string[] = []): Promise<string | null> {
  const 单们 = await tx.entInvoiceRequest.findMany({ where: { invoiceId, status: "已开" }, select: { id: true, projectId: true } });
  if (!单们.length) return null;
  const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { invoiceWish: true, cancelStatus: true, cancelKeepAmount: true } });
  if (f?.invoiceWish !== "要票") return 不要票了话;
  const 项 = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { result: true } });
  if (项 && 丢了(项) && !丢单留了钱(f)) return 丢单不退回话; // 丢了的单不再催财务开（T-1411）
  if (await tx.entInvoiceRequest.count({ where: { projectId, status: "待开" } })) return 已有新申请话;
  回来了.push(...单们.filter((x) => x.projectId === projectId).map((x) => x.id));
  await tx.entInvoiceRequest.updateMany({ where: { projectId, invoiceId, status: "已开" }, data: { status: "待开", invoiceId: null, handledById: null, handledAt: null } });
  return null;
}

export async function 通知开好了(askId: string, 附言 = "") {
  await 开票办结(askId); // 走到这里 = 票开好了，开票待办办结
  const 单 = await 看全部(() => prisma.entInvoiceRequest.findUnique({ where: { id: askId }, select: { byUserId: true, invoiceId: true, project: { select: { id: true, name: true, ownerId: true } } } }));
  if (!单) return;
  // 停用了的申请人不发；他就是现负责人时留着，发项目通知 会改发他的上级
  const 提的人 = 单.byUserId === 单.project.ownerId || !(await 停用话(单.byUserId)) ? 单.byUserId : null;
  await 发项目通知(单.project, [提的人, 单.project.ownerId], { kind: "财务待办", title: `项目「${单.project.name}」的发票开好了`, body: `请到项目页查看。${附言尾(通知文字打码(附言))}`, link: 到卡(单.project.id, 发票卡落点), key: `invoice-ask-done:${单.invoiceId}` });
}

/** 告诉过「开好了」的那张又被作废了：再告诉一声（T-1543）。分给几单的每单各说各的 */
export async function 通知票作废了(byId: string, 们: readonly { id: string; projectId: string; 名: string; 原因: string }[]): Promise<void> {
  for (const x of 们) {
    await 告诉收到过的人(`invoice-ask-done:${x.id}`, x.projectId, byId, { kind: "财务待办", title: `项目「${x.名}」的发票作废了`, body: `原因：${x.原因}。之前说开好了的那张不能再用，请到项目页查看。`, link: 到卡(x.projectId, 发票卡落点), key: `invoice-voided:${x.id}` });
  }
}

// ---------------------------------------------------------------- 卡片

export type 申请条 = {
  id: string; status: 开票申请状态; title: string; taxNo: string | null; billingInfo: string | null; invoiceKind: string; taxRate: number | null;
  amount: number; currency: string; note: string | null; payerName: string | null; returnReason: string | null; createdAt: string;
  /** 已开的那张发票作废了、又没能退回待开 */
  票已作废: boolean;
  /** 只有待开的有：超过合同金额 / 超过到账金额。只提醒 */
  提醒: string[];
};
export type 开票卡数据 = {
  意向: 开票意向; 能改意向: boolean; 能提: boolean; 能撤: boolean; 能退: boolean; 没合同: boolean; 默认币: string;
  /** 只给能提申请的负责人（T-1390）：合同还能开多少；没填合同金额 = null */
  还能开?: { 数: number; 币种: string } | null;
  /** 外贸项目：卡上写一句以 PI 为准 */
  外贸?: boolean;
  /** 订单取消了、有没作废的票、取消还没核且要财务核（T-1880） */
  取消后看票?: true;
  抬头们: { name: string; taxNo: string | null; billingInfo: string | null; invoiceKind: string | null; taxRate: number | null }[];
  付款方们: string[];
  申请们: 申请条[];
};

/** 关着、项目没了、既不是负责人也不是财务 = null */
export async function 读开票卡(me: 谁, projectId: string): Promise<开票卡数据 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const p = await 读项目(projectId);
  const 财务 = 能办("财务", me, org);
  if (!p || (!财务 && !是负责人(me, p))) return null;
  return 看全部(async () => {
    const [f, 项, 合同们, 单们, 资料, 票, 收] = await Promise.all([
      prisma.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { invoiceWish: true, cancelStatus: true, cancelKeepAmount: true, platformOrder: true } }),
      读项目表("财务").project.findUnique({ where: { id: p.id }, select: { result: true, exceptionCategoryId: true, currency: true, ...合同格列 } }),
      事务里读("财务", "金额", prisma).entProjectContract.findMany({ where: { projectId: p.id, status: "生效", amount: { not: 0 } }, select: { amount: true, currency: true } }),
      prisma.entInvoiceRequest.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      prisma.entCustomerBilling.findMany({ where: { customerId: p.customerId }, orderBy: [{ lastUsedAt: "desc" }] }),
      prisma.entProjectInvoice.findMany({ where: { projectId: p.id, voidedAt: null }, select: { id: true, amount: true, currency: true } }),
      prisma.entProjectPayment.findMany({ where: { projectId: p.id, confirmedAt: { not: null } }, select: { amount: true, currency: true } }),
    ]);
    const 币 = 合同格币种(项!), 格 = 取项目合同金额(项!).数;
    const 应 = 应收of({
      合同们: 合同们.flatMap((c) => (c.amount == null ? [] : [{ 金额分: 分(c.amount), 币种: c.currency }])),
      项目合同金额: 填了合同金额(格) ? { 金额分: 分(格), 币种: 币 } : null,
    }).行们;
    const 记 = (id: string, 币种: string, 元数: number): 到账 => ({ id, 币种, 金额分: 分(元数), 汇率: null, 已确认: true, 时刻: 0 });
    const 开了 = 票.flatMap((i) => (i.amount == null ? [] : [记(i.id, i.currency, i.amount)]));
    const 收了: 币额[] = 收.map((x) => ({ 币种: x.currency, 分: 分(x.amount) }));
    // 已开的加上这张，有没有超过上限（只比同一币种）
    const 超 = (上限: readonly 币额[], 单: { id: string; currency: string; amount: number }) =>
      算一份({ 应收: 上限, 到账们: [...开了, 记(单.id, 单.currency, 单.amount)], 退款们: [], 赢单汇率: {} }).按币.some((r) => r.币种 === 单.currency && r.预收 > 0);
    const 意向 = (f?.invoiceWish ?? "还没定") as 开票意向;
    const 在途 = 单们.some((x) => x.status === "待开");
    const 名们 = new Set<string>();
    // 合并客户后同名可能有两行，读时去重
    const 去重 = 资料.filter((x) => { const k = `${x.kind}\n${x.name}`; if (名们.has(k)) return false; 名们.add(k); return true; });
    return {
      意向, 能改意向: true, 能提: 是负责人(me, p) && 意向 === "要票" && !在途 && !(丢了(项!) && !丢单留了钱(f)), 能撤: 是负责人(me, p), 能退: 财务,
      ...(订单取消了(项!) && 票.length && (f?.platformOrder ? f.cancelStatus !== "已核" : await 能核取消(p.id)) ? { 取消后看票: true as const } : {}),
      没合同: 应 === null, 默认币: 币, 外贸: await 外贸项目(prisma, p.id),
      还能开: 是负责人(me, p) ? await 还能开of(p.id, 单们) : null,
      抬头们: 去重.filter((x) => x.kind === "抬头").map((x) => ({ name: x.name, taxNo: x.taxNo, billingInfo: x.billingInfo, invoiceKind: x.invoiceKind, taxRate: x.taxRate })),
      付款方们: 去重.filter((x) => x.kind === "付款方").map((x) => x.name),
      申请们: 单们.map((x) => ({
        id: x.id, status: x.status as 开票申请状态, title: x.title, taxNo: x.taxNo, billingInfo: x.billingInfo, invoiceKind: x.invoiceKind, taxRate: x.taxRate,
        amount: x.amount, currency: x.currency, note: x.note, payerName: x.payerName, returnReason: x.returnReason, createdAt: x.createdAt.toISOString(),
        票已作废: x.status === "已开" && !!x.invoiceId && !票.some((i) => i.id === x.invoiceId),
        提醒: x.status !== "待开" ? [] : [...(订单取消了(项!) ? [取消先别开话] : []), ...(应 && 超(应, x) ? ["超过合同金额"] : []), ...(超(收了, x) ? ["超过到账金额"] : [])],
      })),
    };
  });
}

// ---------------------------------------------------------------- 财务的处理列表

export type 待开行 = {
  id: string; projectId: string; 客户: string; 项目: string; title: string; taxNo: string | null; amount: number; currency: string; invoiceKind: string; taxRate: number | null;
  payerName: string | null; note: string | null; 申请人: string | null; createdAt: string; 提示: string | null;
};

/** 所有在途申请，等得久的在前。关着、不是财务 = null */
export async function 读待开申请们(me: 谁): Promise<待开行[] | null> {
  if (!财务板块开着() || !能办("财务", me, await 读组织())) return null;
  return 看全部(async () => {
    const 单们 = await prisma.entInvoiceRequest.findMany({
      where: { status: "待开", project: { deletedAt: null } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: { project: { select: { name: true, result: true, exceptionCategoryId: true, customer: { select: 显名列 } } } },
    });
    const [人们, 已开们] = await Promise.all([
      分段查(单们.map((x) => x.byUserId), (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
      分段查(单们.map((x) => x.projectId), (段) => prisma.entInvoiceRequest.findMany({ where: { projectId: { in: 段 }, status: "已开", invoiceId: { not: null } }, select: { projectId: true, invoiceId: true } })),
    ]);
    const 废票 = await 分段查(已开们.map((x) => x.invoiceId!), (段) => prisma.entProjectInvoice.findMany({ where: { id: { in: 段 }, voidedAt: { not: null } }, select: { id: true, voidedAt: true } }));
    const 名 = new Map(人们.map((u) => [u.id, u.name]));
    // 这张在途的时候，原来那张票被作废了
    const 撞上 = (单: { projectId: string; createdAt: Date }) =>
      已开们.some((o) => o.projectId === 单.projectId && 废票.some((i) => i.id === o.invoiceId && i.voidedAt! >= 单.createdAt));
    return 单们.map((x) => ({
      id: x.id, projectId: x.projectId, 客户: 客户显名(x.project.customer), 项目: x.project.name, title: x.title, taxNo: x.taxNo, amount: x.amount, currency: x.currency,
      invoiceKind: x.invoiceKind, taxRate: x.taxRate, payerName: x.payerName, note: x.note, 申请人: 名.get(x.byUserId) ?? null, createdAt: x.createdAt.toISOString(),
      提示: [订单取消了(x.project) ? 取消先别开话 : null, 撞上(x) ? 已有新申请话 : null].filter(Boolean).join("；") || null,
    }));
  });
}
