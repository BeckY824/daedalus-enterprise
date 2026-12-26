/**
 * 公海转回冷却 · 读库（E-926 二，底层；纯判断在 return-cooldown.ts）。只读，不写任何表，不新建表 / 列、不用迁移：
 * 名单从现有留痕推（CustomerOwnerLog、ProjectNodeLog，索引 customerId / projectId+at 够用，查询只带 id 集合）。
 * 合并客户：B 的换人记录整体改指留下那家（merge-moved-logs.ts），这里故意不去掉挪来的行：名单跟到留下那家。
 * 项目留痕不随客户合并挪（项目本身没动），不需要处理。
 *
 * 接入口清单（给「接入口」那一单；入口已按下面清单接上（见 入口清单-冷却.md）；入口调 取客户冷却 / 取项目冷却 → 冷却挡，挡住回 结果.原因）：
 *  客户换负责人
 *   - src/app/(app)/customers/actions.ts：assignSalesOwner（批量转、转让）、patchCustomer（改负责人那一格）
 *   - src/app/(app)/customers/handover-actions.ts：确认交接、改接手人（发起转让交接的入口同走 assignSalesOwner）
 *   - src/app/(app)/customers/pool-actions.ts：分配公海（上级分配；经上级 = true）；领取 / 查重领取也挡冷却（领取经上级 = false；查重领取自动挑人跳过冷却中的人，创建人豁免在冷却期内不放行）
 *   - src/lib/enterprise/offboard-handover.ts：发起平均交给（逐位客户跳过冷却中的接手人，谁都接不了的客户单列「需单独交接」；分完按每人实际拿到的那批再核）；平均接手人们（名单层只排除对这批客户全部都在冷却的人）；交接全部带筛选只核筛中的客户
 *   - src/lib/offboard-move.ts：离职转给接手人、离职带走一批客户（接手人换人；放进公海那一支不用）
 *   - src/lib/enterprise/customer-merge.ts：执行合并（合并后负责人会是名单里的人时拦或要先换人；预览 / 申请拦的原因 同步提示）
 *   - src/lib/project/new-cust-assign.ts、src/app/(app)/projects/actions.ts、src/app/(app)/customers/[id]/project-actions.ts：首页 AI 建档、新建向导指定负责人（走 assign-eta.ts 指定问题，同一个闸）
 *  项目换负责人
 *   - src/lib/project/db.ts：改项目（ownerId 变了那段，约 :742）、领取公海项目 / 领取公海项目们（本人领，经上级 = false，领公海项目准备 事务外查好）
 *   - src/app/(app)/pool/actions.ts：分配公海项目（经上级 = true）
 *   - src/app/(app)/leads/assign-actions.ts：分配线索（改分）、接手问题（src/lib/enterprise/lead-assign.ts）
 *   - src/app/(app)/leads/schedule-actions.ts：改定时分配、定时分配现在分
 *   - src/lib/enterprise/assign-eta.ts：指定问题（指定分配、定时、新建向导共用）
 *   - 自动分配挑人要直接跳过名单里的人：src/lib/enterprise/lead-assign.ts 自动候选人们 / 挑接手人；src/lib/enterprise/reply-overdue.ts 挑下一位（本来排除本轮超时过的人，名单更宽）
 *  领客户带公海项目（和 X-36 / M-公海-05 冲突，需用户口径已在方案里写明；设置 领客户项目留公海 默认开）
 *   - src/lib/carry-over-db.ts：带走公海项目（一次批量读 项目收回事件们 → 领客户项目应留公海 为真的留在公海；设置由调用方事务前读好传入，没传就用 tx 自己读那一行）；调用处 pool-actions.ts 领取 / 分配公海（公海客户出手 事务前读设置）、pool-link.ts 整包出公海 / 领客户带走公海项目
 *   - src/lib/enterprise/pool-assign-projects.ts：在事务里分公海项目们（分项目上下文.冷却 事务前读好；没传用 tx 读；循环前批量读一次项目收回事件们）
 *  不接：撤销放进公海 / 撤销领取 / 撤销分配（pool-undo.ts、auto-assign-undo.ts、owner-log-db.ts 还原进公海前负责人，撤销不算交回）；超时自动转下一位这一步本身不新增接入口（挑人时跳过冷却中的人，挡在 src/app/(app)/leads/assign-actions.ts 自动挑人处，见上「自动分配挑人」）
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { getSetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { 能力 } from "@/lib/capability";
import { 原负责人回避 } from "@/lib/project/pool-owner";
import { 项目在公海 } from "@/lib/project/pool-cond";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";
import { 冷却起点, 还在冷却 } from "./pool-cooldown";
import {
  导入入池理由,
  冷却设置键, 解析冷却设置, 冷却挡, 客户留痕转事件, 项目留痕转事件, 补认导入入池,
  type 冷却设置, type 冷却结果, type 收回事件,
} from "./return-cooldown";

/**
 * 读设置。事务里要读就传 db = tx：走事务自己的连接直接查那一行，不走 getSetting（缓存失效时它走全局 prisma，
 * 事务占着唯一连接会等到超时）。事务外不传，走缓存
 */
export async function 读冷却设置(db?: Pick<Prisma.TransactionClient, "setting">): Promise<冷却设置> {
  if (!db) return 解析冷却设置(await getSetting<unknown>(冷却设置键));
  const 行 = await db.setting.findUnique({ where: { key: 冷却设置键 }, select: { value: true } });
  let 值: unknown = null;
  try { 值 = 行 ? JSON.parse(行.value) : null; } catch { 值 = null; }
  return 解析冷却设置(值);
}

/** 一批客户各自的收回事件（没有的不在 Map 里）。包看全部：被收回的人本来就看不到这些客户，读留痕不能被可见范围挡住。只看人：只要从他手里收回的 */
export async function 客户收回事件们(db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow">, 客户ids: readonly string[], 只看人?: string): Promise<Map<string, 收回事件[]>> {
  const 原行们 = await 看全部(() => 分段查([...new Set(客户ids)], (段) => db.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: { in: ["pool-release", "overdue-assign"] }, fromOwnerId: 只看人 ?? { not: null } }, select: { customerId: true, kind: true, userId: true, fromOwnerId: true, at: true, reason: true } }), { 每段: 400 }));
  // 老数据补认导入入池：只查「reason 空的 pool-release」那几位客户的导入账本时刻
  const 待认 = [...new Set(原行们.filter((r) => r.kind === "pool-release" && !r.reason).map((r) => r.customerId))];
  const 导入写入时刻 = new Map<string, Date[]>();
  if (待认.length) {
    const 账 = await 看全部(() => 分段查(待认, (段) => db.entImportRow.findMany({ where: { entity: "customer", targetId: { in: 段 } }, select: { targetId: true, createdAt: true } }), { 每段: 400 }));
    for (const a of 账) 导入写入时刻.set(a.targetId, [...(导入写入时刻.get(a.targetId) ?? []), a.createdAt]);
  }
  const 行们 = 补认导入入池(原行们, 导入写入时刻);
  const 出 = new Map<string, 收回事件[]>();
  for (const r of 行们) {
    const 事 = 客户留痕转事件([r]);
    if (事.length) 出.set(r.customerId, [...(出.get(r.customerId) ?? []), ...事]);
  }
  return 出;
}

/**
 * 粗筛用的 SQL 片段：这些客户、项目上有没有从某人手里收回的留痕（只问有没有，不看天数、撤销、导入；有才走上下两个函数细判）。
 * 和 客户收回事件们 / 项目收回事件们 认同样的留痕，只多不少；并进页面本来就要发的那一句里，不另加查询。参数顺序：客户子句的、人、项目子句的、人
 */
export const 有收回痕SQL = (客户: string, 项目: string): string =>
  `(EXISTS (SELECT 1 FROM "CustomerOwnerLog" o WHERE o."customerId" IN (${客户}) AND o."fromOwnerId" = ? AND o."kind" IN ('pool-release', 'overdue-assign'))` +
  ` OR EXISTS (SELECT 1 FROM "ProjectNodeLog" n WHERE n."projectId" IN (${项目}) AND n."fromOwnerId" = ? AND n."kind" IN ('pool-release', 'transfer')))`;

/**
 * 某人此刻还在 90 天回避期里的那几个（客户 / 项目 id）：看不看得到都用这一把尺——留痕认人，天数按北京自然日（pool-cooldown.ts，不读「冷却天数」设置）。
 * 复盘、X³ 收正文（cooldown-talk-hide.ts）和创建人可见名单（回避期中的创建客户）共用
 */
export function 回避期中的(事件们: ReadonlyMap<string, readonly 收回事件[]>, 人: string, 设置: 冷却设置, 现在: Date): string[] {
  return [...回避期起点(事件们, 人, 设置, 现在).keys()];
}
/** 同上，另带最近一次从他手里收回的时刻（留痕 CustomerOwnerLog.at / ProjectNodeLog.at）：沟通只收这一刻以前写的（T-0804） */
export function 回避期起点(事件们: ReadonlyMap<string, readonly 收回事件[]>, 人: string, 设置: 冷却设置, 现在: Date): Map<string, number> {
  const 出 = new Map<string, number>();
  for (const [id, 们] of 事件们) for (const e of 们) {
    if (e.人 === 人 && !e.已撤销 && (e.方式 !== "超时转走" || 设置.超时转走也记) && 还在冷却(e.at, 现在)) 出.set(id, Math.max(出.get(id) ?? 0, e.at.getTime()));
  }
  return 出;
}

/**
 * 他创建、现由别人负责的客户里，他自己还在回避期的那几位（P-公海-04「回避优先于创建人能看」，T-0796）：不进创建人只读名单。
 * 转让给同事的没有收回留痕，不受影响。db 传底层 defaultClient：算可见范围时调，不能走带限定的 prisma（设置也从 db 直接读）
 */
export async function 回避期中的创建客户(db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow" | "setting">, 人: string, 客户ids: readonly string[], 现在: Date = new Date()): Promise<Set<string>> {
  if (!客户ids.length || !原负责人回避()) return new Set();
  const 事件们 = await 客户收回事件们(db, 客户ids, 人);
  return new Set(事件们.size ? 回避期中的(事件们, 人, await 读冷却设置(db), 现在) : []);
}

/**
 * 这批项目里他本人还在回避期的那几个（E-978 第 5 条、E-857 二，T-0804）：市场成员自己建的不算（E-855 / E-857），现在又是他负责的不算。
 * 沟通收正文（cooldown-talk-hide.ts）、客户页创建人项目摘要（project-zone.ts）共用
 */
export function 项目层回避(项目们: readonly { id: string; ownerId: string; creatorId: string; pooledAt: Date | null }[], 冷项目: ReadonlySet<string>, 人: string, 市场成员: boolean): Set<string> {
  return new Set(项目们.filter((p) => 冷项目.has(p.id) && (p.pooledAt || p.ownerId !== 人) && !(市场成员 && p.creatorId === 人)).map((p) => p.id));
}
export async function 回避期中的项目(人: string, 项目们: Parameters<typeof 项目层回避>[0], 市场成员: boolean, 现在: Date = new Date()): Promise<Set<string>> {
  if (!项目们.length || !原负责人回避()) return new Set();
  const 事件们 = await 项目收回事件们(prisma, 项目们.map((p) => p.id));
  return 事件们.size ? 项目层回避(项目们, new Set(回避期中的(事件们, 人, await 读冷却设置(), 现在)), 人, 市场成员) : new Set();
}

/** 创建人名单（visibility.ts 创建人客户编号）分两份：名单 = 能看的，冷却 = 本人还在回避期、不给看的（名单过上限退回按关联写的条件时要去掉它们） */
export async function 分出回避期(db: Parameters<typeof 回避期中的创建客户>[0], 人: string, 建的: string[]): Promise<{ 名单: string[]; 冷却: string[] }> {
  const 冷 = await 回避期中的创建客户(db, 人, 建的);
  return { 名单: 建的.filter((c) => !冷.has(c)), 冷却: [...冷] };
}

/** 一批项目各自的收回事件 */
export async function 项目收回事件们(db: Pick<Prisma.TransactionClient, "projectNodeLog">, 项目ids: readonly string[]): Promise<Map<string, 收回事件[]>> {
  const 行们 = await 看全部(() => 分段查([...new Set(项目ids)], (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, fromOwnerId: { not: null }, OR: [{ kind: "pool-release" }, { kind: "transfer", userId: 系统.id, reason: { contains: 超时自动转理由 } }] }, select: { projectId: true, kind: true, userId: true, fromOwnerId: true, at: true, reason: true } }), { 每段: 400 }));
  const 出 = new Map<string, 收回事件[]>();
  for (const r of 行们) {
    const 事 = 项目留痕转事件([r]);
    if (事.length) 出.set(r.projectId, [...(出.get(r.projectId) ?? []), ...事]);
  }
  return 出;
}

/** 入口用：这位客户能不能交给 新负责人（读库 + 冷却挡）。设置、现在由调用方传（一批客户只读一次设置） */
export async function 取客户冷却(db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow">, 客户id: string, 新负责人id: string, 现在: Date, 设置: 冷却设置, 经上级 = false): Promise<冷却结果 | null> {
  const 事件 = (await 客户收回事件们(db, [客户id])).get(客户id) ?? [];
  return 冷却挡({ 类: "客户", 事件, 经上级 }, 新负责人id, 现在, 设置);
}

export async function 取项目冷却(db: Pick<Prisma.TransactionClient, "projectNodeLog">, 项目id: string, 新负责人id: string, 现在: Date, 设置: 冷却设置, 经上级 = false): Promise<冷却结果 | null> {
  const 事件 = (await 项目收回事件们(db, [项目id])).get(项目id) ?? [];
  return 冷却挡({ 类: "项目", 事件, 经上级 }, 新负责人id, 现在, 设置);
}

/**
 * 接入口用的整套闸（E-926 二 接入口）：读设置 + 读名单 + 冷却挡，回 null = 放行，回字符串 = 提示（只写剩余天数）。
 * 尽量在事务外调（读库不占事务的唯一连接）；一定要在事务里调的传 db = tx 和 设置（调用方事务前读好；不传设置会走全局缓存读，缓存失效时占着连接会等到超时）；批量时一批只读一次设置、一次名单，回第一条被挡的。
 * 经上级：默认按「操作人不是现负责人」算（本人转让不算上级）；调用方知道更准的传进来。
 * 先回收暂停、再冷却：调用方把 回收暂停问题 放前面，这里只管冷却。客户公海能力没开不挡。
 */
export async function 客户冷却问题(客户ids: readonly string[], 新负责人id: string, 操作人id: string | null, 现在: Date = new Date(), 经上级?: boolean, db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow" | "customer" | "user"> = prisma, 传入设置?: 冷却设置): Promise<string | null> {
  return (await 客户冷却问题们(客户ids, 新负责人id, 操作人id, 现在, 经上级, db, 传入设置)).values().next().value ?? null;
}

/** 同上，挡住的全给出来（客户 id → 提示）：批量被挡时要说清是哪几位（T-1217） */
export async function 客户冷却问题们(客户ids: readonly string[], 新负责人id: string, 操作人id: string | null, 现在: Date = new Date(), 经上级?: boolean, db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow" | "customer" | "user"> = prisma, 传入设置?: 冷却设置): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!能力("customer-pool") || !新负责人id || !客户ids.length) return 出;
  const 设置 = 传入设置 ?? (await 读冷却设置());
  const 事件们 = await 客户收回事件们(db, 客户ids);
  const 有 = [...事件们.keys()].filter((id) => 事件们.get(id)!.some((e) => e.人 === 新负责人id));
  if (!有.length) return 出;
  const 现 = new Map((await 分段查(有, (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }), { 每段: 400 })).map((c) => [c.id, c.salesOwnerId]));
  const 名 = await 名字of(db, 新负责人id);
  for (const id of 有) {
    if (现.get(id) === 新负责人id) continue; // 没换人（还是他自己）不算
    const r = 冷却挡({ 类: "客户", 事件: 事件们.get(id)!, 经上级: 经上级 ?? 现.get(id) !== 操作人id, 本人: 操作人id === 新负责人id }, 新负责人id, 现在, 设置, 名);
    if (r) 出.set(id, r.原因);
  }
  return 出;
}

/**
 * 项目换负责人要看的两份名单（T-0975，E-978 第 5 条、E-989 第 5 条）：项目自己的收回事件 + 所在客户的收回事件。
 * 放掉客户的人，90 天内也不能拿到这位客户名下后来新建的项目（如别人领走客户时系统补的培育项目）。一批 id 各查一次，不逐个查
 */
export type 项目冷却底 = {
  项目: ReadonlyMap<string, 收回事件[]>;
  客户: ReadonlyMap<string, 收回事件[]>;
  行: ReadonlyMap<string, { ownerId: string; customerId: string; 客户负责人: string; 客户在公海: boolean }>;
};
type 读项目冷却库 = Pick<Prisma.TransactionClient, "projectNodeLog" | "project" | "user" | "customerOwnerLog" | "entImportRow">;
export async function 读项目冷却底(db: 读项目冷却库, 项目ids: readonly string[]): Promise<项目冷却底> {
  // 包看全部：被挡的人多半看不到这些项目，看不到不能当成没有名单
  const 行们 = await 看全部(() => 分段查([...new Set(项目ids)], (段) => db.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, customerId: true, customer: { select: { salesOwnerId: true, pool: { select: { customerId: true } } } } } }), { 每段: 400 }));
  return {
    项目: await 项目收回事件们(db, 项目ids),
    客户: await 客户收回事件们(db, 行们.map((p) => p.customerId)),
    行: new Map(行们.map((p) => [p.id, { ownerId: p.ownerId, customerId: p.customerId, 客户负责人: p.customer.salesOwnerId, 客户在公海: !!p.customer.pool }])),
  };
}

/**
 * 这批项目里哪几个不能交给 新负责人、各自的提示（没挡的不在 Map 里）。项目换负责人的唯一判定：先看项目自己的名单，再看所在客户的名单。
 * 客户自己也在公海的，项目跟着客户整包走，话说客户那一句。已经是他负责的项目不算换人；客户现在就归他的（导入改的、上级放行分回的），客户那份名单不再挡
 */
export async function 项目冷却问题们(项目ids: readonly string[], 新负责人id: string, 操作人id: string | null, 现在: Date = new Date(), 经上级?: boolean, db: 读项目冷却库 = prisma, 传入设置?: 冷却设置, 预读?: 项目冷却底): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!能力("customer-pool") || !新负责人id || !项目ids.length) return 出;
  const 设置 = 传入设置 ?? (await 读冷却设置());
  const 底 = 预读 ?? (await 读项目冷却底(db, 项目ids));
  const 有他 = (们: readonly 收回事件[] | undefined) => !!们?.some((e) => e.人 === 新负责人id);
  let 名: string | null | undefined;
  for (const id of new Set(项目ids)) {
    const p = 底.行.get(id);
    if (p?.ownerId === 新负责人id) continue;
    const 项 = 底.项目.get(id);
    const 客 = p && p.客户负责人 !== 新负责人id ? 底.客户.get(p.customerId) : undefined;
    if (!有他(项) && !有他(客)) continue;
    if (名 === undefined) 名 = await 名字of(db, 新负责人id);
    const 上 = 经上级 ?? p?.ownerId !== 操作人id;
    const 本人 = 操作人id === 新负责人id;
    const r = 冷却挡({ 类: "项目", 事件: 项 ?? [], 经上级: 上, 本人 }, 新负责人id, 现在, 设置, 名) ?? 冷却挡({ 类: p?.客户在公海 ? "客户" : "项目的客户", 事件: 客 ?? [], 经上级: 上, 本人 }, 新负责人id, 现在, 设置, 名);
    if (r) 出.set(id, r.原因);
  }
  return 出;
}

/** 同上，只要第一条提示；都放行 = null */
export async function 项目冷却问题(...参: Parameters<typeof 项目冷却问题们>): Promise<string | null> {
  return [...(await 项目冷却问题们(...参)).values()][0] ?? null;
}

/**
 * 他看不到的那几个公海项目（T-0975，「看不到、领不回」的看不到）：项目在公海、所在客户还在他的 90 天冷却里、客户现在归别人。
 * 客户自己也在公海的不在这里：那边项目跟着客户走现行的回避。先圈一次（导入入池的、设置里不记的超时转走在这句就去掉），
 * 再用和领取同一份名单细认（老数据的导入要对账本才认得出），不逐行查，也不先截断。
 *
 * 圈的那句是原生 SQL：放掉过几千位客户的人，Prisma 关联条件要三四百毫秒，从留痕按人起头十毫秒左右（CROSS JOIN 钉住先后）。
 * 只看这几个项目时反过来从项目起头。种类走参数：'pool-release' 写进 SQL 会被 只读SQL() 当成写。
 */
type 冷客库 = Pick<Prisma.TransactionClient, "$queryRawUnsafe" | "customerOwnerLog" | "entImportRow" | "setting">;
type 冷客行 = { id: string; creatorId: string; customerId: string };

async function 圈冷客项目(db: 冷客库, 人: string, 只看?: readonly string[], 缓存设置 = false): Promise<{ 冷: 冷客行[]; 误圈客户: string[]; 起点: Date; 超时也记: boolean }> {
  const 现在 = new Date();
  const 起点 = 冷却起点(现在);
  const 设置 = await 读冷却设置(缓存设置 ? undefined : db);
  const 超时也记 = 设置.超时转走也记;
  const 种类 = ["pool-release", ...(超时也记 ? ["overdue-assign"] : [])];
  const 查 = (段?: string[]) => {
    const 从 = 段
      ? `"Project" p CROSS JOIN "Customer" c ON c."id" = p."customerId" CROSS JOIN "CustomerOwnerLog" o ON o."customerId" = c."id"`
      : `"CustomerOwnerLog" o CROSS JOIN "Customer" c ON c."id" = o."customerId" CROSS JOIN "Project" p ON p."customerId" = c."id"`;
    return db.$queryRawUnsafe<冷客行[]>(
      `SELECT DISTINCT p."id" AS "id", p."creatorId" AS "creatorId", p."customerId" AS "customerId" FROM ${从}` +
        ` WHERE o."fromOwnerId" = ? AND o."kind" IN (${种类.map(() => "?").join(",")}) AND o."at" >= ? AND (o."reason" IS NULL OR o."reason" <> ?)` +
        ` AND c."salesOwnerId" <> ? AND NOT EXISTS (SELECT 1 FROM "CustomerPool" k WHERE k."customerId" = c."id")` +
        ` AND p."pooledAt" IS NOT NULL AND p."deletedAt" IS NULL${段 ? ` AND p."id" IN (${段.map(() => "?").join(",")})` : ""}`,
      人, ...种类, 起点.getTime(), 导入入池理由, 人, ...(段 ?? []),
    );
  };
  const 行 = 只看 ? await 分段查([...new Set(只看)], 查, { 每段: 400 }) : await 查();
  if (!行.length) return { 冷: [], 误圈客户: [], 起点, 超时也记 };
  const 冷客 = new Set(回避期中的(await 客户收回事件们(db, 行.map((p) => p.customerId), 人), 人, 设置, 现在));
  return { 冷: 行.filter((p) => 冷客.has(p.customerId)), 误圈客户: [...new Set(行.map((p) => p.customerId))].filter((c) => !冷客.has(c)), 起点, 超时也记 };
}

export async function 冷却客户的公海项目(db: 冷客库, 人: string, 只看?: readonly string[]): Promise<{ id: string; creatorId: string }[]> {
  if (!能力("customer-pool") || !原负责人回避()) return [];
  return (await 圈冷客项目(db, 人, 只看, true)).冷.map((p) => ({ id: p.id, creatorId: p.creatorId }));
}

/**
 * 算可见范围用：上面那份 id，加上回避名单过上限时要带的条件（和名单同一口径）。
 * 自己没过上限就带细认过的 id；自己也过了才按列写，把细认出是老数据导入的那几位客户排除掉（最多排 400 位：一句的参数有上限）
 */
export async function 冷却客户的公海项目带条件(db: 冷客库, 人: string, 上限: number): Promise<{ ids: string[]; 条件?: Prisma.ProjectWhereInput }> {
  if (!能力("customer-pool") || !原负责人回避()) return { ids: [] };
  const { 冷, 误圈客户, 起点, 超时也记 } = await 圈冷客项目(db, 人);
  const ids = 冷.map((p) => p.id);
  if (!ids.length) return { ids };
  if (ids.length <= 上限) {
    const 或: Prisma.ProjectWhereInput[] = [];
    for (const 段 of 分片(ids)) 或.push({ id: { in: 段 } });
    return { ids, 条件: { OR: 或 } };
  }
  const 且: Prisma.ProjectWhereInput[] = [{
    ...项目在公海,
    customer: { is: { pool: { is: null }, salesOwnerId: { not: 人 }, ownerLogs: { some: { fromOwnerId: 人, kind: 超时也记 ? { in: ["pool-release", "overdue-assign"] } : "pool-release", at: { gte: 起点 }, OR: [{ reason: null }, { reason: { not: 导入入池理由 } }] } } } },
  }];
  for (const 段 of 分片(误圈客户.slice(0, 400))) 且.push({ customerId: { notIn: 段 } });
  return { ids, 条件: { AND: 且 } };
}

async function 名字of(db: Pick<Prisma.TransactionClient, "user">, id: string): Promise<string | null> {
  return (await db.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
}

/** 自动挑人用：项目 / 客户的冷却名单里、此刻还在冷却的人（挑人时整批跳过）；设置里没开或没人返回空集 */
export async function 项目冷却中的人们(项目id: string, 现在: Date = new Date(), db: Pick<Prisma.TransactionClient, "projectNodeLog"> = prisma): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!能力("customer-pool")) return 出;
  const 设置 = await 读冷却设置();
  const 事件 = (await 项目收回事件们(db, [项目id])).get(项目id) ?? [];
  for (const 人 of new Set(事件.map((e) => e.人))) if (冷却挡({ 类: "项目", 事件 }, 人, 现在, 设置)) 出.add(人);
  return 出;
}
export async function 客户冷却中的人们(客户id: string, 现在: Date = new Date(), db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow"> = prisma): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!能力("customer-pool")) return 出;
  const 设置 = await 读冷却设置();
  const 事件 = (await 客户收回事件们(db, [客户id])).get(客户id) ?? [];
  for (const 人 of new Set(事件.map((e) => e.人))) if (冷却挡({ 类: "客户", 事件 }, 人, 现在, 设置)) 出.add(人);
  return 出;
}

/** 离职交接「全部」：名单在确认那一刻才分拣，这里按他此刻名下的客户 + 项目整批核（调用方：发起、改接手人、确认） */
export async function 名下冷却问题(原负责人id: string, 接手人id: string, 操作人id: string | null, 现在: Date = new Date(), 经上级 = true, 仅客户?: readonly string[]): Promise<string | null> {
  if (!能力("customer-pool")) return null;
  // 仅客户 = 带筛选的「全部交给」：只交筛中的客户，不带项目，只核这几位
  if (仅客户) return 客户冷却问题(仅客户, 接手人id, 操作人id, 现在, 经上级);
  const 客户们 = (await prisma.customer.findMany({ where: { salesOwnerId: 原负责人id }, select: { id: true } })).map((c) => c.id);
  const 项目们 = (await prisma.project.findMany({ where: { ownerId: 原负责人id }, select: { id: true } })).map((p) => p.id);
  return (await 客户冷却问题(客户们, 接手人id, 操作人id, 现在, 经上级)) ?? (await 项目冷却问题(项目们, 接手人id, 操作人id, 现在, 经上级));
}

/** 一批客户各自此刻还在冷却的人（客户 id → 人们；没人冷却的客户不在 Map 里）。离职平均移交逐位客户挑接手人用。设置可由调用方事务前读好传入 */
export async function 客户冷却表(客户ids: readonly string[], 现在: Date = new Date(), db: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entImportRow"> = prisma, 传入设置?: 冷却设置, 经上级 = false): Promise<Map<string, Set<string>>> {
  const 出 = new Map<string, Set<string>>();
  if (!能力("customer-pool") || !客户ids.length) return 出;
  const 设置 = 传入设置 ?? (await 读冷却设置());
  for (const [id, 事件] of await 客户收回事件们(db, 客户ids)) {
    const 人们 = new Set<string>();
    for (const 人 of new Set(事件.map((e) => e.人))) if (冷却挡({ 类: "客户", 事件, 经上级 }, 人, 现在, 设置)) 人们.add(人);
    if (人们.size) 出.set(id, 人们);
  }
  return 出;
}
