/** 客户详情上「移交给某某，等对方确认」（T-1217）：只给发起人本人看；状态和撤回还是移交那一套（EntHandover、撤回交接） */
import { prisma } from "@/lib/prisma";
import { 待确认 } from "./handover-db";

/** 位数 = 这一笔里一共几位客户（撤回是整笔撤） */
export type 移交等确认 = { id: string; 给: string; 位数: number };

/** 企业版门在调用处（客户详情页 企 &&） */
export async function 客户移交中(我: string, 客户id: string): Promise<移交等确认 | null> {
  const h = await prisma.entHandover.findFirst({ where: { status: 待确认, kind: "转让", byUserId: 我, customerIds: { contains: JSON.stringify(客户id) } }, orderBy: { createdAt: "desc" }, select: { id: true, toUserId: true, customerIds: true } });
  if (!h) return null;
  const 人 = await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } });
  return { id: h.id, 给: 人?.name ?? "（已删除的成员）", 位数: (JSON.parse(h.customerIds) as unknown[]).length };
}
