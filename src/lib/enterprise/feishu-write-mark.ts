import { AsyncLocalStorage } from "node:async_hooks";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";

/**
 * 飞书消息写成跟进时的「编号记号」：挑客户写入 在调写入链前把 { 入站id, 用户id } 放进来，
 * saveFollowUp 新建跟进的同一个事务里读到它，就把跟进编号记到这条入站行上（跟进写成 = 编号一定记上，回滚 = 一起没有）。
 * 不传（别处调 saveFollowUp）时 getStore() 是空的，行为一字不变；它走进程内的异步上下文，前端传不进来。
 */
export const 写入记号 = new AsyncLocalStorage<{ 入站id: string; 用户id: string }>();

/** 在写跟进的事务里调：有记号就把这条新跟进的编号记到入站行（还在处理中、还没记过的才记）；没记号什么都不做 */
export async function 记入站编号(tx: { inboundCommunicationIngest: { updateMany: (a: { where: { id: string; status: string; followUpId: null }; data: { followUpId: string } }) => Promise<unknown> } }, 用户id: string, 跟进id: string): Promise<void> {
  const 记 = 写入记号.getStore();
  if (记 && 记.用户id === 用户id) await tx.inboundCommunicationIngest.updateMany({ where: { id: 记.入站id, status: "processing", followUpId: null }, data: { followUpId: 跟进id } });
}

/** 补写 ai_apply 留痕（撤销认它）：已有就不重复写。写跟进成功、收尾出错没来得及写时用 */
export async function 补写入留痕(我: { id: string }, 跟进id: string, 客户名: string): Promise<void> {
  const 已有 = await prisma.auditLog.findFirst({
    where: { action: "ai_apply", entity: "Ai", entityId: "add_followup", userId: 我.id, detail: { contains: `"跟进":${JSON.stringify(跟进id)}` } },
    select: { id: true },
  });
  if (已有) return;
  const 人 = await prisma.user.findUnique({ where: { id: 我.id }, select: { id: true, name: true } });
  if (!人) throw new Error("找不到记录人");
  const 号 = await recordAudit({ user: 人, action: "ai_apply", entity: "Ai", entityId: "add_followup", summary: `已记了${客户名}的一条跟进（飞书消息，写成后收尾出错，按编号补记留痕）`, detail: { 对象: 客户名, 来源: "飞书补记", 跟进: 跟进id } });
  if (!号) throw new Error("留痕没写上");
}

/**
 * 按入站行上的跟进编号认「已经写成」的那条：编号是写跟进的同一个事务里记的，所以有编号 = 一定写成了、没编号 = 没写成。
 * 认到：补写 ai_apply 留痕（已有不重复，撤销认它）、入站行标已写入。查库出错 = 「查不了」，调用方留在处理中。
 */
export async function 按编号认(me: { id: string }, id: string): Promise<{ 种: "认到" } | { 种: "没有" } | { 种: "查不了" }> {
  try {
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { followUpId: true } });
    if (!行?.followUpId) return { 种: "没有" };
    const f = await prisma.followUp.findFirst({ where: { id: 行.followUpId, ownerId: me.id }, select: { id: true, customerId: true, deletedAt: true, customer: { select: { name: true } } } });
    if (!f) return { 种: "没有" };
    await 补写入留痕(me, f.id, f.customer?.name ?? "");
    await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing" }, data: { status: "confirmed", customerId: f.customerId, projectId: null, followUpId: f.id } });
    return { 种: "认到" };
  } catch {
    return { 种: "查不了" };
  }
}
