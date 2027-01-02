"use server";

/** 改验收日期（T-1157）：只认人、调库、刷新。谁能改、日期、重算、留痕在 packs/finance/lib/board/accept-day.ts */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 改验收日期 } from "@/packs/finance/lib/board/accept-day";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

export async function 改验收日期Action(projectId: string, 日: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    const r = await 改验收日期(me, String(projectId ?? ""), String(日 ?? ""));
    if (r.ok) revalidatePath("/projects", "layout");
    return r;
  } catch (e) { return 不在了(e); }
}
