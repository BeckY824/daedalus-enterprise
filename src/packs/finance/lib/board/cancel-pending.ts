/** 等财务确认的普通单取消（T-1056）：规则在 cancel-rule.mjs，这里只接库和启用时间。回收站里的不算 */
import { 读项目 } from "@/lib/pack-read";
import { 包库带原始, type 包库型 } from "@/lib/pack-db";
import type { PrismaClient } from "@/generated/prisma";
import { 启用时间 } from "@/packs/finance/lib/board/settings";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 还没发出, 已取消项目 } from "@/lib/project/finance-board/states";
import { 待核取消SQL, 挑待核取消, 签过或有钱SQL } from "@/packs/finance/lib/board/cancel-rule.mjs";

const prisma = 包库带原始("财务");
/** 要跑原始语句的读：传事务或整个客户端 */
export type 查库 = 包库型<"财务"> & Pick<PrismaClient, "$queryRawUnsafe">;

type 行 = { id: string; deletedAt: unknown; cancelledAt: unknown; closedAt: unknown; loggedAt: unknown };

/** 事务里调要传 tx。给了 projectId 只看这一单 */
export async function 待核取消们(tx?: 查库, projectId?: string): Promise<string[]> {
  const 起 = await 启用时间(tx);
  if (!起) return [];
  const 库 = tx ?? prisma;
  const 行们 = projectId === undefined
    ? await 库.$queryRawUnsafe<行[]>(待核取消SQL)
    : await 库.$queryRawUnsafe<行[]>(`${待核取消SQL} AND p."id" = ?`, projectId);
  return 挑待核取消(行们, 起).filter((r) => r.deletedAt == null).map((r) => r.id);
}
export const 是待核取消 = async (projectId: string, tx?: 查库): Promise<boolean> => (await 待核取消们(tx, projectId)).length > 0;

/** 财务打开这一单能不能核：待办里的都能；丢单的不看什么时候丢的（启用前丢的不进待办，打开那单仍能核） */
export async function 能核取消(projectId: string, tx?: 查库): Promise<boolean> {
  if (await 是待核取消(projectId, tx)) return true;
  const 行们 = await (tx ?? prisma).$queryRawUnsafe<行[]>(`${待核取消SQL} AND p."id" = ? AND p."result" = '丢单' AND p."deletedAt" IS NULL`, projectId);
  return 行们.length > 0;
}

/** 这一单现在点丢单，要不要财务核留下多少：有任一笔回款才要（项目页终止进程框的那句话用）。核过的、平台单不算 */
export async function 丢单要财务确认(projectId: string): Promise<boolean> {
  const [行] = await prisma.$queryRawUnsafe<{ 有: unknown }[]>(`SELECT EXISTS (SELECT 1 FROM "EntProjectPayment" m WHERE m."projectId" = ?)
    AND NOT EXISTS (SELECT 1 FROM "EntProjectFinance" f WHERE f."projectId" = ? AND (f."platformOrder" = 1 OR f."cancelStatus" = '已核')) AS "有"`, projectId, projectId);
  return !!Number(行?.有);
}

/** 这一单现在转纠纷取消 / 作废，要不要财务确认留下多少（项目页终止进程框的那句话用）。核过的不算；平台单走平台单卡，一样要确认 */
export async function 取消要财务确认(projectId: string): Promise<boolean> {
  const [行] = await prisma.$queryRawUnsafe<{ 平台: unknown; 有: unknown }[]>(`SELECT f."platformOrder" AS "平台", ${签过或有钱SQL} AS "有" FROM "Project" p
    LEFT JOIN "EntProjectFinance" f ON f."projectId" = p."id" WHERE p."id" = ? AND f."cancelStatus" IS NOT '已核'`, projectId);
  if (!行) return false;
  return !!Number(行.平台) || (!!Number(行.有) && !!(await 启用时间()));
}

/** 现在取消这一单，还有几批没发出（和 取消叫停发货 同一份状态）：已经取消着的、板块关着的是 0。项目页终止框、X³ 推进卡共用（T-1526） */
export async function 取消前没发批数(projectId: string): Promise<number> {
  if (!财务板块开着()) return 0;
  const n = await prisma.entShipment.count({ where: { projectId, status: 还没发出 } });
  if (!n) return 0;
  const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { result: true, exceptionCategoryId: true } });
  return p && !已取消项目(p) ? n : 0;
}
