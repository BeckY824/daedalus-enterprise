import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 待我回的邀请, 待我批的申请 } from "./db";
import { 入组申请状态 } from "@/lib/project-core/db";

/** 客户列表页首的项目组邀请、教练入组申请（T-1214）：和项目页首同一套取数；一条都没有 = null，只花一句计数 */
export async function 我的组邀请(me: Parameters<typeof 待我回的邀请>[0]) {
  const 有 = await 看全部(() => prisma.projectMember.count({
    where: { OR: [{ userId: me.id, inviteStatus: "INVITED" }, { inviteStatus: 入组申请状态, project: { ownerId: me.id } }] },
  }));
  if (!有) return null;
  const [邀请, 申请] = await Promise.all([待我回的邀请(me), 待我批的申请(me)]);
  if (!邀请.length && !申请.length) return null;
  return { 邀请们: 邀请.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })), 申请们: 申请.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
}
