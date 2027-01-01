"use server";
/** 财务待办「老订单提成待定」（T-1488）：翻页和批量选。权限在 packs/finance/lib/board/pending-judge.ts 里判 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 批量判老订单提成, 读老订单提成待定, type 批量结果, type 老订单提成 } from "@/packs/finance/lib/board/pending-judge";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

export async function 读老订单提成待定Action(页: number): Promise<老订单提成 | null> {
  if (包没装("财务")) return null;
  const me = await requireUser();
  return 财务板块开着() ? 读老订单提成待定(me, new Date(), 页) : null;
}

export async function 批量判项目提成待判定(ids: string[], 选: "线下" | "系统算"): Promise<批量结果> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  const me = await requireUser();
  const r = await 批量判老订单提成(me, ids, 选);
  if (r.ok && r.结果.some((x) => x.结果 === "成了" || x.结果 === "没固定")) {
    revalidatePath("/invoicing");
    revalidatePath("/projects");
  }
  return r;
}
