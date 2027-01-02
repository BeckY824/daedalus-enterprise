"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 能用开票列表, 没权限话 } from "@/packs/finance/lib/invoice-list";
import { 勾已开票 } from "@/packs/finance/lib/invoiced";
import { 改可开票金额 } from "@/packs/finance/lib/invoice-adjust";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 不在了 } from "@/lib/not-there";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

/**
 * 财务开票列表里勾 / 取消「已开票」（E-593 一）：只改开票状态、留操作日志（packs/finance/lib/invoiced.ts 勾已开票，全部订单），
 * 不开别的口子。不是财务 / 系统管理员一律拒（403 话）；30 天、身份判断在 勾已开票 里
 */
/** 恢复 = 撤销刚做的取消（原来谁、何时勾的服务端从操作日志取） */
export async function 勾开票列表(projectId: string, 勾: boolean, 恢复 = false) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 能用开票列表(me))) return { ok: false as const, error: 没权限话 };
    const r = await 勾已开票(me, String(projectId ?? ""), 勾 === true, new Date(), true, 恢复 === true);
    if (r.ok && r.变了) revalidatePath("/invoicing");
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 财务手改可开票金额（E-628）：新值空 = 恢复按公式算；原因必填；留操作日志（改前、改后、原因、操作人、时刻）。
 * 身份、范围、已开票不让改都在 packs/finance/lib/invoice-adjust.ts 判
 */
export async function 改开票金额(projectId: string, 新值: number | null, 原因: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 能用开票列表(me))) return { ok: false as const, error: 没权限话 };
    const r = await 改可开票金额(me, String(projectId ?? ""), 新值, 原因);
    if (r.ok && r.变了) revalidatePath("/invoicing");
    return r;
  } catch (e) { return 不在了(e); }
}

/** 导出核对表（T-0575）：全部已成交订单一次导完，不吃页面上的筛选；身份、日志都在 packs/finance/lib/recon-export.ts */
export async function 导出核对表Action() {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  return 导出核对表(await requireUser());
}
