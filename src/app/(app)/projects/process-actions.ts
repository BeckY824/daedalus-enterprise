"use server";

/** 项目进程（T-0727）的写：只管登录、开关、操作日志、刷新；规矩在 lib/project/process-note.ts */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { getBusiness } from "@/lib/business";
import { 记项目进程, 改项目进程, type 进程输入 } from "@/lib/project/process-note";
import { 认记号, 占号办 } from "@/lib/enterprise/submit-once";
import { 卡写记号, 卡摘要, 认卡号, 读卡记号, 排队办 } from "@/lib/enterprise/ai-card-once"; import { 认段料, 重记话 } from "@/lib/enterprise/chat-segment";
import { 记的还在, 记过删了话 } from "@/lib/enterprise/ai-card-after";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

const 没开 = { ok: false as const, error: 项目模式没开提示 };

export async function 记项目进程Action(projectId: string, input: 进程输入 & { 提交号?: string; /** AI 卡编号（T-1361） */ 卡号?: string; /** 原话段号（T-1431） */ 段号?: string; 行纹?: string[]; 段批?: string; /** 点了「还是再记一条」（T-1674） */ 再记?: boolean }) {
  const me = await requireUser();
  if ((await getBusiness()).projectMode !== true) return 没开;
  const 卡号 = 认卡号(input?.卡号);
  if (卡号) return 卡上记进程(me, projectId, input, 卡号);
  const 号 = 认记号(me.id, input?.提交号, { 哪条: "记进程", projectId, kind: input?.kind, content: input?.content });
  return 号 ? 占号办(号, projectId, () => 写进程(me, projectId, input)) : 写进程(me, projectId, input);
}

/** AI 卡的「记成进程」：和同一张卡的确认认同一个记号，只落一次（T-1361） */
function 卡上记进程(me: Awaited<ReturnType<typeof requireUser>>, projectId: string, input: 进程输入 & { 段号?: string; 行纹?: string[]; 段批?: string; 再记?: boolean }, 卡号: string) {
  const key = `${卡号}:1`;
  return 排队办(`${me.id}:${key}`, async () => {
    const 认 = async () => {
      const 上 = await 读卡记号(me.id, key);
      if (!上) return null;
      return (await 记的还在(上)) ? { ok: true as const, id: 上.记录 } : { ok: false as const, error: 记过删了话 };
    };
    const 先 = await 认();
    if (先) return 先;
    const 料 = 认段料(input);
    // 和首页确认同一条队：判重和写入不被另一张卡插进来
    return 排队办(`${me.id}:沟通判重`, async () => {
    const 记过 = input.再记 ? undefined : await 重记话(me.id, 料);
    if (记过) return { ok: false as const, error: 记过, 记过: true as const };
    try {
      const 摘要 = 卡摘要({ projectId, kind: input.kind, content: input.content });
      return await 卡写记号.run({ 用户id: me.id, key, 摘要, ...料 }, async () => await 写进程(me, projectId, input));
    } catch (e) {
      const 上 = await 认();
      if (上) return 上;
      throw e;
    }
    });
  });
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
