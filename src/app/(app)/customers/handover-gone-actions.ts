"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 交接去向 } from "@/lib/enterprise/notice-live-base";

/**
 * 最近一笔发给我的移交是什么结局（T-1720）。只读，只看自己的；只回状态词，不带人名、客户名。
 * 改接手人后那笔的 toUserId 已不是我，所以连同发给过我的「发起」消息指到的那几笔一起认；按了结时刻取最近一笔。
 */
export async function 最近移交结局(): Promise<string | null> {
  const me = await requireUser();
  if (!企业版()) return null;
  const 消息 = await prisma.entNotice.findMany({ where: { userId: me.id, dedupeKey: { startsWith: "handover:", endsWith: ":发起" } }, orderBy: { createdAt: "desc" }, take: 20, select: { dedupeKey: true } });
  const 行 = await prisma.entHandover.findMany({
    where: { OR: [{ id: { in: 消息.map((m) => m.dedupeKey.split(":")[1]) } }, { toUserId: me.id }] },
    orderBy: [{ doneAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }], take: 1,
    select: { status: true, toUserId: true },
  });
  return 行[0] ? 交接去向({ status: 行[0].status, to: 行[0].toUserId }, me.id) : null;
}
