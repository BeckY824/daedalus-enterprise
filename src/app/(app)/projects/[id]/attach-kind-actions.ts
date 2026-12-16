"use server";

/** 项目附件改类型（T-0498）：登录、刷新页面在这里，谁能改、只在四类之间、留痕都在 lib/project/attach-kind-db.ts（服务端判，不靠界面） */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";

export async function 改附件类型Action(attachmentId: string, 新类型: string, projectId: string) {
  try {
    const me = await requireUser();
    const r = await 改项目附件类型(me, attachmentId, 新类型);
    if (r.ok) { revalidatePath("/projects"); revalidatePath(`/projects/${projectId}`); }
    return r;
  } catch (e) { return 不在了(e); }
}
