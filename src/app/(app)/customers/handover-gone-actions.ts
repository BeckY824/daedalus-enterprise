"use server";

import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 交接去向 } from "@/lib/enterprise/notice-live-base";

/**
 * 最近一笔发给我的移交是什么结局（T-1720）。只读，只看自己的；只回状态词，不带人名、客户名。
 * 最近 = 发给我的时间最近，不是了结得最近：先认最新那条「发起」消息指到的（改接手人后 toUserId 已不是我，也认得到），没有消息的才按 toUserId 取。
 */
export async function 最近移交结局(): Promise<string | null> {
  const me = await requireUser();
  if (!企业版()) return null;
  const 选 = { status: true, toUserId: true } as const;
  const 消息 = await prisma.entNotice.findFirst({ where: { userId: me.id, dedupeKey: { startsWith: "handover:", endsWith: ":发起" } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { dedupeKey: true } });
  const 行 = (消息 && (await prisma.entHandover.findUnique({ where: { id: 消息.dedupeKey.split(":")[1] }, select: 选 })))
    || (await prisma.entHandover.findFirst({ where: { toUserId: me.id }, orderBy: { createdAt: "desc" }, select: 选 }));
  return 行 ? 交接去向({ status: 行.status, to: 行.toUserId }, me.id) : null;
}
