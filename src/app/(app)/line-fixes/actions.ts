"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 分错线页 } from "@/lib/enterprise/line-fix-core";
import { 能报分错线, 提交分错线, 撤回分错线, 同意分错线, 退回分错线, type 可报, type 结果 } from "@/lib/enterprise/line-fix";

/** 分错业务线的四个动作（T-0435）：规矩、日志、通知都在 lib/enterprise/line-fix.ts；这里只取身份、拦切换视角、刷新 */
function 刷新() {
  for (const p of [分错线页, "/customers", "/dashboard", "/projects", "/messages"]) revalidatePath(p);
  revalidatePath("/customers/[id]", "page");
}

/** 列表的转让框打开时问：能不能报、不能报的原因 */
export async function 能报分错线Action(customerId: string): Promise<可报> {
  const me = await requireUser();
  return me.视图由 ? { 能: false } : 能报分错线(me, String(customerId ?? ""));
}

export async function 提交分错线Action(customerId: string, reason: string): Promise<结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLineFix.submit");
    const r = await 提交分错线(me, String(customerId ?? ""), reason, new Date());
    if (r.ok) 刷新();
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 撤回分错线Action(id: string): Promise<结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLineFix.withdraw");
    const r = await 撤回分错线(me, String(id ?? ""), new Date());
    if (r.ok) 刷新();
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 同意分错线Action(id: string, 附言?: string): Promise<结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLineFix.approve");
    const r = await 同意分错线(me, String(id ?? ""), new Date(), 附言);
    刷新();
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 退回分错线Action(id: string, note: string): Promise<结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntLineFix.reject");
    const r = await 退回分错线(me, String(id ?? ""), note, new Date());
    if (r.ok) 刷新();
    return r;
  } catch (e) { return 不在了(e); }
}
