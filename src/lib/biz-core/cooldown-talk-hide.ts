/**
 * 原负责人回避期内，自己回看沟通时收起正文（T-0771；E-978 第 5 条、E-1542「条数照算」、P-公海-04 名单经过别人的手洗不掉）。
 * 全站唯一判定处（T-0804）：复盘、X³、客户页、项目页、列表、名单、附件、简报经 pool-line-scope.ts 走到这里，导出、企业背调（research/ent-store.ts）直接调。只说哪几条要收，行和条数由调用处照旧给。
 * 谁在回避期认留痕（return-cooldown-db.ts，领走后还在、已排除导入入池），天数读「冷却天数」设置、按北京自然日（pool-cooldown.ts；默认第 89 天收、第 90 天给）：
 * 和客户页、项目页看不看得到同一把尺。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 回避豁免 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import { 创建人算市场成员 } from "@/lib/biz-core/creator-market";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 回避期起点, 客户收回事件们, 有收回痕SQL, 项目层回避, 项目收回事件们, 读冷却设置 } from "@/lib/biz-core/return-cooldown-db";

export const 冷却内容不显示 = "客户或项目已退回公海或被收回，冷却期内不显示内容";

export type 沟通行 = { id: string; /** 记录人 */ ownerId: string | null; customerId: string | null; /** 不在沟通表里的（企业背调，T-0841）自带写入时刻；沟通不传，这里自己查 */ 写于?: Date };

/** 沟通挂的项目：判回避、判别线都要 */
export type 挂的项目 = { 项目: string; /** 项目在公海 */ 项目在公海: boolean; 项目客户: string; 项目客户在公海: boolean };
/** 有收回 = 这些客户、项目上有从他手里收回的留痕（粗筛，没有就不用细判回避） */
export type 沟通底 = { 挂: Map<string, 挂的项目>; /** 这些沟通的客户里在公海的 */ 公海客户: Set<string>; 有收回: boolean };

/**
 * 判这批沟通要用的底，不管多少条都是一句 SQL（T-0804：客户页、列表的查询句数有上限）。
 * 挂在哪个项目自己查、不让调用处传：带可见范围的查询里，他回避中的项目会读成「没挂项目」（my_recap 就是），刚好漏掉要收的
 */
export async function 读沟通底(我id: string, 行们: readonly 沟通行[]): Promise<沟通底> {
  const 沟通 = JSON.stringify([...new Set(行们.map((f) => f.id))]), 客户 = JSON.stringify([...new Set(行们.flatMap((f) => (f.customerId ? [f.customerId] : [])))]);
  const rows = await prisma.$queryRawUnsafe<{ t: string; f: string; p: string; hai: unknown; c: string; khai: unknown }[]>(
    `SELECT '挂' AS t, lk."followUpId" AS f, lk."projectId" AS p, (p."pooledAt" IS NOT NULL) AS hai, p."customerId" AS c, EXISTS (SELECT 1 FROM "CustomerPool" cp WHERE cp."customerId" = p."customerId") AS khai
     FROM "FollowUpProject" lk JOIN "Project" p ON p."id" = lk."projectId" WHERE lk."followUpId" IN (SELECT value FROM json_each(?))
     UNION ALL SELECT '海', '', '', 0, cp."customerId", 0 FROM "CustomerPool" cp WHERE cp."customerId" IN (SELECT value FROM json_each(?))
     UNION ALL SELECT '痕', '', '', 0, '', 0 WHERE ${有收回痕SQL("SELECT value FROM json_each(?)", `SELECT x."projectId" FROM "FollowUpProject" x WHERE x."followUpId" IN (SELECT value FROM json_each(?))`)}`,
    沟通, 客户, 客户, 我id, 沟通, 我id,
  );
  return {
    挂: new Map(rows.flatMap((r) => (r.t !== "挂" ? [] : [[r.f, { 项目: r.p, 项目在公海: Number(r.hai) === 1, 项目客户: r.c, 项目客户在公海: Number(r.khai) === 1 }] as const]))),
    公海客户: new Set(rows.flatMap((r) => (r.t === "海" ? [r.c] : []))),
    有收回: rows.some((r) => r.t === "痕"),
  };
}

/** 这个人用不用判回避：总管理、系统管理员、按线只读的不用 */
export const 要判回避 = async (我: 谁 | undefined): Promise<boolean> => !!我 && 原负责人回避() && !(await 回避豁免(我));

/**
 * 这一页沟通里，看的人要收起正文的那几条（沟通 id）：
 * - 他放回的客户 / 项目还在公海：那位客户 / 那个项目上的全部行，不管谁写的；
 *   别人领走后又放回公海的也照收：他自己的冷却没满，经别人的手洗不掉（P-公海-04）；
 * - 已被别人领走，或超时转给了下一位：只收他自己写的（他可能是接手人的上级，下属写的照给），而且只收放回那一刻及以前写的：
 *   之后又被邀进项目组新写的照给、照传附件。放回时刻 = 收回留痕的 at，放回过几次取最近一次；写入时刻 = FollowUp.createdAt（不是可以自己填的发生时间），查不到的照收。
 *   只有导入建的那些，取发生时间和写入时刻里早的那个比（T-0829）：它们的写入时刻是导入那一刻，放回后才导入的旧话会被当成新写的。
 *   手写的不这样比：记一笔本来就常补前几天的，发生时间一早就会把他进组后自己刚写的收掉。
 * 他现在又是负责人的不收。市场成员自己建的：项目那一层不收（同 team-scope.ts 创建人豁免）；客户那一层只在客户已不在公海时不收，还在公海照收（T-0804，E-585 / E-855 / E-857）。
 * 底 = 调用处已经读好的，不给就自己读
 */
export async function 冷却收起的沟通(我: 谁 | undefined, 行们: readonly 沟通行[], 现在: Date = new Date(), 底?: 沟通底): Promise<Set<string>> {
  const 收 = new Set<string>();
  if (!我 || !行们.length || !(await 要判回避(我))) return 收;
  const { 挂, 有收回 } = 底 ?? (await 读沟通底(我.id, 行们));
  if (!有收回) return 收;
  const 客户ids = [...new Set(行们.flatMap((f) => (f.customerId ? [f.customerId] : [])))];
  const 项目ids = [...new Set(行们.flatMap((f) => 挂.get(f.id)?.项目 ?? []))];
  const [设置, 客户事件, 项目事件] = await Promise.all([读冷却设置(), 客户收回事件们(prisma, 客户ids), 项目收回事件们(prisma, 项目ids)]);
  const 客起 = 回避期起点(客户事件, 我.id, 设置, 现在), 项起 = 回避期起点(项目事件, 我.id, 设置, 现在);
  const 冷客户 = [...客起.keys()];
  if (!客起.size && !项起.size) return 收;
  // 他本来就可能看不到这些客户、项目，读现状不能被可见范围挡住。项目读这一页全部的：冷客户上的行也要看项目现在是不是他负责
  const [客户们, 项目们, org] = await Promise.all([
    看全部(() => 分段查(冷客户, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } }, creator: { select: { userId: true } } } }))),
    看全部(() => 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true } }))),
    权限组织(),
  ]);
  const 市场成员 = 创建人算市场成员(org, 我.id);
  type 收法 = "全部" | "自己写的";
  const 客户收 = new Map<string, 收法>(客户们.flatMap((c): [string, 收法][] => (c.pool ? [[c.id, "全部"]] : c.salesOwnerId === 我.id || (市场成员 && c.creator?.userId === 我.id) ? [] : [[c.id, "自己写的"]])));
  const 我负责的项目 = new Set(项目们.filter((p) => !p.pooledAt && p.ownerId === 我.id).map((p) => p.id));
  const 避 = 项目层回避(项目们, new Set(项起.keys()), 我.id, 市场成员);
  const 项目收 = new Map<string, 收法>(项目们.flatMap((p): [string, 收法][] => (避.has(p.id) ? [[p.id, p.pooledAt ? "全部" : "自己写的"]] : [])));
  const 比时刻 = new Map<string, number>(); // 自己写的 → 收到哪一刻为止（客户、项目两层都收的取晚的）
  for (const f of 行们) {
    const 项 = 挂.get(f.id)?.项目;
    const 客法 = f.customerId ? 客户收.get(f.customerId) : undefined;
    const 项法 = 项 ? 项目收.get(项) : undefined, 客法2 = 客法 === "自己写的" && 项 && 我负责的项目.has(项) ? undefined : 客法;
    if (项法 === "全部" || 客法2 === "全部") 收.add(f.id);
    else if (f.ownerId === 我.id && (项法 || 客法2)) 比时刻.set(f.id, Math.max(项法 ? 项起.get(项!)! : 0, 客法2 ? 客起.get(f.customerId!)! : 0));
  }
  if (!比时刻.size) return 收;
  const 自带 = new Map(行们.flatMap((f) => (f.写于 ? [[f.id, f.写于.getTime()] as const] : [])));
  const 行 = await 看全部(() => 分段查([...比时刻.keys()].filter((id) => !自带.has(id)), (段) => prisma.followUp.findMany({ where: { id: { in: 段 } }, select: { id: true, createdAt: true, occurredAt: true } })));
  const 写于 = new Map([...自带, ...行.map((f) => [f.id, f.createdAt.getTime()] as const)]);
  // 放回后写进库、发生在放回前的，才要问是不是导入建的（平常没有这种行，不多查）
  const 疑 = 行.filter((f) => f.createdAt.getTime() > 比时刻.get(f.id)! && f.occurredAt.getTime() <= 比时刻.get(f.id)!).map((f) => f.id);
  for (const r of await 分段查(疑, (段) => prisma.entImportRow.findMany({ where: { entity: "followup", kind: "create", targetId: { in: 段 } }, select: { targetId: true } }))) 收.add(r.targetId);
  for (const [id, 到] of 比时刻) if ((写于.get(id) ?? 0) <= 到) 收.add(id);
  return 收;
}
