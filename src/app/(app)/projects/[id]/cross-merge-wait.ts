import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 还没到期条件 } from "@/lib/biz-core/merge-expiry";
import { 推出夜里 } from "@/lib/biz-core/quiet-hours";
import { 是确认人of } from "@/lib/enterprise/project-merge-request";
import { 跨并状态 } from "@/lib/biz-core/merge-restart";
import { 单名打过码 } from "@/lib/biz-core/name-mask";
import type { 权限组织 } from "@/lib/biz-core/org";
import type { SessionUser } from "@/lib/auth";
import type { 项目详情 } from "./ProjectDetail";

/** 这个项目有一张等确认的跨负责人合并申请（当留下的或被并走的）：顶上那一行写等谁、验证计时暂停。没有给 null。人名现查，没读到的不写 */
export async function 跨并待确认of(me: SessionUser, org: Awaited<ReturnType<typeof 权限组织>>, projectId: string): Promise<项目详情["跨并待确认"]> {
  const r = await 看全部(() => prisma.entProjectMergeRequest.findFirst({
    where: { status: 跨并状态.待确认, ...还没到期条件(new Date()), OR: [{ fromProjectId: projectId }, { intoProjectId: projectId }] },
    select: { id: true, fromProjectId: true, intoProjectId: true, byUserId: true, confirmerIds: true, fromOwnerId: true, expiresAt: true },
  }));
  if (!r) return null;
  const 们 = (() => { try { return JSON.parse(r.confirmerIds) as { userId: string; 层级: string }[]; } catch { return []; } })();
  const 另一 = r.fromProjectId === projectId ? r.intoProjectId : r.fromProjectId;
  const [人们, 另项, 被并项] = await 看全部(() => Promise.all([
    分段查(们.map((x) => x.userId), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
    prisma.project.findFirst({ where: { id: 另一 }, select: { name: true } }),
    prisma.project.findFirst({ where: { id: r.fromProjectId }, select: { bizLine: true } }),
  ]));
  const 叫 = new Map(人们.map((u) => [u.id, u.name]));
  return {
    requestId: r.id, 角色: r.fromProjectId === projectId ? "并走" : "留下", 另一个: 另项?.name ? await 单名打过码(另项.name, 另一, me.id) : "另一个项目",
    等: 们.map((x) => `${叫.get(x.userId) ?? "同事"}（${x.层级}）`).join("、"), 到期: 推出夜里(r.expiresAt).toISOString(),
    我发起: r.byUserId === me.id, 我确认: 是确认人of(org, r, 被并项?.bizLine, me.id),
  };
}
