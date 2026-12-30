/** 发给财务名单的统一过筛（T-1056，只在财务板块开着时筛）：通知带项目名或项目链接，收件人先过 能看项目（visible.ts）。一个能看的都没有就告诉系统管理员，每单每天一条 */
import { 分段查 } from "@/lib/sql-chunk";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 是系统管理员of, type 组织 } from "@/lib/enterprise/org-core";
import { notify } from "@/lib/enterprise/notify";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";

const prisma = 包库("财务");

export const 没财务话 = "没有能打开这单的财务，请看一下财务名单", 名单空话 = "财务名单里还没有人，发给财务的提醒没人收";

export async function 能看的财务(org: 组织 | null, ids: readonly string[], projectId: string, db?: Pick<Prisma.TransactionClient, "project" | "projectNodeLog">): Promise<string[]> {
  // 板块关着：原样回，收件人和拦的话都和加过筛以前一样（发给财务的各处都经这里，开关只判这一处）
  if (!财务板块开着()) return [...ids];
  return (await 打得开的(org, ids.map((id) => ({ id, role: "" })), projectId, db)).map((u) => u.id);
}

const 管理员们 = (org: 组织 | null) => (org ? [...org.成员.keys()].filter((id) => 是系统管理员of(org, id)) : []);
// 正文不带项目名（项目名常带客户名），点链接看是哪一单
// 名单整个为空时不按单发（会刷屏）：一天一条总的
const 告知 = (projectId: string, 现在: Date, 名单空: boolean) => 名单空 ? { kind: "财务待办", title: 名单空话, body: "请到设置里把财务加进财务名单。", link: "/settings", key: `fin-none:all:${北京日(现在)}` } : ({ kind: "财务待办", title: 没财务话, body: "请到项目页看是哪一单，再到设置里看财务名单。", link: `/projects/${projectId}`, key: `fin-none:${projectId}:${北京日(现在)}` });

export async function 告管理员没财务(org: 组织 | null, projectId: string, 现在: Date = new Date(), 名单空 = false): Promise<void> {
  if (!财务板块开着()) return; // 板块关着：照旧不多发
  await notify(管理员们(org), 告知(projectId, 现在, 名单空));
}

/** 事务外发通知用：回能看这单的财务。出错按没人回、不拦已经办成的事 */
export async function 财务收件(org: 组织 | null, ids: readonly string[], projectId: string, 现在: Date = new Date()): Promise<string[]> {
  try {
    const 能 = await 能看的财务(org, ids, projectId);
    if (!能.length) await 告管理员没财务(org, projectId, 现在, !ids.length);
    return 能;
  } catch (e) {
    console.warn("[财务通知] 收件人没筛成，这次不发财务：", e);
    return [];
  }
}

/** 事务里用：读写全走 tx（单连接），管理员那条只记站内 */
export async function 财务收件于(tx: Pick<Prisma.TransactionClient, "project" | "projectNodeLog" | "entNotice">, org: 组织 | null, ids: readonly string[], projectId: string, 现在: Date = new Date()): Promise<string[]> {
  const 能 = await 能看的财务(org, ids, projectId, tx);
  if (能.length || !财务板块开着()) return 能;
  const { key: dedupeKey, ...n } = 告知(projectId, 现在, !ids.length);
  for (const userId of 管理员们(org)) {
    await tx.entNotice.upsert({
      where: { userId_dedupeKey: { userId, dedupeKey } },
      create: { id: randomUUID(), userId, ...n, dedupeKey, feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
      update: {},
      select: { id: true },
    });
  }
  return 能;
}

/** 发完核一下有没有发到（要说「已提醒」的地方用）：notify 从不抛，回 0 可能是早发过（算发到了），也可能没记上（看别人时拒写、库忙） */
export async function 发到了(ids: readonly string[], n: Parameters<typeof notify>[1] & { key: string }): Promise<boolean> {
  if (await notify(ids, n)) return true;
  return (await 看全部(() => 分段查([...ids], (段) => prisma.entNotice.findMany({ where: { userId: { in: 段 }, dedupeKey: n.key }, select: { id: true }, take: 1 })))).length > 0;
}
