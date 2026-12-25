/** 企业版录音点评 · 系统把项目收进公海时给录音的人发通知（超时回收、到期自动进公海、重复咨询收回；T-0889） */
import { Prisma } from "@/generated/prisma";
import { defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { notify } from "./notify";

/** 没人点过确认，马上告诉录的人录音还在、1 天后删。在职的才发。at = 收起的那一刻。出错只记日志 */
export async function 超时录音收起通知(projectId: string, at: Date, 事 = "超时进了公海"): Promise<void> {
  try {
    const 们 = await defaultClient.entCoachRecording.findMany({ where: { projectId, deletedAt: at, heldStatus: { not: null }, audioPurgedAt: null }, select: { authorId: true } });
    if (!们.length) return;
    const p = await defaultClient.project.findUnique({ where: { id: projectId }, select: { name: true } });
    const 在职 = await 分段查([...new Set(们.map((r) => r.authorId))], (段) => defaultClient.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
    for (const u of 在职) {
      await notify([u.id], {
        kind: "录音",
        title: `项目「${p?.name ?? ""}」${事}，你的 ${们.filter((r) => r.authorId === u.id).length} 条没发出的录音 1 天后删`,
        body: "录音已经收起，过 1 天录音文件删掉；把项目领回来也不会放回",
        link: "/projects",
        key: `coach-rec-held:${projectId}:${at.getTime()}`,
      });
    }
  } catch (e) {
    console.error(`[超时录音收起通知] ${projectId} 出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
  }
}

/** 超时回收一个项目后发：把客户也带进公海的（带客户），名下同一刻跟着进的别的项目一样告诉 */
export async function 超时回收录音通知(p: { id: string; customerId: string }, 带客户: boolean, at: Date): Promise<void> {
  // 查连带项目出错也只记一条：这个项目的照发，不挡后面的回收提醒和日志
  const 别的 = 带客户
    ? await 看全部(() => defaultClient.project.findMany({ where: { customerId: p.customerId, pooledAt: at, id: { not: p.id } }, select: { id: true } })).catch((e) => {
      console.error(`[超时录音收起通知] ${p.id} 查连带项目出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
      return [];
    })
    : [];
  for (const x of [p, ...别的]) await 超时录音收起通知(x.id, at);
}

/**
 * 把一条草稿的旧到期提醒收掉（停用清理、放回、卡住的沟通录音改回草稿共用）：删那条通知、remindedAt 清空，下一轮重新提醒、满一天才删。
 * 通知键带起点，不删掉的话重发会被当成发过。裸 SQL 不顶 updatedAt。两步要一起成：调用方传事务
 */
export async function 收掉到期提醒(tx: Pick<Prisma.TransactionClient, "entNotice" | "$executeRaw">, r: { id: string; authorId: string }): Promise<void> {
  await tx.entNotice.deleteMany({ where: { userId: r.authorId, dedupeKey: { startsWith: `coach-rec-expire-soon:${r.id}:` } } });
  await tx.$executeRaw(Prisma.sql`UPDATE "EntCoachRecording" SET "remindedAt" = NULL WHERE "id" = ${r.id}`);
}
