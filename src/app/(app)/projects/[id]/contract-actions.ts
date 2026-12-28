"use server";

/**
 * 项目详情「合同」卡的写（金额第二刀 H 单）：建 / 改 / 作废。谁能写、关着拦、留痕都在 lib/project/contracts-db.ts（服务端判，不靠界面）；
 * 这里只管登录、作废原因必填、保存失败说清原因、刷新页面。
 */
import { 原因填写开着 } from "@/lib/enterprise/reason-text-db";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 建合同, 改合同, 作废合同, type 合同期望 } from "@/lib/project/contracts-db";
import { 作废原因必填话 } from "@/lib/project/contract-card";
import { prisma } from "@/lib/prisma";
import { 确认过的金额 } from "@/lib/contract-ocr/fields";
import { 合同识别开着 } from "@/lib/project/contract-ocr-switch";

function 刷新(projectId: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
}

type 提交 = { contractNo?: string | null; kind?: string; amount?: number; currency?: string };

/** 识别记录 = 合同识别认出的值（只用来记日志）；带了它、或金额按对象交的，金额必须是人确认过的 */
type 识别记录 = { 合同号?: unknown; 币种?: unknown; 总金额?: unknown };
type 建提交 = Omit<提交, "amount" | "currency"> & { amount?: number | { 值: number; 已确认: true }; currency?: string | { 值: string; 已确认: true } };
const 金额没确认话 = "合同金额还没确认，请对着原文确认后再存";
const 币种没确认话 = "币种还没确认，请先选一下币种";

/** 减款是负数：按绝对值过 确认过的金额()，符号照旧 */
function 取确认金额(a: unknown): number | null {
  const o = a as { 值?: unknown; 已确认?: unknown } | null | undefined;
  if (!o || typeof o !== "object" || typeof o.值 !== "number") return null;
  const 数 = 确认过的金额({ 值: Math.abs(o.值), 已确认: o.已确认 });
  return 数 === null ? null : Math.sign(o.值) * 数;
}

export async function 建合同Action(projectId: string, x: 建提交, 识别?: 识别记录, 照记?: string[]) {
  try {
    const me = await requireUser();
    let amount = x?.amount as number | undefined;
    let currency = x?.currency as string | undefined;
    if (识别 || (typeof x?.amount === "object" && x.amount !== null) || (typeof x?.currency === "object" && x.currency !== null)) {
      const 数 = 取确认金额(x?.amount);
      if (数 === null) return { ok: false as const, error: 金额没确认话 };
      amount = 数;
      const 币 = x?.currency as { 值?: unknown; 已确认?: unknown } | null | undefined;
      if (!币 || typeof 币 !== "object" || 币.已确认 !== true || typeof 币.值 !== "string" || !币.值) return { ok: false as const, error: 币种没确认话 };
      currency = 币.值;
    }
    const 交 = { ...x, amount, currency };
    const r = await 建合同(me, projectId, 交, 照记);
    if (r.ok) 刷新(r.projectId);
    // 识别出的值 → 存下的值、谁存的（T-1131，不加列）。记不上不翻已经存好的合同，免得人再点一次录成两份
    if (r.ok && 识别 && 合同识别开着()) {
      const 短 = (v: unknown) => (typeof v === "string" ? v.slice(0, 60) : null);
      const 认出 = { 合同号: 短(识别.合同号), 币种: 短(识别.币种), 总金额: Array.isArray(识别.总金额) ? 识别.总金额.filter((n) => Number.isFinite(n)).slice(0, 20) : [] };
      await prisma.auditLog.create({ data: { userId: me.id, userName: me.name, action: "contract-ocr-save", entity: "Project", entityId: r.projectId, summary: "按合同自动识别录了一份合同（认出的值和存下的值见明细）", detail: JSON.stringify({ 合同: r.id, 认出, 存下: { contractNo: 交.contractNo ?? null, amount: 交.amount ?? null, currency: 交.currency ?? null } }) } })
        .catch((e) => console.error("合同识别日志没记上", e instanceof Error ? e.name : e));
    }
    return r.ok ? { ok: true as const, id: r.id } : r;
  } catch (e) { return 不在了(e); }
}

export async function 改合同Action(contractId: string, x: 提交, 期望: 合同期望) {
  try {
    const me = await requireUser();
    const r = await 改合同(me, contractId, x, 期望);
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 作废合同Action(contractId: string, 原因: string, 期望: 合同期望) {
  try {
    const me = await requireUser();
    const 因 = typeof 原因 === "string" ? 原因.trim() : "";
    if (!因) return { ok: false as const, error: 作废原因必填话 };
    const r = await 作废合同(me, contractId, { 原因: 原因填写开着() ? 因 : 因.slice(0, 200), 期望, 界面: true });
    if (r.ok) 刷新(r.projectId);
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}
