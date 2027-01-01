/**
 * 撤销「从项目公海领走 / 分走」（2026-10-30，交互规则 B：转移归属一律能撤）：项目回到项目公海。
 * 企业版进公海清负责人开着时负责人照旧清空（11-01 C-01，pool-owner.ts），历史负责人还是领走前那条 pool-release 记的人；
 * 关着时负责人还给原来那位。
 * 客户公海那一半（客户本身）照旧走 customers/pool-actions.ts 撤销公海，这里只管项目。
 *
 * 只认自己刚才那一下：项目最近一条留痕得是 操作人 在撤销时限内把它领 / 分给 现 的 pool-claim，项目现在还归 现、不在公海，
 * 负责人要还给原来那位时，他得还在职（还给停用的人等于丢进黑洞，同撤销公海）。前端传回来的参数不可信，全靠这条留痕认。
 * 入池时间还原成领走前最近那次进公海的时间；领走那一行留痕删掉——只是撤回，不算又放回一次，入池原因、退回次数都照旧。
 * 谁撤的由调用方记操作日志。在调用方的事务里调，调用方包 看全部（撤完项目回公海，限定着查会查不到）
 */
import type { Prisma } from "@/generated/prisma";
import { 撤销时限毫秒 } from "@/lib/biz-core/owner-log-db";
import { 进公海清负责人, 公海无负责人 } from "@/lib/project-core/pool-owner";
import { 还负责人 } from "@/lib/project-core/owner-write";
import { 再关项目待办 } from "@/lib/project-core/carry-tasks";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 还项目公海捞取 } from "@/lib/biz-core/pool-way";
import { defaultClient, prisma } from "@/lib/prisma";
import { 看全部, 限定的我 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";

/**
 * 分配成功当场认一次：撤销认「还归我」用的是带可见范围的查询（pool-actions 撤销公海），分给了自己管理范围外的同事就一位也查不到，
 * 撤销条上那个钮点了也撤不了（T-1076）。这里用同一个查询，回给撤销条一句话、不给钮；撤销规则不改。
 * 还有别的项目能单独撤（所属客户不在这几位里）照旧给钮。
 */
export async function 撤不了标记(给: { id: string; name: string }, 客户们: string[], 项目们: string[] = []): Promise<{ 撤不了?: string }> {
  const 客 = [...new Set(客户们)];
  if (!客.length) return {};
  const 项 = await 看全部(() => 分段查(项目们, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { customerId: true } })));
  if (项.some((p) => !客.includes(p.customerId))) return {};
  const 见 = await 分段查(客, (段) => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 给.id, pool: null }, select: { id: true } }));
  return 见.length ? {} : { 撤不了: `撤不了：${给.name}不在你的管理范围，要收回请让对方退回公海，或找总管理` };
}

/** 分配确认框用：这些接手人里谁不在操作人的管理范围内（分过去撤不了，口径同上面 撤不了标记 查的那个范围）；总管理不限 = 空 */
export async function 撤不了的接手人(ids: string[]): Promise<Set<string>> {
  // 用不带限定的那个：带限定的 prisma 每句都先问范围，范围没缓存时会等自己、永远不回
  const 我 = await 限定的我(defaultClient);
  if (我 === null) return new Set();
  const 圈 = new Set(typeof 我 === "string" ? [我] : 我);
  return new Set(ids.filter((id) => !圈.has(id)));
}

export async function 撤回项目公海(tx: Prisma.TransactionClient, projectId: string, 现: string, 操作人: string): Promise<boolean> {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, customerId: true } });
  if (!p || p.pooledAt || p.ownerId !== 现) return false;
  const 痕 = await tx.projectNodeLog.findFirst({
    where: { projectId },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { id: true, kind: true, userId: true, fromOwnerId: true, toOwnerId: true, at: true },
  });
  if (!痕 || 痕.kind !== "pool-claim" || 痕.userId !== 操作人 || 痕.toOwnerId !== 现) return false;
  if (痕.at.getTime() < Date.now() - 撤销时限毫秒) return false;
  const 清 = 进公海清负责人();
  const 还给 = 清 ? 公海无负责人 : 痕.fromOwnerId;
  if (!清 && (!痕.fromOwnerId || (await tx.user.findUnique({ where: { id: 痕.fromOwnerId }, select: { active: true } }))?.active !== true)) return false;
  const 放 = await tx.projectNodeLog.findFirst({
    where: { projectId, kind: "pool-release", at: { lte: 痕.at } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { at: true, fromOwnerId: true },
  });
  await tx.project.update({ where: { id: projectId }, data: { ...还负责人(还给 ?? 公海无负责人), pooledAt: 放?.at ?? 痕.at } });
  // 1215A-07：领走时记成「公海捞取」的分配方式照原值还回，记一条历史（要在删领取那一行之前，认的是这次领取的时刻）
  await 还项目公海捞取(tx, projectId, 痕.at, 操作人, 痕.userId === 现 ? "撤销领取" : "撤销分配");
  await tx.projectNodeLog.delete({ where: { id: 痕.id } });
  if (放) await 再关项目待办(tx, projectId, 现, 放);
  // 回了公海，不再算在推：客户状态按剩下的重算（cust-status-auto-db.ts 进出公海重算）
  await 进出公海重算(tx, [p.customerId]);
  return true;
}
