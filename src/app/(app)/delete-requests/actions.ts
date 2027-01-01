"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 权限组织 } from "@/lib/biz-core/org";
import { 视图写拦 } from "@/lib/biz-core/view-as";
import { 删除申请页, type 删除种类 } from "@/lib/enterprise/delete-request-core";
import { 提交删除申请, 撤回删除申请, 同意删除申请, 拒绝删除申请, type 处理结果 } from "@/lib/flows/delete-request"; import { type 提交结果 } from "@/lib/enterprise/delete-request-core";

/** 删除申请的四个动作（T-1025）：规矩、日志、通知全在 lib/enterprise/delete-request.ts；这里只取身份和组织、拦切换视角、刷新 */
function 刷新(们: readonly { kind: 删除种类; targetId: string }[]) {
  revalidatePath(删除申请页);
  for (const p of ["/customers", "/dashboard", "/contacts", "/projects"]) revalidatePath(p);
  for (const x of 们) revalidatePath(`/${x.kind === "customer" ? "customers" : "projects"}/${x.targetId}`);
}

export async function 申请删除(kind: 删除种类, ids: string[], 原因: string): Promise<提交结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntDeleteRequest.request");
    const r = await 提交删除申请(me, await 权限组织(), kind, ids, 原因, new Date());
    if (r.ok) 刷新(r.成的.map((x) => ({ kind, targetId: x.targetId })));
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 撤回我的删除申请(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const me = await requireUser();
    await 视图写拦("EntDeleteRequest.withdraw");
    const r = await 撤回删除申请(me, id, new Date());
    if (!r.ok) return r;
    刷新([r]);
    return { ok: true };
  } catch (e) { return 不在了(e); }
}

export async function 同意删除(ids: string[], 附言?: string): Promise<处理结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntDeleteRequest.approve");
    const r = await 同意删除申请(me, await 权限组织(), ids, new Date(), 附言);
    刷新(r.ok ? r.成的 : []);
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 拒绝删除(ids: string[], 理由: string): Promise<处理结果> {
  try {
    const me = await requireUser();
    await 视图写拦("EntDeleteRequest.reject");
    const r = await 拒绝删除申请(me, await 权限组织(), ids, 理由, new Date());
    刷新(r.ok ? r.成的 : []);
    return r;
  } catch (e) { return 不在了(e); }
}
