/**
 * 改价记录和同意截图谁能看（T-1056）：项目负责人、能办("财务")的人、系统管理员看全部；
 * 其他人（含销售管理、条线总管理、直属上级）只知道「已附同意」有没有，价格和原因一个字不下发。
 * 身份在查库之前判完：看不了的那条路根本不查 EntPriceLog。开关关着时什么都不查。
 */
import { 读项目, 读附件 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 打得开项目 } from "@/lib/project/finance-board/visible";

const prisma = 包库("财务");

export type 改价记录 = {
  id: string; kind: string; moment: string | null; price: number | null; currency: string | null; quotedBy: string | null;
  dealAmount: number | null; reason: string | null; byUserId: string; createdAt: Date; 截图: string[];
};
export type 改价读出 = { 全: true; 已附同意: boolean; 记录们: 改价记录[] } | { 全: false; 已附同意: boolean };

/** 这个项目的改价记录和同意截图，这个人能不能看全部。公海里的项目没有「负责人」这一说 */
export async function 能看改价全部(projectId: string, me: 谁, org: 组织 | null): Promise<boolean> {
  if (!财务板块开着() || !org) return false;
  if (能办("财务", me, org) || 是系统管理员(me, org)) return true;
  const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true } }));
  return !!p && !p.pooledAt && p.ownerId === me.id;
}

/** 回 null = 开关关着，或这个人连项目都看不到 */
export async function 改价记录们(projectId: string, me: 谁, org: 组织 | null): Promise<改价读出 | null> {
  if (!财务板块开着() || !org) return null;
  const 全 = await 能看改价全部(projectId, me, org);
  if (!全 && !(await 打得开项目(me, org, projectId))) return null;
  const 图 = await 看全部(() => 读附件("财务").attachment.findMany({ where: { projectId, priceLogId: { not: null } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, priceLogId: true } }));
  if (!全) return { 全: false, 已附同意: 图.length > 0 };
  const 行们 = await 看全部(() => prisma.entPriceLog.findMany({
    where: { projectId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, kind: true, moment: true, price: true, currency: true, quotedBy: true, dealAmount: true, reason: true, byUserId: true, createdAt: true },
  }));
  return { 全: true, 已附同意: 图.length > 0, 记录们: 行们.map((r) => ({ ...r, 截图: 图.filter((a) => a.priceLogId === r.id).map((a) => a.id) })) };
}
