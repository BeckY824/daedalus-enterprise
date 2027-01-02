"use server";

/** 退款单的登记、退回、撤回、确认、作废、撤销确认，和普通单取消确认。规矩和日志在 lib/project/finance-board/ 的 refund-db、refund-new、cancel-db */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { type 看到的钱 } from "@/lib/biz-core/finance-states";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 看不到项目话, 不能办话 } from "@/packs/finance/lib/board/write";
import { 确认退款 as 确认, 作废退款单 as 作废, 撤销退款确认 as 撤销, type 退款操作人 } from "@/packs/finance/lib/board/refund-db";
import { 发起退款 as 发起, 退回退款 as 退回, 撤回退款 as 撤回, type 退款申请 } from "@/packs/finance/lib/board/refund-new";
import { 确认取消 as 核取消, 改留下金额 as 改留下, type 取消入参 } from "@/packs/finance/lib/board/cancel-db";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

async function 办(做: (me: 退款操作人) => ReturnType<typeof 确认>) {
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    const r = await 做(me);
    if (!r.ok) return r;
    revalidatePath("/projects");
    revalidatePath("/invoicing");
    revalidatePath(`/projects/${r.projectId}`);
    return { ok: true as const };
  } catch (e) {
    // 按身份写 / 按单办 抛的是普通错误，原话回给页面
    if (e instanceof Error && (e.message === 看不到项目话 || e.message === 不能办话)) return { ok: false as const, error: e.message };
    return 不在了(e);
  }
}

export async function 确认退款(refundId: string, 看到的?: 看到的钱, 附言?: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 确认(me, refundId, new Date(), 看到的, 附言)); }
export async function 作废退款单(refundId: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 作废(me, refundId, 原因)); }
export async function 撤销退款确认(refundId: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 撤销(me, refundId, 原因)); }
export async function 发起退款Action(projectId: string, x: 退款申请) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 发起(me, projectId, x)); }
export async function 退回退款Action(refundId: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 退回(me, refundId, 原因)); }
export async function 撤回退款Action(refundId: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 撤回(me, refundId)); }
export async function 确认取消Action(projectId: string, x: 取消入参) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 核取消(me, projectId, x)); }
export async function 改留下金额Action(projectId: string, x: 取消入参) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 办((me) => 改留下(me, projectId, x)); }
