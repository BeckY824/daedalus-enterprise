"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 能用开票列表, 没权限话 } from "@/lib/project/invoice-list";
import { 勾已开票 } from "@/lib/project/invoiced";
import { 不在了 } from "@/lib/not-there";

/**
 * 财务开票列表里勾 / 取消「已开票」（E-593 一）：只改开票状态、留操作日志（lib/project/invoiced.ts 勾已开票，全部订单），
 * 不开别的口子。不是财务 / 系统管理员一律拒（403 话）；30 天、身份判断在 勾已开票 里
 */
export async function 勾开票列表(projectId: string, 勾: boolean) {
  try {
    const me = await requireUser();
    if (!(await 能用开票列表(me))) return { ok: false as const, error: 没权限话 };
    const r = await 勾已开票(me, String(projectId ?? ""), 勾 === true, new Date(), true);
    if (r.ok && r.变了) revalidatePath("/invoicing");
    return r;
  } catch (e) { return 不在了(e); }
}
