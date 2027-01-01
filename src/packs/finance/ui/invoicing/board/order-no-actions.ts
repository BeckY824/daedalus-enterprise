"use server";
/** 财务页总览里就地填销售订单号（T-1056）。谁能填在 packs/finance/lib/board/order-no.ts 服务端判 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 存销售订单号 } from "@/packs/finance/lib/board/order-no";

export async function 存销售订单号Action(projectId: string, salesOrderNo: string, 看到的?: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await 存销售订单号(await requireUser(), projectId, salesOrderNo, 看到的);
    if (r.ok) revalidatePath("/invoicing");
    return r;
  } catch (e) { return 不在了(e); }
}
