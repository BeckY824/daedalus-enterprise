"use server";

/** 新加的那份多收了，财务把它转抵原来的（退走「登记退款」）。规矩和日志在 lib/project/finance-board/stage-view-db.ts */
import { 包没装 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 转抵多收 as 转 } from "@/lib/project/finance-board/stage-view-db";

async function 办(做: typeof 转, projectId: string, 币种: string) {
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: "项目模式没开：请管理员在「设置 → 业务配置」里打开" };
    const r = await 做(me, projectId, 币种);
    if (!r.ok) return r;
    revalidatePath("/projects");
    revalidatePath(`/projects/${projectId}`);
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}

export async function 转抵多收(projectId: string, 币种: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; return 办(转, projectId, 币种); }
