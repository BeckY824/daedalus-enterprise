"use server";

/** 付款阶段卡的两个动作（T-1056 界面-04）：只认人、调库、刷新。谁能做、合计、原因、留痕在 packs/finance/lib/board/stage-db.ts */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 存付款阶段, 改冲抵, type 阶段输入, type 阶段操作人 } from "@/packs/finance/lib/board/stage-db";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

async function 办(做: (me: 阶段操作人) => ReturnType<typeof 改冲抵>) {
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    const r = await 做(me);
    if (r.ok) revalidatePath("/projects", "layout");
    return r;
  } catch (e) { return 不在了(e); }
}

/** 行们 = 整张表（带已有段的 id），没传回来的旧段作废；版 = 打开编辑时卡上给的，别人改过就拒 */
export async function 存付款阶段Action(projectId: string, 行们: 阶段输入[], 原因?: string, 版?: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  return 办((me) => 存付款阶段(me, String(projectId ?? ""), Array.isArray(行们) ? 行们 : [], { 原因: String(原因 ?? ""), 版: 版 == null ? undefined : String(版) }));
}
/** 传空 = 交回自动冲抵；看到 = 打开框时卡上给的那笔的 见 */
export async function 改冲抵Action(paymentId: string, 分法: { stageId: string; amount: number }[], 看到?: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  return 办((me) => 改冲抵(me, String(paymentId ?? ""), Array.isArray(分法) ? 分法 : [], undefined, 看到 == null ? undefined : String(看到)));
}
