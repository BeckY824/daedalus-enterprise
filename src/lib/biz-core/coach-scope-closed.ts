/**
 * 已结束项目按结束时的负责人算（E-1220：已结束的按结束时的负责人）。
 * 客户转人 / 离职交接会把名下已结束的项目一起转走（carry-over-db.ts 跟着客户转的项目、offboard-move.ts 转项目），
 * 教练范围若按现在的负责人认，甲结束的项目转给丙后，只带甲的教练就看不到了。这里读出这类项目：
 * 已结束（closedAt 有值）、closedAt 之后有转让留痕的，结束时的负责人 = closedAt 之后第一条转让留痕的原负责人（fromOwnerId），没写才用现在的。
 * 只读不写。T-0550（12-18）：c2 上有 6 万多个已结束且有留痕的项目，原来每次重读组织 / 重算范围都整批读一遍、所有人都读，教练名单一开全站变慢。现在：
 * 1) 只读「名单里的人」相关的项目（现在的负责人或转出人在名单里；别的项目不会影响名单内的判断）、只取要的列；
 * 2) 结果按「转让 / 放回公海留痕数 + 已结束项目数 + 它们的最近更新」这个轻指纹跨请求缓存（进程内、有条数上限），不按全库任意写入失效；
 * 3) 调用方只在真有人收窄时才调（visibility.ts 算原只对名单里的教练、org.ts 读组织 名单非空才调）。
 */
import type { PrismaClient } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 库指纹 } from "@/lib/home-cache";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";

/** 结束后换手的两种留痕：转让、放回公海（pool-release，带原负责人；放回公海后再被领走的也按结束时的人认，A5） */
export type 已结项转手表 = Map<string, { 现: string; 结束时: string }>;
type 库 = Pick<PrismaClient, "project" | "projectNodeLog" | "$queryRawUnsafe">;

/** 读一遍（不缓存）：只含「现在的负责人或结束时的负责人在 人们 里」的项目；这些项目的条目和全量读完全一样，其余的不影响名单内的判断 */
export async function 读已结项转手(db: 库, 人们: readonly string[]): Promise<已结项转手表> {
  const 出: 已结项转手表 = new Map();
  if (!人们.length) return 出;
  // 名单人数 / 项目数可能过千：都分段查（P2029 守卫）；同一项目被几段命中的按编号去重
  const 命中 = new Map<string, { id: string; ownerId: string; closedAt: Date | null }>();
  for (const p of await 分段查(人们, (段) => db.project.findMany({ where: { closedAt: { not: null }, logs: { some: { kind: { in: ["transfer", "pool-release"] } } }, OR: [{ ownerId: { in: 段 } }, { logs: { some: { kind: { in: ["transfer", "pool-release"] }, fromOwnerId: { in: 段 } } } }] }, select: { id: true, ownerId: true, closedAt: true } }), { 每段: 400 })) 命中.set(p.id, p);
  const 行们 = [...命中.values()];
  const 留痕们 = new Map<string, { at: Date; fromOwnerId: string | null }[]>();
  for (const l of await 分段查(行们.map((p) => p.id), (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-release"] } }, orderBy: { at: "asc" }, select: { projectId: true, at: true, fromOwnerId: true } }))) (留痕们.get(l.projectId) ?? 留痕们.set(l.projectId, []).get(l.projectId)!).push(l);
  for (const p of 行们) {
    if (!p.closedAt) continue;
    const 之后 = (留痕们.get(p.id) ?? []).find((l) => l.at.getTime() >= p.closedAt!.getTime());
    const 结束时 = 之后?.fromOwnerId ?? p.ownerId;
    if (结束时 !== p.ownerId) 出.set(p.id, { 现: p.ownerId, 结束时 });
  }
  return 出;
}

/**
 * 轻指纹：留痕条数 + 最近留痕时刻 + 已结束项目数 + 已结束项目最近更新；任何一样变了（新转让、结束、重开、转手改了负责人）就重读。
 * T-0747（12-22）：名单一开，任何提交后的下一次读组织都要付这一遍（全员付），原来三句、正式库副本约 0.1 秒。现在两句，改这里先看：
 * - 已结束项目那句只扫覆盖索引（迁移 20261221110000），所以只碰索引里有的三列：多取一个 id 就要整表扫，索引白加。
 *   写成裸 SQL 是为了 +"deletedAt"：不带加号时没有 stat4 的库会改走 Project_deletedAt_idx 逐行回表（索引列序为什么不迁就它，见迁移文件）；
 * - 留痕条数和最近时刻合成一句，走现有的 kind 索引（别给它加 (kind, at)，原因见迁移文件）；
 * - 留痕包 看已删：不然软删那层给每条留痕连一次项目表（7 万次）。数到已删项目的留痕只会多失效、不会漏：项目删 / 恢复由第二句认（裸 SQL 不过软删那层，带不带「没删」由 只看未删 传，读组织、算范围两条路各按自己的口径）
 */
async function 现指纹(db: 库, 只看未删: boolean): Promise<string> {
  const [留痕, [结束]] = await Promise.all([
    看已删(() => db.projectNodeLog.aggregate({ where: { kind: { in: ["transfer", "pool-release"] } }, _count: { at: true }, _max: { at: true } })),
    db.$queryRawUnsafe<{ n: unknown; u: unknown }[]>(`SELECT COUNT(*) AS n, MAX("updatedAt") AS u FROM "Project" WHERE "closedAt" IS NOT NULL${只看未删 ? ' AND +"deletedAt" IS NULL' : ""}`),
  ]);
  return `${留痕._count.at}|${留痕._max.at?.getTime() ?? 0}|${String(结束.n)}|${String(结束.u ?? 0)}`;
}

/** 在途：指纹判断 + 重读还没落地；期间同库指纹的并发读者共用这一条的 表（不各自再算指纹 2 句、再整批重读） */
type 条 = { 指纹: string | null; 库: string | null; 查于: number; 表: Promise<已结项转手表>; 在途: boolean; db: 库 };
const 全局 = globalThis as unknown as { __已结项转手缓存?: Map<string, 条> };
/** 缓存最多几份名单（每位收窄中的教练一份）：满了丢最老的 */
export const 转手缓存上限 = 32;
/** 库指纹没变时，轻指纹最多隔多久（毫秒）复查一次：期间连续请求不碰库；库指纹一变马上查轻指纹，不留陈旧窗 */
export const 转手指纹复查毫秒 = 3000;

/** 组织、规则、人员改了（visibility.ts 忘掉企业版范围 清本进程时一并调）别等它过期 */
export function 忘掉已结项转手缓存(): void {
  全局.__已结项转手缓存?.clear();
}

/**
 * 带缓存的读：同一名单、指纹没变就给上次那一份（同一份对象，调用方别改）。
 * 现时钟可注入（测试用固定时钟）；读失败不记。
 * 只看未删 = 传进来的 db 过不过软删那层：读组织用带限定的客户端（过，回收站里的不算），算范围用裸的（不过）。要和 db 一致；
 * 它也进缓存键：不然回收站里有已结束项目时两条路指纹不同、互相顶掉，来回重读，还会互拿对方那份
 */
export async function 取已结项转手(db: 库, 人们: readonly string[], 现时钟: () => number = Date.now, 取库指纹: () => string | null = 库指纹, 只看未删 = false): Promise<已结项转手表> {
  if (!人们.length) return new Map();
  const 缓存 = (全局.__已结项转手缓存 ??= new Map());
  const key = `${只看未删 ? "未删" : "全部"}|${[...new Set(人们)].sort().join(",")}`;
  const 旧条 = 缓存.get(key);
  // 在途的只给同一个 db 发起的读者共用（事务客户端读到的未提交数据不外传、全局在途也不灌进事务）；落定的表照旧共用
  const 有 = 旧条 && 旧条.在途 && 旧条.db !== db ? undefined : 旧条;
  const 现 = 现时钟();
  // 库指纹先于一切读取取：窗内库指纹没变 = 没有任何提交，旧表一定还对；变了（刚转手）就不能信窗，要查轻指纹。拿不到库指纹（null）每次都查，不留陈旧窗
  const 库 = 取库指纹();
  if (有 && 库 !== null && 有.库 === 库 && (有.在途 || 现 - 有.查于 < 转手指纹复查毫秒)) return 有.表;
  // 条目同步放进缓存（在 await 之前）：覆盖指纹判断和重读，并发读者拿同一个 Promise。忘掉缓存后这条不再被找到，下一次读另起一条
  const 条: 条 = { 指纹: null, 库, 查于: 现, 表: undefined as unknown as Promise<已结项转手表>, 在途: true, db };
  条.表 = (async () => {
    const 指纹 = await 现指纹(db, 只看未删);
    条.指纹 = 指纹;
    if (有 && 有.指纹 === 指纹) {
      try {
        return await 有.表;
      } catch {
        // 旧表读失败：往下重读
      }
    }
    return await 读已结项转手(db, 人们);
  })();
  缓存.delete(key);
  缓存.set(key, 条);
  while (缓存.size > 转手缓存上限) 缓存.delete(缓存.keys().next().value as string);
  条.表.then(
    () => {
      条.在途 = false;
    },
    () => {
      条.在途 = false;
      if (缓存.get(key) === 条) 缓存.delete(key);
    },
  );
  return 条.表;
}
