"use server";

/** 老单回款改归属（收原来的 / 收新加的）。规矩和日志在 lib/project/finance-board/pay-part-db.ts */
import { 包没装 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 改回款归属 as 改 } from "@/lib/project/finance-board/pay-part-db";

export async function 改回款归属(paymentId: string, 改成: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: "项目模式没开：请管理员在「设置 → 业务配置」里打开" };
    const r = await 改(me, paymentId, 改成);
    if (!r.ok) return r;
    revalidatePath("/projects");
    revalidatePath(`/projects/${r.projectId}`);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}
