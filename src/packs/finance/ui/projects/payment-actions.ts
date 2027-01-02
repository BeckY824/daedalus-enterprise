"use server";

/**
 * 企业版项目回款的写（2026-10-31，迁移 100）：记一笔、删一笔。项目模式没开、不是企业版：直接拦，一行不写、不记操作记录。
 * 读写和谁能改在 packs/finance/lib/payment-db.ts，这里只管登录、开关、操作记录和刷新
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 金额 } from "@/lib/currency";
import { dayjs } from "@/lib/utils";
import { 记回款 as 记, 删回款 as 删, type 回款提交 } from "@/packs/finance/lib/payment-db";
import { 手填回款汇率 as 手填, 重取回款汇率 as 重取 } from "@/packs/finance/lib/payment-fx-db";
import { 录赢单汇率 as 录赢单, 重取赢单汇率 as 重取赢单 } from "@/packs/finance/lib/order-fx-db";
import { 记自动推进 } from "@/lib/project/auto-advance";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

const 没开 = { ok: false as const, error: 项目模式没开提示 };
const 不是企业版 = { ok: false as const, error: "回款是企业版的功能" };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId: string, customerId?: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

// 按业务时区的日历日（parseDateInput 存的是业务时区零点，toISOString 会差一天）
const 日 = (d: Date) => dayjs(d).format("YYYY-MM-DD");

/** 记一笔回款：时间、币种、金额都必填 */
export async function 记回款(projectId: string, x: 回款提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    const r = await 记(me, projectId, x);
    if (!r.ok) return r;
    await recordAudit({
      user: me, action: "create", entity: "EntProjectPayment", entityId: r.id ?? projectId,
      summary: `项目「${r.name}」记了一笔回款：${日(r.笔.paidAt)} ${金额(r.笔.amount, r.笔.currency)}${r.归 ? `（收${r.归}）` : ""}`,
      detail: { projectId, 回款时间: 日(r.笔.paidAt), 币种: r.笔.currency, 金额: r.笔.amount, ...(r.归 ? { 收哪样: r.归 } : {}) },
    });
    await 记自动推进(me, [{ id: projectId, name: r.name, 到: r.自动推到 ?? [] }]);
    刷新项目(projectId, r.customerId);
    // id：首页 AI 回款卡确认后的「撤销」按它删回这一笔（全页面 AI 写入）
    return { ok: true as const, ...(r.id ? { id: r.id } : {}), ...(r.自动推到?.length ? { 自动推到: r.自动推到 } : {}), ...(r.汇率待补 ? { 汇率待补: true as const } : {}), ...(r.提醒 ? { 提醒: r.提醒 } : {}) };
  } catch (e) { return 不在了(e); }
}

/** 财务（和系统管理员）手填 / 补一笔回款的汇率，原因必填；已确认拒改。操作记录在 lib 里随事务写 */
export async function 手填回款汇率(paymentId: string, rate: number, reason: string, currency?: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    // 企业版 / 开关都在 lib 里的 结算开着 判（新功能走 能力()，不再加 企业版() 调用）
    const r = await 手填(me, paymentId, { rate, reason, currency });
    if (!r.ok) return r;
    刷新项目(r.projectId);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}

/** 重取一笔「汇率待补」回款的汇率（财务 / 系统管理员，未确认的才行）；取不到回 取到: false，界面提示一句 */
export async function 重取回款汇率(paymentId: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 重取(me, paymentId);
    if (!r.ok) return r;
    刷新项目(r.projectId);
    return { ok: true as const, 取到: r.取到, ...("没取到原因" in r && r.没取到原因 ? { 没取到原因: r.没取到原因 } : {}) };
  } catch (e) { return 不在了(e); }
}

/** 财务（和系统管理员）录赢单日汇率并锁定（1217A-191）；服务端再判身份、已锁拒改 */
export async function 录赢单日汇率(projectId: string, currency: string, rate: number, 选项?: { 原因?: string; 看到?: { rate: number | null; day: string }; 确认差大?: boolean }) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 录赢单(me, projectId, currency, rate, new Date(), { 原因: typeof 选项?.原因 === "string" ? 选项.原因 : undefined, 看到: 选项?.看到 && typeof 选项.看到.day === "string" ? { rate: typeof 选项.看到.rate === "number" ? 选项.看到.rate : null, day: 选项.看到.day } : undefined, 确认差大: 选项?.确认差大 === true });
    if (!r.ok) return r.需确认差大 ? { ok: false as const, error: r.error, 需确认差大: true as const } : r;
    刷新项目(r.projectId);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}

/** 重取没取到的赢单日汇率（只有财务 / 系统管理员点）；没取到回 取到: false */
export async function 重取赢单日汇率(projectId: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 重取赢单(me, projectId);
    if (!r.ok) return r;
    刷新项目(projectId);
    return { ok: true as const, 取到: r.取到, ...(r.没取到原因 ? { 没取到原因: r.没取到原因 } : {}) };
  } catch (e) { return 不在了(e); }
}

/** 删一笔回款（记错了删掉重记） */
export async function 删回款(paymentId: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    const r = await 删(me, paymentId);
    if (!r.ok) return r;
    await recordAudit({
      user: me, action: "delete", entity: "EntProjectPayment", entityId: paymentId,
      summary: `项目「${r.name}」删了一笔回款：${日(r.笔.paidAt)} ${金额(r.笔.amount, r.笔.currency)}`,
      detail: { projectId: r.projectId, 回款时间: 日(r.笔.paidAt), 币种: r.笔.currency, 金额: r.笔.amount },
    });
    刷新项目(r.projectId ?? "", r.customerId);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}
