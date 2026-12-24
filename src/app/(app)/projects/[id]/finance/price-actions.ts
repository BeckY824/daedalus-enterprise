"use server";
/** 建议成交价的读、存价、附同意（T-1056）。谁能看能写、比价、留痕都在 lib/project/finance-board/price-db.ts 服务端判 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 读建议价, 存建议价, 附同意, type 同意图 } from "@/lib/project/finance-board/price-db";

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

const 图上限 = 10 * 1024 * 1024;

/** 表单：projectId、moment、amount、currency、reason，图 = 1 到 9 个文件 */
export async function 附同意Action(表单: FormData) {
  try {
    const me = await requireUser();
    const projectId = String(表单.get("projectId") ?? "");
    const 文件们 = 表单.getAll("图").filter((f): f is File => typeof f !== "string");
    // 超张数、超大小的不读进内存，交给 附同意 照样拒
    const 图: 同意图[] = 文件们.length > 9 || 文件们.some((f) => f.size > 图上限)
      ? []
      : await Promise.all(文件们.map(async (f) => ({ name: f.name || "同意截图.png", mime: f.type, 字节: new Uint8Array(await f.arrayBuffer()) })));
    const r = await 附同意(me, projectId, { moment: 表单.get("moment"), amount: Number(表单.get("amount")), currency: 表单.get("currency"), reason: 表单.get("reason"), 图 });
    if (r.ok) revalidatePath(`/projects/${projectId}`);
    return r;
  } catch (e) { return 不在了(e); }
}
