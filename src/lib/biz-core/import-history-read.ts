/** 导入历史：待补的客户 / 项目和放回时的小标（T-1798） */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 历史分析留痕人 } from "@/lib/project-core/system-created";
import { 历史待补候选条件 } from "@/lib/project-core/import-history";
import { 取小标上线时刻 } from "@/lib/pending-claim-start";
import { 是有效沟通, 不是沟通的类型 } from "@/lib/biz-core/effective-follow";
import { 读占位词 } from "@/lib/biz-core/judge-words";
import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 读附件 } from "@/lib/biz-core/follow-attach-enroll";
import { 同号标题 } from "@/lib/project-core/same-number-mark";
import { 离职理由们, 系统操作人 } from "@/lib/biz-core/leave-reasons";

export type 库 = Pick<Prisma.TransactionClient, "project" | "followUp">;

const 块 = 400;

export const 分块 = <T,>(a: readonly T[]): T[][] => Array.from({ length: Math.ceil(a.length / 块) }, (_, i) => a.slice(i * 块, i * 块 + 块));

/**
 * 历史待补现在还算的项目（id + 负责人）：候选（import-history.ts 历史待补候选条件，可再限定在 ids / ownerIds 里）里，
 * 剔掉「负责人本人在这位客户名下记过有效沟通」的（E-577：算他本人客户、补上就撤标；记录人 = 项目负责人、过 是有效沟通，同 reply-overdue.ts 负责人跟过的，
 * 任何时候、挂哪条项目都算）。Prisma where 引用不了记录人 = 项目负责人，所以先取候选、再分段查沟通、在内存里判；IN 一段不超过 块 个（两个 IN 合起来 < 999）
 */
export async function 历史待补集合(限: { ids?: readonly string[]; ownerIds?: readonly string[] }, db: 库 = prisma): Promise<{ id: string; ownerId: string }[]> {
  const 候选: { id: string; ownerId: string; customerId: string }[] = [];
  const 查候选 = (额外: Prisma.ProjectWhereInput) => 看全部(() => db.project.findMany({ where: { ...历史待补候选条件, ...额外 }, select: { id: true, ownerId: true, customerId: true } }));
  if (限.ids) for (const 组 of 分块(限.ids)) 候选.push(...(await 查候选({ id: { in: 组 } })));
  else if (限.ownerIds) for (const 组 of 分块(限.ownerIds)) 候选.push(...(await 查候选({ ownerId: { in: 组 } })));
  else 候选.push(...(await 查候选({})));
  const 有 = 候选.filter((p) => p.ownerId);
  if (!有.length) return [];
  const 词 = await 读占位词();
  const 跟过 = new Set<string>();
  for (const 组 of 分块(有)) {
    const 沟通们 = await 看全部(() => db.followUp.findMany({
      where: {
        customerId: { in: [...new Set(组.map((p) => p.customerId))] }, ownerId: { in: [...new Set(组.map((p) => p.ownerId))] },
        deletedAt: null, type: { notIn: [...不是沟通的类型] }, NOT: { title: { startsWith: 同号标题 } },
      },
      select: { id: true, customerId: true, ownerId: true, type: true, title: true, content: true, createdAt: true, dup: { select: { followUpId: true } }, projectNode: { select: { node: true } } },
    }));
    const 附们 = await 看全部(() => 读附件(沟通们.map((f) => f.id), 词, db));
    for (const f of 沟通们) if (是有效沟通({ ...f, 附件: 附们.get(f.id) }, f.projectNode?.node, 词)) 跟过.add(`${f.customerId}|${f.ownerId}`);
  }
  return 有.filter((p) => !跟过.has(`${p.customerId}|${p.ownerId}`)).map((p) => ({ id: p.id, ownerId: p.ownerId }));
}

/** 这批项目里哪些是「历史沟通待补」（只对 importTodo 标了的才查库）。传进来的行要带 id、importTodo */
export async function 历史待补的ids(rows: readonly { id: string; importTodo?: string | null }[], db: 库 = prisma): Promise<Set<string>> {
  const ids = rows.filter((r) => r.importTodo === "历史待补").map((r) => r.id);
  if (!ids.length) return new Set();
  return new Set((await 历史待补集合({ ids }, db)).map((x) => x.id));
}

/**
 * 「导入的线索」共用判定（小标打标、小标回填用）：项目自己 importedAt 有值，或 项目 / 其客户在对照表 EntExternalRef、导入记录 EntImportRow（create）里有导入来源记录。
 * 不依赖 importedAt：c2 上 importedAt 的启动回填没开（CRM_IMPORT_BACKFILL），全空。客户是导入的，客户名下系统补建的项目（潜客培育）也算。
 * 每段 400 个项目：对照表、导入记录各一句 IN（项目号 + 客户号合在一句里，不逐条）。返回算导入的项目号
 */
export async function 导入的项目们(db: Pick<Prisma.TransactionClient, "entExternalRef" | "entImportRow">, 项目们: readonly { id: string; customerId: string; importedAt?: Date | null }[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 待查 = 项目们.filter((p) => (p.importedAt ? (出.add(p.id), false) : true));
  for (const 组 of 分块(待查)) {
    const 项目号 = new Set(组.map((p) => p.id)), 客户号 = new Set(组.map((p) => p.customerId));
    const 命中项目 = new Set<string>(), 命中客户 = new Set<string>();
    const 记 = (r: { entity: string; targetId: string }) => { if (r.entity === "opportunity") 命中项目.add(r.targetId); else 命中客户.add(r.targetId); };
    const 目标 = [...项目号, ...客户号];
    for (const r of await 看全部(() => db.entExternalRef.findMany({ where: { entity: { in: ["opportunity", "customer"] }, targetId: { in: 目标 } }, select: { entity: true, targetId: true } }))) 记(r);
    for (const r of await 看全部(() => db.entImportRow.findMany({ where: { entity: { in: ["opportunity", "customer"] }, kind: "create", targetId: { in: 目标 } }, select: { entity: true, targetId: true } }))) 记(r);
    for (const p of 组) if (命中项目.has(p.id) || 命中客户.has(p.customerId)) 出.add(p.id);
  }
  return 出;
}

/**
 * 这批沟通里哪些是导入带进来的：对照表 EntExternalRef 有，或导入记录 EntImportRow 有 create（只有 update 的是导入碰过、不是导入建的）。
 * 沟通不走同号并入（清洗只给客户并），对照表指到的都是导入建的。用传进来的库读，每段 400 个
 */
async function 导入来的沟通们(db: Pick<Prisma.TransactionClient, "entExternalRef" | "entImportRow">, ids: readonly string[]): Promise<Set<string>> {
  const 对照 = await 分段查(ids, (段) => 看全部(() => db.entExternalRef.findMany({ where: { entity: "followup", targetId: { in: 段 } }, select: { targetId: true } })));
  const 建的 = await 分段查(ids, (段) => 看全部(() => db.entImportRow.findMany({ where: { entity: "followup", kind: "create", targetId: { in: 段 } }, select: { targetId: true } })));
  return new Set([...对照, ...建的].map((r) => r.targetId));
}

/**
 * 这批放回公海的项目里，哪些该带「导入后未沟通即放回」小标：导入的（项目 importedAt 有值，或项目 / 客户在导入对照表、导入记录里，见 导入的项目们）线索阶段项目，
 * 且放回的人（pool-release 留痕上的原负责人）在这位客户名下一条有效沟通都没记过（记录人 = 他本人、过 是有效沟通，任何时候、挂哪条项目都算）。
 * 导入来的沟通不算（E-631：看的是这次拿到客户后有没有跟），和 历史待补集合 不同——那边问历史缺不缺，导入的照算。
 * 原负责人从留痕取：放回时负责人已清空。只读，不写库
 */
export async function 该带小标的(db: Pick<Prisma.TransactionClient, "project" | "projectNodeLog" | "followUp" | "setting" | "entExternalRef" | "entImportRow">, 项目们: readonly { id: string; customerId: string; pooledAt: Date }[], 只认入池时刻 = false): Promise<string[]> {
  const 出: string[] = [];
  // 用传进来的库读（放回公海在事务里调；用全局 prisma 会在 SQLite 上等事务持的写锁到超时）
  const 词 = await 读占位词(db);
  const 小标上线 = 只认入池时刻 ? 取小标上线时刻() : null;
  for (const 组 of 分块(项目们)) {
    const 留痕 = await 看全部(() => db.projectNodeLog.findMany({
      where: { projectId: { in: 组.map((p) => p.id) }, kind: "pool-release" },
      select: { projectId: true, fromOwnerId: true, userId: true, at: true, reason: true }, orderBy: { at: "desc" },
    }));
    const 放的 = new Map<string, { fromOwnerId: string | null; userId: string; reason: string | null }>();
    // 回填（只认入池时刻）：只认时刻 = 这个项目现在 pooledAt 的那条留痕；更早一轮手动放回、这次是别的路径进公海的不算
    const 入池 = new Map(组.map((p) => [p.id, p.pooledAt.getTime()]));
    // 回填另外只认小标上线之后的放回：上线前的放回按客户口径不带标、不补打
    for (const l of 留痕) if (!放的.has(l.projectId) && (!只认入池时刻 || (l.at.getTime() === 入池.get(l.projectId) && !!小标上线 && l.at.getTime() >= 小标上线.getTime()))) 放的.set(l.projectId, l);
    // 手动放回才算：系统（超时回收）、离职交接放进来的不标
    const 手动 = 组.filter((p) => { const l = 放的.get(p.id); return !!l?.fromOwnerId && l.userId !== 系统操作人 && l.userId !== 历史分析留痕人 && !(离职理由们.includes(l.reason ?? "")); });
    if (!手动.length) continue;
    const 跟过 = new Set<string>();
    const 沟通们 = await 看全部(() => db.followUp.findMany({
      where: {
        customerId: { in: [...new Set(手动.map((p) => p.customerId))] }, ownerId: { in: [...new Set(手动.map((p) => 放的.get(p.id)!.fromOwnerId!))] },
        deletedAt: null, type: { notIn: [...不是沟通的类型] }, NOT: { title: { startsWith: 同号标题 } },
      },
      select: { id: true, customerId: true, ownerId: true, type: true, title: true, content: true, createdAt: true, dup: { select: { followUpId: true } }, projectNode: { select: { node: true } } },
    }));
    const 附们 = await 看全部(() => 读附件(沟通们.map((f) => f.id), 词, db));
    const 有效 = 沟通们.filter((f) => 是有效沟通({ ...f, 附件: 附们.get(f.id) }, f.projectNode?.node, 词));
    const 导入的 = await 导入来的沟通们(db, 有效.map((f) => f.id));
    for (const f of 有效) if (!导入的.has(f.id)) 跟过.add(`${f.customerId}|${f.ownerId}`);
    for (const p of 手动) if (!跟过.has(`${p.customerId}|${放的.get(p.id)!.fromOwnerId}`)) 出.push(p.id);
  }
  return 出;
}

/**
 * 放回公海那一刻、同一笔事务里调（项目放回、客户放回带着项目进公海；在 记转让 pool-release 之后）：满足条件的写 poolTagAt = 放回时刻（= pooledAt）。返回标了哪些。
 * 只企业版；不是导入的、不是线索阶段、放回的人记过有效沟通的不标
 */
export async function 标导入未沟通放回(tx: Prisma.TransactionClient, 项目ids: readonly string[], 放回时刻: Date): Promise<string[]> {
  if (!项目ids.length) return [];
  const 候选: { id: string; customerId: string; pooledAt: Date }[] = [];
  for (const 组 of 分块(项目ids)) {
    const 线索 = await 看全部(() => tx.project.findMany({ where: { id: { in: 组 }, phase: "线索" }, select: { id: true, customerId: true, importedAt: true } }));
    const 导入 = await 导入的项目们(tx, 线索);
    候选.push(...线索.filter((p) => 导入.has(p.id)).map((p) => ({ id: p.id, customerId: p.customerId, pooledAt: 放回时刻 })));
  }
  const 标 = await 该带小标的(tx, 候选);
  for (const 组 of 分块(标)) await 看全部(() => tx.project.updateMany({ where: { id: { in: 组 } }, data: { poolTagAt: 放回时刻 } }));
  return 标;
}
