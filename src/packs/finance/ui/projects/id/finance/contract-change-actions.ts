"use server";

/**
 * 改合同的发起、撤回、审（T-1056）。权限都在 packs/finance/lib/board/contract-change-db.ts 里判。
 * 传签好件不在这里：server action 请求体上限 1MB，走 /api/finance/contract-change（上限和附件一样）。
 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 发起变更, 撤回变更, 审变更, type 发起提交 } from "@/packs/finance/lib/board/contract-change-db";
import type { 变更状态 } from "@/lib/biz-core/finance-states";

function 刷新(projectId: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
}

export async function 发起变更Action(projectId: string, x: 发起提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await 发起变更(await requireUser(), projectId, x);
    if (r.ok) 刷新(projectId);
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 撤回变更Action(projectId: string, changeId: string, 看到的: 变更状态) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await 撤回变更(await requireUser(), changeId, 看到的);
    if (r.ok) 刷新(projectId);
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 审变更Action(projectId: string, changeId: string, x: { 同意: boolean; 原因?: string; 附言?: string; 看到的: 变更状态; 看到的钱?: { 金额?: number | null; 币种?: string | null } }) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await 审变更(await requireUser(), changeId, x);
    if (r.ok) 刷新(projectId);
    return r;
  } catch (e) { return 不在了(e); }
}
