/**
 * 财务包要读的几样底座资料（解耦验收第 6 条，T-1808）。条件、列、排序和原来一字不差；可见范围由调用处照旧包。
 * 这里不判装没装：直接读时本来就不判，其中日志遮价两样在没装财务的部署上也要能跑。
 */
// 按 id 查的几个口子：调用方已分段（每段不超过 500），里面这层每次仍只查一句
import { 分段查 } from "@/lib/sql-chunk";
import type { PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { 只读库 } from "@/lib/pack-db";
import { 待核取消SQL, 签过或有钱SQL, 平台待核取消SQL, 平台待确认退货SQL } from "./finance-sql.mjs";

type 原始库 = Pick<PrismaClient, "$queryRawUnsafe">;
type 行 = { id: string; deletedAt: unknown; cancelledAt: unknown; closedAt: unknown; loggedAt: unknown };

/** 取消了、财务还没核的单（还没按启用时间挑）。给了 projectId 只看这一单 */
export const 待核取消行们 = (db: 原始库, projectId?: string) => projectId === undefined
  ? db.$queryRawUnsafe<行[]>(待核取消SQL)
  : db.$queryRawUnsafe<行[]>(`${待核取消SQL} AND p."id" = ?`, projectId);

/** 这一单是丢单、有回款、没核过、不在回收站：不看什么时候丢的 */
export const 丢单可核行们 = (db: 原始库, projectId: string) =>
  db.$queryRawUnsafe<行[]>(`${待核取消SQL} AND p."id" = ? AND p."result" = '丢单' AND p."deletedAt" IS NULL`, projectId);

/** 有任一笔回款、且没核过、不是平台单：有 = 1 */
export const 丢单要核行 = (projectId: string) => prisma.$queryRawUnsafe<{ 有: unknown }[]>(`SELECT EXISTS (SELECT 1 FROM "EntProjectPayment" m WHERE m."projectId" = ?)
    AND NOT EXISTS (SELECT 1 FROM "EntProjectFinance" f WHERE f."projectId" = ? AND (f."platformOrder" = 1 OR f."cancelStatus" = '已核')) AS "有"`, projectId, projectId);

/** 没核过的这一单：是不是平台单、签没签过或有没有钱 */
export const 取消要核行 = (projectId: string) => prisma.$queryRawUnsafe<{ 平台: unknown; 有: unknown }[]>(`SELECT f."platformOrder" AS "平台", ${签过或有钱SQL} AS "有" FROM "Project" p
    LEFT JOIN "EntProjectFinance" f ON f."projectId" = p."id" WHERE p."id" = ? AND f."cancelStatus" IS NOT '已核'`, projectId);

/** 等财务确认取消的平台单。给了 projectId 只看这一单 */
export const 平台待核取消行们 = (db: 原始库, projectId?: string) => projectId === undefined
  ? db.$queryRawUnsafe<{ id: string }[]>(平台待核取消SQL)
  : db.$queryRawUnsafe<{ id: string }[]>(`${平台待核取消SQL} AND p."id" = ?`, projectId);

/** 填了退货还没确认的结算明细 */
export const 平台待确认退货行们 = () => prisma.$queryRawUnsafe<{ id: string }[]>(平台待确认退货SQL);

/** 已生效、带签约日期的老项目迁移 */
export const 已生效迁移签约们 = (db: 只读库<"entLegacyTransfer">, ids: string[]) =>
  分段查(ids, (段) => db.entLegacyTransfer.findMany({ where: { projectId: { in: 段 }, status: "已生效", signDate: { not: null }, decidedAt: { not: null } }, select: { projectId: true, signDate: true, decidedAt: true } }));

/** 这些节点上的必填拦截记录，新的在前 */
export const 节点拦截记录们 = (nodes: string[]) =>
  分段查(nodes, (段) => prisma.entRequiredBlock.findMany({ where: { node: { in: 段 } }, orderBy: { at: "desc" }, select: { projectId: true, at: true } }));

/** 这些字典项现在叫什么 */
export const 字典项名们 = (db: 只读库<"entDictItem">, ids: string[]) =>
  分段查(ids, (段) => db.entDictItem.findMany({ where: { id: { in: 段 } }, select: { name: true } }));

/** 操作日志遮底价用：项目归谁、固定提成记的负责人 */
export const 遮底价项目们 = (ids: string[]) =>
  分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, entCommission: { select: { fixedAt: true, fixedOwnerId: true } } } }));

/** 操作日志遮提成金额用：上面那些，加在不在公海、看的人是不是组员 */
export const 遮提成项目们 = (ids: string[], userId: string) =>
  分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, pooledAt: true, entCommission: { select: { fixedAt: true, fixedOwnerId: true } }, members: { where: { userId, inviteStatus: "JOINED" }, select: { userId: true } } } }));
