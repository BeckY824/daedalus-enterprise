/** 企业版录音点评 · 系统把项目收进公海时给录音的人发通知（超时回收、到期自动进公海、重复咨询收回；T-0889） */
import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { notify } from "../notify";
import { 页面停用清理 } from "./rec-keep-old";

/** 没人点过确认，马上告诉录的人录音还在、1 天后删。在职的才发。at = 收起的那一刻；除了 = 点过确认的那位（不发给他）。停用清理时不写删除。出错只记日志 */
export async function 超时录音收起通知(projectId: string, at: Date, 事 = "超时进了公海", 除了?: string): Promise<void> {
  try {
    const 们 = await defaultClient.entCoachRecording.findMany({ where: { projectId, deletedAt: at, heldStatus: { not: null }, audioPurgedAt: null }, select: { authorId: true } });
    if (!们.length) return;
    const p = await defaultClient.project.findUnique({ where: { id: projectId }, select: { name: true } });
    const 在职 = await 分段查([...new Set(们.map((r) => r.authorId))].filter((id) => id !== 除了), (段) => defaultClient.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
    const 停 = await 页面停用清理();
    for (const u of 在职) {
      await notify([u.id], {
        kind: "录音",
        title: `项目「${p?.name ?? ""}」${事}，你的 ${们.filter((r) => r.authorId === u.id).length} 条没发出的录音${停 ? "收起来了" : " 1 天后删"}`,
        body: `录音已经收起${停 ? "" : "，过 1 天录音文件删掉"}；把项目领回来也不会放回`,
        link: "/projects",
        key: `coach-rec-held:${projectId}:${at.getTime()}`,
      });
    }
  } catch (e) {
    console.error(`[超时录音收起通知] ${projectId} 出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
  }
}

/** 一次操作里分好几笔退回的（上级批量批准）：攒着，做完按退回的人并成一条发 */
const 攒着 = new AsyncLocalStorage<Map<string, Set<string>>>();
export async function 并成一条录音通知<T>(做: () => Promise<T>): Promise<T> {
  const 们 = new Map<string, Set<string>>();
  const 果 = await 攒着.run(们, 做);
  for (const [人, ids] of 们) await 人退回录音通知(人, [...ids]);
  return 果;
}

/**
 * 人点退回公海以后发（事务提交了再调）：没发出的录音随项目收起了，录的人不是点退回的那位就告诉 TA；自己退的确认框里说过，不发。
 * 一次退回不管几个项目，每人一条；停用的不发。去重键带进公海的时刻：撤销后再退照样发。出错只记日志
 */
export async function 人退回录音通知(操作人: string, projectIds: readonly string[]): Promise<void> {
  const 攒 = 攒着.getStore();
  if (攒) { 攒.set(操作人, new Set([...(攒.get(操作人) ?? []), ...projectIds])); return; }
  try {
    if (!有规矩("教练") || !projectIds.length) return;
    const 录 = await 分段查([...projectIds], (段) => defaultClient.entCoachRecording.findMany({ where: { projectId: { in: 段 }, authorId: { not: 操作人 }, heldStatus: { not: null }, audioPurgedAt: null }, select: { id: true, authorId: true, projectId: true, deletedAt: true } }));
    if (!录.length) return;
    const 项目 = new Map((await 看全部(() => 分段查([...new Set(录.map((r) => r.projectId))], (段) => defaultClient.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, pooledAt: true, customer: { select: { pool: { select: { customerId: true } } } } } })))).map((p) => [p.id, p]));
    // 只认这一下收起的（收起时刻 = 进公海时刻），早先收起的不重复说
    const 这次 = 录.filter((r) => r.deletedAt && r.deletedAt.getTime() === 项目.get(r.projectId)?.pooledAt?.getTime());
    const 在职 = await 分段查([...new Set(这次.map((r) => r.authorId))], (段) => defaultClient.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
    if (!在职.length) return;
    const 名 = (await defaultClient.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? "同事";
    const 停 = await 页面停用清理();
    for (const u of 在职) {
      const 我的 = 这次.filter((r) => r.authorId === u.id);
      const ids = [...new Set(我的.map((r) => r.projectId))].sort();
      const 头 = 项目.get(ids[0])!;
      const 哪些 = ids.length > 1 ? ` ${ids.length} 个项目` : `项目「${公海名打码(头.name, !!头.customer.pool)}」`;
      await notify([u.id], {
        kind: "录音",
        title: `${名} 把${哪些}退回了公海，你的 ${我的.length} 条录音没发出`,
        body: `录音已经收起${停 ? "" : "，过 1 天录音文件删掉"}。只有整位客户退回后当场撤销能放回；把项目领回来不会放回`,
        link: "/projects",
        key: `coach-rec-held-hand:${头.pooledAt!.getTime()}:${ids[0]}`,
      });
    }
  } catch (e) {
    console.error(`[人退回录音通知] 出错：${e instanceof Error ? e.message.slice(0, 200) : e}`);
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
