"use server";

/**
 * 项目详情「发票」卡和回款凭证 / 财务确认的写（金额第二刀 B2 单）：建 / 改 / 作废发票，确认 / 撤销确认回款，列 / 删凭证。
 * 谁能做、关着拦、留痕、已确认锁住都在 packs/finance/lib/proof-db.ts（服务端判，不靠界面）；这里只管登录、原因必填、刷新页面。
 * 传凭证走 /api/proof-attachments（要传文件字节，不走 server action）。
 */
import { 读附件 } from "@/lib/pack-read";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { type 看到的钱 } from "@/lib/biz-core/finance-states";
import { 原因填写开着, 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 不在了 } from "@/lib/not-there";
import { 权限组织 } from "@/lib/biz-core/org";
import { 是系统管理员 } from "@/lib/biz-core/permissions";
import { 建发票, 改发票, 作废发票, 确认回款, 撤销回款确认, 退回凭证, 列凭证附件, 删凭证附件, type 凭证挂在 } from "@/packs/finance/lib/proof-db";
import { 记手续费 } from "@/packs/finance/lib/bank-fee-db";
import { 作废要原因话, 撤销要原因话, 退回要原因话, 撤销原因上限 } from "@/lib/project-core/proof-rules";

const prisma = 包库("财务");

function 刷新(projectId: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/invoicing");
}

type 发票提交 = { amount?: number | null; currency?: string; invoiceDate?: string | null; invoiceNo?: string; orderCount?: number | null; invoiceTotal?: number | null; red?: boolean; crossChecked?: string; /** 问过「原票已作废」之后照记 */ redChecked?: boolean; /** 处理开票申请时附的一句 */ 附言?: string; /** 财务板块开着：对上哪张开票申请 */ askId?: string; /** 只有改发票用：改金额的原因、打开表单时看到的旧金额 */ amountReason?: string; prevAmount?: number | null; prevCurrency?: string; prevInvoiceTotal?: number | null };
const 原因of = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, 撤销原因上限) : "");

export async function 建发票Action(projectId: string, x: 发票提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 建发票(me, projectId, x);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const, id: r.id, 提醒: r.提醒 } : r;
  } catch (e) { return 不在了(e); }
}

export async function 改发票Action(invoiceId: string, x: 发票提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 改发票(me, invoiceId, x, true);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const, 提醒: r.提醒 } : r;
  } catch (e) { return 不在了(e); }
}

export async function 作废发票Action(invoiceId: string, 原因: string, 照记?: boolean) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const 因 = 原因of(原因);
    if (!因) return { ok: false as const, error: 作废要原因话 };
    const r = await 作废发票(me, invoiceId, 因, new Date(), true, 照记 === true);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const, ...(r.提醒 ? { 提醒: r.提醒 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}

/** 无凭证选：回款上一个有效凭证都没有时必填，cash（现金，没有凭证）或 later（凭证后补） */
export async function 确认回款Action(paymentId: string, 无凭证选?: string, 看到的?: 看到的钱, 附言?: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 确认回款(me, paymentId, new Date(), 无凭证选, 看到的, 附言);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const, 变了: r.变了 } : r;
  } catch (e) { return 不在了(e); }
}

/** 外币到账的银行手续费；金额 null = 清掉，看到的 = 打开时记着的数 */
export async function 记手续费Action(paymentId: string, 金额: number | null, 看到的: number | null) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 记手续费(me, paymentId, 金额, 看到的);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 撤销回款确认Action(paymentId: string, 原因: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    // 原因填写开着时超长要当场说，不能先截掉
    const 因 = 原因填写开着() ? String(原因 ?? "").trim() : 原因of(原因);
    if (!因) return { ok: false as const, error: 撤销要原因话 };
    const r = await 撤销回款确认(me, paymentId, 因, new Date(), true);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 列一笔回款 / 一张发票的凭证（点开才取）；每个附件带「我能不能删」（能传 且 上传人本人或系统管理员） */
export async function 列凭证Action(挂: 凭证挂在) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    const r = await 列凭证附件(me, 挂);
    if (!r.ok) return r;
    const 传的人 = new Map((await 分段查(r.附件们.map((a) => a.id), (段) => 读附件("财务").attachment.findMany({ where: { id: { in: 段 } }, select: { id: true, userId: true, returnedAt: true, returnReason: true } }))).map((a) => [a.id, a]));
    const 系管 = 是系统管理员(me, await 权限组织());
    return { ok: true as const, 能传: r.能传, 能退回: r.能退回, ...(r.原因门槛 ? { 原因门槛: r.原因门槛 } : {}), 附件们: r.附件们.map((a) => { const 行 = 传的人.get(a.id); return { id: a.id, name: a.name, mime: a.mime, size: a.size, ...("sha256" in a ? { sha256: a.sha256 } : {}), 删得了: r.能删 && !行?.returnedAt && (系管 || 行?.userId === me.id), 已退回: !!行?.returnedAt, 退回原因: 行?.returnReason ?? null }; }) };
  } catch (e) { return 不在了(e); }
}

/** 退回一个回款凭证：必写原因，通知上传人重传 */
export async function 退回凭证Action(attachmentId: string, 原因: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const 因 = 原因of(原因);
    if (!因) return { ok: false as const, error: 退回要原因话 };
    const r = await 退回凭证(me, attachmentId, 因);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 删凭证Action(attachmentId: string, projectId: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 删凭证附件(me, attachmentId);
    if (r.ok) 刷新(projectId);
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}
