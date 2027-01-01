"use server";
/** 参考底价的读、存价（T-1056；附同意带图，走 /api/finance/price-agree）。谁能看能写、比价、留痕都在 packs/finance/lib/board/price-db.ts 服务端判 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 读建议价, 存建议价, 存比价汇率, type 汇率改 } from "@/packs/finance/lib/board/price-db";
import { 读请财务填, 请财务填 } from "@/packs/finance/lib/board/price-ask";
import { 视图外部拒 } from "@/lib/biz-core/view-as";
import { 没发出去话 } from "@/lib/project/finance-board/price-words";
import { 看不到项目话 } from "@/packs/finance/lib/board/write";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export async function 读建议价Action(projectId: string) {
  if (包没装("财务")) return null;
  return 读建议价(await requireUser(), String(projectId ?? ""));
}

export async function 存建议价Action(projectId: string, x: { price: number | null; currency: string; quotedBy: string; 看到的?: { price: number; currency: string; quotedBy: string } | null }): Promise<{ ok: true } | { ok: false; error: string; 刚填?: { price: number; currency: string; quotedBy: string } | null }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await 存建议价(await requireUser(), projectId, x);
    if (r.ok) revalidatePath(`/projects/${projectId}`);
    return r;
  } catch (e) {
    // 名单里但打不开这个项目的财务：按身份写 抛的是普通错误，原话回给页面
    if (e instanceof Error && e.message === 看不到项目话) return { ok: false as const, error: e.message };
    return 不在了(e);
  }
}

export async function 存比价汇率Action(projectId: string, 改: 汇率改[]) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await 存比价汇率(await requireUser(), projectId, 改);
    if (r.ok) revalidatePath(`/projects/${projectId}`);
    return r;
  } catch (e) {
    if (e instanceof Error && e.message === 看不到项目话) return { ok: false as const, error: e.message };
    return 不在了(e);
  }
}

export async function 读请财务填Action(projectId: string, 币种?: string[]) {
  if (包没装("财务")) return null;
  return 读请财务填(await requireUser(), String(projectId ?? ""), new Date(), 币种);
}

export async function 请财务填Action(projectId: string, 币种?: string[]) {
  if (包没装("财务")) return null;
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  const r = await 请财务填(await requireUser(), String(projectId ?? ""), new Date(), 币种);
  return r === "没发出去" ? { ok: false as const, error: 没发出去话 } : r;
}
