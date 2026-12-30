"use server";

/** 改验收日期（T-1157）：只认人、调库、刷新。谁能改、日期、重算、留痕在 lib/project/finance-board/accept-day.ts */
import { 包没装 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 改验收日期 } from "@/lib/project/finance-board/accept-day";

export async function 改验收日期Action(projectId: string, 日: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: "项目模式没开：请管理员在「设置 → 业务配置」里打开" };
    const r = await 改验收日期(me, String(projectId ?? ""), String(日 ?? ""));
    if (r.ok) revalidatePath("/projects", "layout");
    return r;
  } catch (e) { return 不在了(e); }
}
