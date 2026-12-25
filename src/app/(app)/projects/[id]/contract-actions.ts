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

function 刷新(projectId: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
}

type 提交 = { contractNo?: string | null; kind?: string; amount?: number; currency?: string };

export async function 建合同Action(projectId: string, x: 提交) {
  try {
    const me = await requireUser();
    const r = await 建合同(me, projectId, x);
    if (r.ok) 刷新(r.projectId);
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
