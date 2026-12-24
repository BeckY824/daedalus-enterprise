"use server";
/** 建议成交价的读、存价（T-1056；附同意带图，走 /api/finance/price-agree）。谁能看能写、比价、留痕都在 lib/project/finance-board/price-db.ts 服务端判 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 读建议价, 存建议价 } from "@/lib/project/finance-board/price-db";

export async function 读建议价Action(projectId: string) {
  return 读建议价(await requireUser(), String(projectId ?? ""));
}

export async function 存建议价Action(projectId: string, x: { price: number | null; currency: string; quotedBy: string }) {
  try {
    const r = await 存建议价(await requireUser(), projectId, x);
    if (r.ok) revalidatePath(`/projects/${projectId}`);
    return r;
  } catch (e) { return 不在了(e); }
}
