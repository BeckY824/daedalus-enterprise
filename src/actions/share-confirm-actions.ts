"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 同意, 拒绝 } from "@/lib/enterprise/share-confirm";
import { 同意后去处 } from "@/lib/enterprise/share-confirm-after";

/**
 * 共享确认的两个按钮（首页待办、项目页顶部同一份）：同意不用理由，拒绝必须写理由（服务端 拒绝() 再校验一遍）。
 * 身份、能不能处理、只处理一次都在 lib/enterprise/share-confirm.ts 判；这里只认人、刷新页面
 */
export async function 共享确认同意Action(projectId: string, 附言?: string): Promise<{ ok: true; 去?: string } | { ok: false; error: string }> {
  const me = await requireUser();
  const r = await 同意({ id: me.id, name: me.name }, String(projectId ?? ""), undefined, 附言);
  if (r.ok) { revalidatePath("/dashboard"); revalidatePath("/projects"); revalidatePath(`/projects/${String(projectId)}`); }
  if (!r.ok) return r;
  const 去 = await 同意后去处(me, String(projectId)).catch(() => null);
  return 去 ? { ok: true, 去 } : { ok: true };
}

export async function 共享确认拒绝Action(projectId: string, 理由: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireUser();
  const r = await 拒绝({ id: me.id, name: me.name }, String(projectId ?? ""), String(理由 ?? ""));
  if (r.ok) { revalidatePath("/dashboard"); revalidatePath(`/projects/${String(projectId)}`); }
  return r.ok ? { ok: true } : r;
}
