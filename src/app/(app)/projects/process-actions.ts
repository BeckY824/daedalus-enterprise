"use server";

/** 项目进程（T-0727）的写：只管登录、开关、操作日志、刷新；规矩在 lib/project/process-note.ts */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getBusiness } from "@/lib/business";
import { 记项目进程, 改项目进程, type 进程输入 } from "@/lib/project/process-note";
import { 认记号, 占号办 } from "@/lib/enterprise/submit-once";

const 没开 = { ok: false as const, error: "项目模式没开：请管理员在「设置 → 业务配置」里打开" };

export async function 记项目进程Action(projectId: string, input: 进程输入 & { 提交号?: string }) {
  const me = await requireUser();
  if ((await getBusiness()).projectMode !== true) return 没开;
  const 号 = 认记号(me.id, input?.提交号, { 哪条: "记进程", projectId, kind: input?.kind, content: input?.content });
  return 号 ? 占号办(号, projectId, () => 写进程(me, projectId, input)) : 写进程(me, projectId, input);
}

async function 写进程(me: Awaited<ReturnType<typeof requireUser>>, projectId: string, input: 进程输入) {
  const r = await 记项目进程(me, projectId, input);
  if (!r.ok) return r;
  // 日志只写类型，不抄正文
  await recordAudit({ user: me, action: "create", entity: "EntProjectNote", entityId: r.id, summary: `在项目「${r.项目名}」记了一条项目进程（${input.kind}）` });
  revalidatePath(`/projects/${projectId}`);
  return { ok: true as const, id: r.id };
}

export async function 改项目进程Action(id: string, content: string) {
  const me = await requireUser();
  if ((await getBusiness()).projectMode !== true) return 没开;
  const r = await 改项目进程(me, id, content);
  if (!r.ok) return r;
  await recordAudit({ user: me, action: "update", entity: "EntProjectNote", entityId: r.id, summary: "修改了一条项目进程" });
  revalidatePath(`/projects/${r.projectId}`);
  return { ok: true as const, id: r.id };
}
