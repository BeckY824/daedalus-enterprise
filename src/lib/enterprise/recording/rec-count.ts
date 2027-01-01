/**
 * 企业版录音点评 · 放走 / 删除前数「会被收起的没发出录音」（T-0889 第①步）。各确认框共用这一处：
 * 按将要动的那批项目算，别人的录音只计数、不带内容和人名；口径同 pool-owner.ts 放弃没发出的录音。
 * 调用方先把客户 / 项目限定到操作人看得到、动得了的，这里只数。不看开关（关着也可能留着以前的草稿）。
 * 数出错不许挡住退回、删除：记一条错、回 没数出来（确认框照实说）
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部, 虚线只读挡 } from "@/lib/team-scope";
import { 能进公海的阶段 } from "@/lib/project-core/db";
import { 在推项目条件 } from "@/lib/project-core/active";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 显名列 } from "@/lib/biz-core/customer-title";
import { 没发出条件 } from "./rec";
import { 没数出来 } from "../rec-pending-words";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能放回客户公海, type 谁 } from "@/lib/biz-core/permissions";

type 客户行 = { id: string; salesOwnerId: string };

/** 记一条错、回 没数出来 */
export function 记没数出(e: unknown): number {
  console.error(`[录音条数] 没数出来：${e instanceof Error ? e.message.slice(0, 200) : e}`);
  return 没数出来;
}

/** 四个入口都过这里。不看功能模块和开关（非企业版没有录音，数出来就是 0） */
async function 兜住(数: () => Promise<number>): Promise<number> {
  try {
    return await 数();
  } catch (e) {
    return 记没数出(e);
  }
}

export async function 将收起的录音数(projectIds: string[]): Promise<number> {
  return 兜住(async () => {
    let 数 = 0;
    for (const 段 of 分片(projectIds)) {
      数 += await defaultClient.entCoachRecording.count({ where: { projectId: { in: 段 }, ...没发出条件 } });
    }
    return 数;
  });
}

/** 删客户：名下所有还没进回收站的项目都跟着进 */
export async function 删客户录音数(customerIds: string[]): Promise<number> {
  return 兜住(async () => {
    const 项目 = await 看全部(() => 分段查(customerIds, (段) => prisma.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true } })));
    return 将收起的录音数(项目.map((p) => p.id));
  });
}

/** 客户退回公海：跟着进项目公海的那些（同 pool-link.ts 客户名下在推项目进公海：客户负责人自己的、没结束的线索 / 商机） */
export async function 退回客户录音数(们: { id: string; salesOwnerId: string }[]): Promise<number> {
  const 主 = new Map(们.map((c) => [c.id, c.salesOwnerId]));
  return 兜住(async () => {
    const 项目 = await 看全部(() => 分段查([...主.keys()], (段) => prisma.project.findMany({ where: { customerId: { in: 段 }, ...在推项目条件 }, select: { id: true, customerId: true, ownerId: true, phase: true } })));
    return 将收起的录音数(项目.filter((p) => (能进公海的阶段 as readonly string[]).includes(p.phase) && p.ownerId && p.ownerId === 主.get(p.customerId)).map((p) => p.id));
  });
}

/** 客户退回框的预告：只报这个人放得了的那几位（权限、拦截同真退的那一套）；一条都没有就不再跑拦截 */
export async function 退回预告录音数<T extends { id: string; salesOwnerId: string }>(me: 谁, ids: string[], 能放的: (们: (T | 客户行)[]) => Promise<{ id: string; salesOwnerId: string }[]>): Promise<number> {
  return 兜住(async () => {
    if (!ids.length || (await 虚线只读挡(defaultClient, ids))) return 0;
    const 这些 = await 分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } }));
    const 组织 = await 权限组织();
    const 有权限 = 这些.filter((c) => 能放回客户公海(me, { salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, 组织));
    const 先数 = await 退回客户录音数(有权限);
    if (先数 <= 0) return 先数;
    return 退回客户录音数(await 能放的(有权限));
  });
}
