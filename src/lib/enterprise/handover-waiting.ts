/** 客户详情上「移交给某某，等对方确认」（T-1217）：给发起人本人看，系统管理员也看得到、能撤回（T-1588：提示里叫人找的就是 TA）；状态和撤回还是移交那一套（EntHandover、撤回交接） */
import { prisma } from "@/lib/prisma";
import { 在路上条件, 待审核, 离职盖住的客户 } from "./handover-db";
import { 审核人们 } from "./handover-review";
import { 是系统管理员of, type 组织 } from "./org-core";
import type { 项目移交行 } from "./project-handover-text";

/** 位数 = 这一笔里一共几位客户（撤回是整笔撤） */
export type 移交等确认 = { id: string; 给: string; 位数: number; /** 还没过审（T-1752）：写「等审核」，谁审看客户列表那条（审核人不一定是直属上级） */ 审核中?: true };

/**
 * 客户详情页的两句（企业版门在调用处）：我发起、还在等确认的移交（移交中），和这位客户正在离职交接时接手人的名字（离职等）。
 * 同一张表一句取回（客户详情查询条数有上限）；两个参数哪个给 null 就不查哪样
 */
export async function 客户移交两样(客户id: string, 我: string | null, 负责人: string | null, 看别人发起的 = false): Promise<{ 移交中: 移交等确认 | null; 离职等: string | null }> {
  if (!我 && !负责人) return { 移交中: null, 离职等: null };
  const 行 = await prisma.entHandover.findMany({
    where: { status: 在路上条件, OR: [
      我 ? { kind: "转让", ...(看别人发起的 ? {} : { byUserId: 我 }), customerIds: { contains: JSON.stringify(客户id) } } : { id: { in: [] } },
      负责人 ? { kind: "离职", fromUserId: 负责人 } : { id: { in: [] } },
    ] },
    orderBy: { createdAt: "asc" }, select: { id: true, kind: true, toUserId: true, way: true, customerIds: true, status: true },
  });
  const 转 = [...行].reverse().find((x) => x.kind === "转让");
  const 离 = 行.find((x) => x.kind === "离职" && (离职盖住的客户(x)?.has(客户id) ?? true));
  const 名 = async (id: string) => (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? "（已删除的成员）";
  return {
    移交中: 转 ? { id: 转.id, 给: await 名(转.toUserId), 位数: (JSON.parse(转.customerIds) as unknown[]).length, ...(转.status === 待审核 ? { 审核中: true as const } : {}) } : null,
    离职等: 离 ? await 名(离.toUserId) : null,
  };
}

/** 这个项目单独移交、还没走完的那一笔（T-1777）；企业版门在调用处。能打开这个项目的人都看得到在等谁，撤回只给发起人和系统管理员 */
export async function 项目移交中(项目id: string, 我: string, org: 组织): Promise<项目移交行 | null> {
  const h = await prisma.entHandover.findFirst({
    where: { kind: "转让", status: 在路上条件, customerIds: "[]", projectIds: { contains: JSON.stringify(项目id) } },
    orderBy: { createdAt: "desc" }, select: { id: true, fromUserId: true, toUserId: true, byUserId: true, reviewerId: true, projectIds: true, status: true },
  });
  if (!h) return null;
  const 审 = h.status === 待审核 ? await 审核人们(org, h) : [];
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [h.toUserId, ...审] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return {
    id: h.id, 给: 名.get(h.toUserId) ?? "（已删除的成员）", 位数: (JSON.parse(h.projectIds) as unknown[]).length, 能撤: h.byUserId === 我 || 是系统管理员of(org, 我),
    ...(h.status === 待审核 ? { 审核中: true as const, 审核人: 审.flatMap((u) => 名.get(u) ?? []) } : {}),
  };
}

export const 客户移交中 = async (我: string, 客户id: string) => (await 客户移交两样(客户id, 我, null)).移交中;
export const 离职交接等谁 = async (客户id: string, 负责人: string) => (await 客户移交两样(客户id, null, 负责人)).离职等;
