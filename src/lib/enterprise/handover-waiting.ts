/** 客户详情上「移交给某某，等对方确认」（T-1217）：只给发起人本人看；状态和撤回还是移交那一套（EntHandover、撤回交接） */
import { prisma } from "@/lib/prisma";
import { 待确认, 离职盖住的客户 } from "./handover-db";

/** 位数 = 这一笔里一共几位客户（撤回是整笔撤） */
export type 移交等确认 = { id: string; 给: string; 位数: number };

/** 企业版门在调用处（客户详情页 企 &&） */
export async function 客户移交中(我: string, 客户id: string): Promise<移交等确认 | null> {
  const h = await prisma.entHandover.findFirst({ where: { status: 待确认, kind: "转让", byUserId: 我, customerIds: { contains: JSON.stringify(客户id) } }, orderBy: { createdAt: "desc" }, select: { id: true, toUserId: true, customerIds: true } });
  if (!h) return null;
  const 人 = await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } });
  return { id: h.id, 给: 人?.name ?? "（已删除的成员）", 位数: (JSON.parse(h.customerIds) as unknown[]).length };
}

/** 这位客户正在离职交接、还在等接手人确认：回接手人的名字（详情页那句和转让框的提醒；只提示，不拦） */
export async function 离职交接等谁(客户id: string, 负责人: string): Promise<string | null> {
  const 行 = await prisma.entHandover.findMany({ where: { status: 待确认, kind: "离职", fromUserId: 负责人 }, orderBy: { createdAt: "asc" }, select: { toUserId: true, way: true, customerIds: true } });
  const h = 行.find((x) => 离职盖住的客户(x)?.has(客户id) ?? true);
  if (!h) return null;
  return (await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } }))?.name ?? "（已删除的成员）";
}
