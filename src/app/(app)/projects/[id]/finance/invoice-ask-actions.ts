"use server";
/** 开票状态和开票申请（T-1056）。谁能看能写都在 lib/project/finance-board/invoice-ask-db.ts 服务端判 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 存开票意向, 提开票申请, 撤回开票申请, 退回开票申请, type 申请表单 } from "@/lib/project/finance-board/invoice-ask-db";

async function 做<T extends { ok: boolean }>(projectId: string, fn: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<T>) {
  try {
    const r = await fn(await requireUser());
    if (r.ok) { revalidatePath(`/projects/${projectId}`); revalidatePath("/invoicing"); }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 存开票意向Action(projectId: string, 意向: string) {
  return 做(projectId, (me) => 存开票意向(me, projectId, 意向));
}
export async function 提开票申请Action(projectId: string, x: 申请表单) {
  return 做(projectId, (me) => 提开票申请(me, projectId, x));
}
export async function 撤回开票申请Action(projectId: string, requestId: string) {
  return 做(projectId, (me) => 撤回开票申请(me, requestId));
}
export async function 退回开票申请Action(projectId: string, requestId: string, 原因: string) {
  return 做(projectId, (me) => 退回开票申请(me, requestId, 原因));
}
