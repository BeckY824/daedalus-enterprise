/**
 * 项目换负责人时原负责人的待办（企业版，11-01 C-06：「交给新负责人时，增加一个负责人选项，可以手动关掉」）。
 * 三个入口都在同一笔事务里、换完负责人以后调 换负责人待办，返回碰了几条，调用方写进这次换人的留痕（待办痕）：
 *   - 转让（改项目 换负责人、分配线索 指给别人且项目不在公海）：原负责人在这个项目上没做完的待办一律改给新负责人（P-转-53，不看勾）；转让关待办尾只剩老数据；
 *   - 出公海（领取、分配，含跟着客户一起领出来的项目）：最近一次进公海时 进公海关待办 关掉的那一批——勾着重新打开给新负责人，不勾照旧关着。
 * 那一批怎么认：最近一条 pool-release 的 fromOwnerId（原负责人）+ at（进公海那一刻，放回 / 超时回收把 pooledAt 同一刻写进留痕和 doneAt），
 * 再加标题结尾 进公海关待办尾。关哪些在进公海那一刻定（进公海关待办），这里不重算：领取时他的项目、客户归属都可能变了。
 * 同一刻进公海的几个项目（超时回收一次扫的、客户整包）是同一批：标题只点了别的项目名的留给那个项目，没点名的、同时点了这个项目的谁先出公海谁带走。
 * 已经做完的待办（doneAt 对不上、标题没那句尾巴）不会被重新打开。
 * 开关在 lib/project-core/pool-rules.ts（换负责人带待办、带待办默认勾）；不是企业版、开关关着都不碰；调用方没传勾只对公海领取 / 分配成立，项目转让和不在公海的分配线索一律搬。
 * 没传勾只剩两种：公海出公海的自动分配（不碰）；市场首次分给销售（X-18，手动、自动都算，分项目给 不看弹窗的勾，待办、计划还归原负责人，P-转-10）。
 * 不在公海的项目换人（手动、自动分配、超时转、定时分配到点）不看勾一律搬，同转让（11-30 客户 E-597 四.3）；搬过去的待办、计划标 carriedFrom（标接手带来）
 */
import { 建留下判 } from "@/lib/project-core/carry-stay";
import { 去掉合并挪来的 } from "@/lib/enterprise/merge-moved-logs";
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 公海规则, 进公海关待办尾, 转让关待办尾 } from "@/lib/project-core/pool-rules";
import { 是将回收提醒 } from "@/lib/project-core/timeout";
import { 看全部 } from "@/lib/team-scope";
import { 撞号提醒尾 } from "@/lib/enterprise/contact-format";
import { 不跟着转的提醒带尾 } from "./self-reminders";
import { 分片, 分段查 } from "@/lib/sql-chunk";

/**
 * 搬过去的待办、跟进计划标「从 某某 接手带来」（11-30 客户 E-597 四.3：别让新负责人以为是自己答应的）：
 * carriedFrom 记原负责人姓名（当时的快照）；再搬一次覆盖成最近一次的原负责人；新负责人自己建的不标。
 * 所有把待办 / 计划的负责人搬给别人的入口都在同一笔事务里调这个（转让、分配、超时转、出公海、客户转让、离职交接）
 */
export async function 标接手带来(tx: Prisma.TransactionClient, 活: { 待办?: readonly string[]; 计划?: readonly string[] }, 原负责人: string | null | undefined): Promise<void> {
  if (!原负责人 || (!活.待办?.length && !活.计划?.length)) return;
  const 名 = (await tx.user.findUnique({ where: { id: 原负责人 }, select: { name: true } }))?.name;
  if (!名) return;
  if (活.待办?.length) await tx.task.updateMany({ where: { id: { in: [...活.待办] } }, data: { carriedFrom: 名 } });
  if (活.计划?.length) await tx.followPlan.updateMany({ where: { id: { in: [...活.计划] } }, data: { carriedFrom: 名 } });
}

/** 转让搬走的待办、计划（撤销自动分配的还原单用）：id + 搬之前各自的 carriedFrom（原标，没有 = null），撤销时原样还回去 */
export type 搬走的 = { 待办: string[]; 计划: string[]; 原标: Record<string, string | null> };

/** 界面上出不出「待办一起转」这个勾 */
export function 换人带待办开着(): boolean {
  return 有规矩("移交") && 公海规则.换负责人带待办;
}

/** 入口收到的勾：true / false 照用，没传（老界面）按默认勾 */
export function 带待办勾(v: unknown): boolean {
  return typeof v === "boolean" ? v : 公海规则.带待办默认勾;
}

/**
 * 换负责人后原负责人的待办怎么办（同一笔事务里调）。返回碰了几条；不碰（不是企业版、开关关着、没传勾——没传勾只对公海领取 / 分配成立，项目转让和不在公海的分配线索一律搬）返回 null。
 * p.pooledAt 是换人之前的：有值 = 这次是出公海，按进公海那一批来；没有 = 转让
 */
export async function 换负责人待办(
  tx: Prisma.TransactionClient,
  p: { id: string; customerId: string; name: string; pooledAt: Date | null },
  原: string | null,
  新: string,
  带?: boolean,
  at: Date = new Date(),
  /** 传了就把转让搬走的 id 和原标交出来（只转让这条路有；出公海不填） */
  搬走?: 搬走的,
  /** 出公海带回那行操作日志记谁：真正点的人（分配时不是接手人） */
  操作人: string = 新,
): Promise<number | null> {
  if (带 === undefined || !换人带待办开着()) return null;
  if (p.pooledAt) {
    if (!带) return 0;
    const 带回: string[][] = [[], []];
    const 几条 = await 出公海带回待办(tx, p, 新, 带回);
    // 记下带回了哪几条，撤销领取 / 分配按它关回去（再关项目待办）
    if (几条) await tx.auditLog.create({ data: { userId: 操作人, userName: (await 原名(tx, 操作人)) ?? "系统", action: 带回待办动作, entity: "Project", entityId: p.id, summary: `项目出公海，带回 ${几条} 条待办和跟进计划`, detail: JSON.stringify(带回) } });
    return 几条;
  }
  if (!原 || 原 === 新) return 0;
  return 转让带待办(tx, p, 原, 新, 带, at, 搬走);
}

/**
 * 待办痕 那句的开头（超时未跟进自动转 reply-overdue.ts 靠它认出手动转让那行，改字要一起改那边的用例）。
 * 待办痕 只在碰了待办时才有：「换负责人带待办」开关（换人带待办开着）关掉、或没传带待办（只对分配线索、公海领取 / 分配成立，项目转让一律搬），改项目 的手动转让原因就会变空，
 * 超时未跟进自动转就不起算了——所以 改项目 那时改记 手动转让痕（下面），不靠这一句
 */
export const 待办痕头 = "原负责人没做完的待办";
/** 写进换人那行留痕的一句（待办加计划带了 / 关了几条）；不碰待办返回 null */
export function 待办痕(带: boolean | undefined, 几条: number | null): string | null {
  if (几条 === null || 带 === undefined) return null;
  if (带) return `${待办痕头}、跟进计划带过来 ${几条} 条`;
  return 几条 ? `${待办痕头}、跟进计划没带，关掉 ${几条} 条` : `${待办痕头}、跟进计划没带`;
}

/**
 * 换人留痕原因的几种开头（随客户痕、跟着客户痕、离职交接痕、公海分配痕、线索公海分配痕、手动转让痕）：搬到 transfer-log-text.ts
 * （纯数据，项目详情客户端组件也要认它们定标题），口径说明在那边；这里照旧 export，老的 import 不用改
 */
export { 随客户痕, 跟着客户痕, 离职交接痕, 公海分配痕, 线索公海分配痕, 手动转让痕 } from "@/lib/project-core/transfer-log-text";

/** 留痕原来的说明后面接上 待办痕 */
export function 接上待办痕(reason: string | null, 痕: string | null): string | null {
  return [reason, 痕].filter(Boolean).join("；") || null;
}

async function 原名(tx: Prisma.TransactionClient, id: string): Promise<string | null> {
  return (await tx.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? null;
}

/**
 * 出公海：把最近一次进公海时关掉的那一批待办和跟进计划重新打开、交给新负责人，标题去掉 进公海关待办尾，到期日、内容不动。
 * 同一刻一起进公海的别的项目，标题点了它们名字、又没点这个项目的不带。返回几条
 */
async function 出公海带回待办(tx: Prisma.TransactionClient, p: { id: string; customerId: string; name: string }, 新: string, 带回: string[][]): Promise<number> {
  return 看全部(async () => {
    const 放 = await tx.projectNodeLog.findFirst({
      where: { projectId: p.id, kind: "pool-release" },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      select: { at: true, fromOwnerId: true },
    });
    if (!放?.fromOwnerId) return 0;
    const 同刻 = await tx.projectNodeLog.findMany({
      where: { kind: "pool-release", at: 放.at, fromOwnerId: 放.fromOwnerId, projectId: { not: p.id }, project: { customerId: p.customerId } },
      select: { project: { select: { name: true } } },
    });
    const 别的点名 = 同刻.filter((l) => l.project.name !== p.name).map((l) => `「${l.project.name}」`);
    const 一批 = await tx.task.findMany({
      where: { customerId: p.customerId, ownerId: 放.fromOwnerId, done: true, doneAt: 放.at, title: { endsWith: 进公海关待办尾 }, ...(放.fromOwnerId === 新 ? {} : { AND: 不跟着转的提醒带尾(进公海关待办尾) }) },
      select: { id: true, title: true },
    });
    // 撤回连带项目是还给原来那位（放.fromOwnerId = 新）：原有的接手标记不动（undefined = 不写）
    const 名 = 放.fromOwnerId === 新 ? undefined : await 原名(tx, 放.fromOwnerId);
    const 们 = 一批.filter((t) => t.title.includes(`「${p.name}」`) || !别的点名.some((名) => t.title.includes(名)));
    for (const t of 们) {
      await tx.task.update({ where: { id: t.id }, data: { done: false, doneAt: null, ownerId: 新, title: t.title.slice(0, -进公海关待办尾.length), carriedFrom: 名 } });
    }
    // 跟进计划同一批带回（进公海关待办 同一刻关的）：认法同待办，subject 去尾、交给新负责人，计划时间、方式不动；不勾照旧关着
    const 计划批 = await tx.followPlan.findMany({
      where: { customerId: p.customerId, ownerId: 放.fromOwnerId, done: true, doneAt: 放.at, subject: { endsWith: 进公海关待办尾 } },
      select: { id: true, subject: true, projectId: true, afterSaleProjectId: true },
    });
    const 计划们 = 计划批.filter((x) => (!x.projectId || x.projectId === p.id) && (!x.afterSaleProjectId || x.afterSaleProjectId === p.id)).filter((x) => x.projectId === p.id || x.afterSaleProjectId === p.id || x.subject.includes(`「${p.name}」`) || !别的点名.some((名) => x.subject.includes(名)));
    for (const x of 计划们) {
      await tx.followPlan.update({ where: { id: x.id }, data: { done: false, doneAt: null, ownerId: 新, subject: x.subject.slice(0, -进公海关待办尾.length), carriedFrom: 名 } });
    }
    带回[0].push(...们.map((t) => t.id));
    带回[1].push(...计划们.map((x) => x.id));
    return 们.length + 计划们.length;
  });
}

const 带回待办动作 = "pool-todo-reopen";

/** 撤销领取 / 分配项目（pool-undo.ts 撤回项目公海）：这次出公海带回的那批关回去、还给原负责人；只动还在 现 名下、没做完的 */
export async function 再关项目待办(tx: Prisma.TransactionClient, projectId: string, 现: string, 放: { at: Date; fromOwnerId: string | null }): Promise<void> {
  if (!放.fromOwnerId) return;
  await 看全部(async () => {
    const 行 = await tx.auditLog.findFirst({ where: { entity: "Project", entityId: projectId, action: 带回待办动作, at: { gte: 放.at } }, orderBy: { at: "desc" }, select: { detail: true } });
    if (!行?.detail) return;
    const [待办, 计划] = JSON.parse(行.detail) as string[][];
    const 改 = { done: true, doneAt: 放.at, ownerId: 放.fromOwnerId!, carriedFrom: null };
    for (const t of await 分段查(待办, (段) => tx.task.findMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, select: { id: true, title: true } }))) {
      await tx.task.update({ where: { id: t.id }, data: { ...改, title: `${t.title}${进公海关待办尾}` } });
    }
    for (const x of await 分段查(计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, select: { id: true, subject: true } }))) {
      await tx.followPlan.update({ where: { id: x.id }, data: { ...改, subject: `${x.subject}${进公海关待办尾}` } });
    }
  });
}

/** 领客户时重新打开的客户层那一批（撤销领取按它关回去）。留原 = 其中仍归原负责人的（挂在已结束的别线项目上的） */
export type 重开的 = { 待办: string[]; 计划: string[]; 留原?: { 待办: string[]; 计划: string[] } };

/** 一次几位客户：各位的重开清单累加成一份 */
export function 并重开(a: 重开的 | undefined, b: 重开的 | undefined): 重开的 | undefined {
  if (!a || !b) return a ?? b;
  const 连 = (x?: { 待办: string[]; 计划: string[] }, y?: { 待办: string[]; 计划: string[] }) => ({ 待办: [...(x?.待办 ?? []), ...(y?.待办 ?? [])], 计划: [...(x?.计划 ?? []), ...(y?.计划 ?? [])] });
  return { ...连(a, b), ...(a.留原 || b.留原 ? { 留原: 连(a.留原, b.留原) } : {}) };
}

/** 这几位客户下原负责人名下、在 ids 里的已结束项目：按它们认哪些待办、计划留给原负责人（carry-stay.ts，1212A-70f） */
async function 结束项目留下判(tx: Prisma.TransactionClient, 痕: Map<string, { fromOwnerId: string }>, 项目们: { id: string; customerId: string; ownerId: string }[]) {
  const 留下 = new Set(项目们.filter((p) => 痕.get(p.customerId)?.fromOwnerId === p.ownerId).map((p) => p.id));
  return 建留下判(tx, [...痕.keys()], 留下);
}

/** 这几位客户各自最近一次进公海的那条留痕：原负责人、时刻 */
async function 进公海那条(tx: Prisma.TransactionClient, 客户们: string[]): Promise<Map<string, { fromOwnerId: string; at: Date }>> {
  const 出 = new Map<string, { fromOwnerId: string; at: Date }>();
  for (const 段 of 分片(客户们)) {
    // 合并客户挪来的不认：两家都在公海并的，带回的是留下那家自己进公海时那批（同 公海前负责人）
    for (const r of await 去掉合并挪来的(tx, await tx.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: "pool-release" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, customerId: true, fromOwnerId: true, at: true } }))) {
      if (!出.has(r.customerId) && r.fromOwnerId) 出.set(r.customerId, { fromOwnerId: r.fromOwnerId, at: r.at });
    }
  }
  return 出;
}

/**
 * 客户出公海：进公海时客户层关掉的那一批（pool-owner.ts 进公海关客户待办）重新打开。新 = 领的人；null = 撤销放进公海，还给原负责人（要在删那条留痕之前调）。
 * 项目那一层关掉的跟着项目回来（出公海带回待办），时刻不同，这里不碰。
 * 别线结束 = 这几位客户下和领的人不同线的已结束项目（carry-over-db.ts 带走公海项目）：仍归原负责人的，挂在上面的计划、点名它的待办重新打开后还是原负责人的，
 * 勾没勾带回都这样；其余的只有勾了（带）才重新打开。要留给的原负责人已停用：保持关着，也不转给领的人。
 * 操作人 = 点的人：每位客户记一行操作日志（撤销放进公海不传、不记）
 */
export async function 出公海带回客户待办(tx: Prisma.TransactionClient, 客户们: string[], 新: string | null, 带 = true, 别线结束: { id: string; customerId: string; ownerId: string }[] = [], 操作人?: string): Promise<重开的> {
  const 出: 重开的 = { 待办: [], 计划: [] };
  const 留原 = { 待办: [] as string[], 计划: [] as string[] };
  if (!换人带待办开着() || !客户们.length) return 出;
  await 看全部(async () => {
    const 痕 = await 进公海那条(tx, 客户们);
    const 这批 = (x: { customerId: string | null; ownerId: string; doneAt: Date | null }) => {
      const r = 痕.get(x.customerId ?? "");
      return !!r && x.ownerId === r.fromOwnerId && x.doneAt?.getTime() === r.at.getTime();
    };
    const 留 = 新 ? await 结束项目留下判(tx, 痕, 别线结束) : null;
    if (!带 && !留) return;
    const 停用 = new Set<string>();
    if (留) {
      for (const 段 of 分片([...new Set([...痕.values()].map((r) => r.fromOwnerId))])) {
        for (const u of await tx.user.findMany({ where: { id: { in: 段 }, active: false }, select: { id: true } })) 停用.add(u.id);
      }
    }
    /** 这次每位客户带回几条、留给原负责人几条 */
    const 数 = new Map<string, { 带回: string[]; 留原: string[] }>();
    const 记 = (客户: string, 原的: boolean, id: string) => {
      const n = 数.get(客户) ?? 数.set(客户, { 带回: [], 留原: [] }).get(客户)!;
      (原的 ? n.留原 : n.带回).push(id);
    };
    const 名们 = new Map<string, string | null>();
    const 叫 = async (id: string) => {
      if (!名们.has(id)) 名们.set(id, await 原名(tx, id));
      return 名们.get(id)!;
    };
    const 标 = async (原: string) => {
      // 撤销放回（新 = null）：原有的接手标记不动；领的就是原负责人本人也一样
      if (!新 || 原 === 新) return undefined;
      return 叫(原);
    };
    for (const 段 of 分片([...痕.keys()])) {
      const 待办 = await tx.task.findMany({ where: { customerId: { in: 段 }, done: true, title: { endsWith: 进公海关待办尾 } }, select: { id: true, customerId: true, ownerId: true, doneAt: true, title: true } });
      for (const t of 待办.filter(这批)) {
        const 原的 = !!留?.待办({ customerId: t.customerId!, title: t.title });
        if (原的 ? 停用.has(t.ownerId) : !带) continue;
        记(t.customerId!, 原的, t.id);
        await tx.task.update({ where: { id: t.id }, data: { done: false, doneAt: null, ownerId: 原的 ? t.ownerId : 新 ?? t.ownerId, title: t.title.slice(0, -进公海关待办尾.length), carriedFrom: 原的 ? undefined : await 标(t.ownerId) } });
        (原的 ? 留原 : 出).待办.push(t.id);
      }
      const 计划 = await tx.followPlan.findMany({ where: { customerId: { in: 段 }, done: true, subject: { endsWith: 进公海关待办尾 } }, select: { id: true, customerId: true, ownerId: true, doneAt: true, subject: true, projectId: true, afterSaleProjectId: true } });
      for (const x of 计划.filter(这批)) {
        const 原的 = !!留?.计划({ ...x, customerId: x.customerId! });
        if (原的 ? 停用.has(x.ownerId) : !带) continue;
        记(x.customerId!, 原的, x.id);
        await tx.followPlan.update({ where: { id: x.id }, data: { done: false, doneAt: null, ownerId: 原的 ? x.ownerId : 新 ?? x.ownerId, subject: x.subject.slice(0, -进公海关待办尾.length), carriedFrom: 原的 ? undefined : await 标(x.ownerId) } });
        (原的 ? 留原 : 出).计划.push(x.id);
      }
    }
    if (!操作人 || !数.size) return;
    const userName = (await 叫(操作人)) ?? "系统";
    const 行: Prisma.AuditLogCreateManyInput[] = [];
    for (const [客户, n] of 数) {
      const 几 = [n.带回.length && `带回 ${n.带回.length} 条`, n.留原.length && `留给原负责人 ${n.留原.length} 条`].filter(Boolean).join("、");
      行.push({ userId: 操作人, userName, action: 带回待办动作, entity: "Customer", entityId: 客户, summary: `客户出公海，原负责人 ${await 叫(痕.get(客户)!.fromOwnerId)} 的待办和跟进计划：${几}`, detail: JSON.stringify(n) });
    }
    await tx.auditLog.createMany({ data: 行 });
  });
  if (留原.待办.length || 留原.计划.length) 出.留原 = 留原;
  return 出;
}

/** 撤销领取 / 分配：刚重新打开的那一批关回去、还给原负责人，下次领回照样认得。清单是浏览器带回的：只动还在 现 名下、这位客户上、没做完的 */
export async function 再关客户待办(tx: Prisma.TransactionClient, 重开: 重开的 | undefined, customerId: string, 现: string): Promise<void> {
  if (!重开) return;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  await 看全部(async () => {
    const r = (await 进公海那条(tx, [customerId])).get(customerId);
    if (!r) return;
    const 改 = { done: true, doneAt: r.at, ownerId: r.fromOwnerId, carriedFrom: null };
    for (const 段 of 分片(ids(重开.待办))) {
      for (const t of await tx.task.findMany({ where: { id: { in: 段 }, customerId, ownerId: 现, done: false }, select: { id: true, title: true } })) {
        await tx.task.update({ where: { id: t.id }, data: { ...改, title: `${t.title}${进公海关待办尾}` } });
      }
    }
    for (const 段 of 分片(ids(重开.计划))) {
      for (const x of await tx.followPlan.findMany({ where: { id: { in: 段 }, customerId, ownerId: 现, done: false }, select: { id: true, subject: true } })) {
        await tx.followPlan.update({ where: { id: x.id }, data: { ...改, subject: `${x.subject}${进公海关待办尾}` } });
      }
    }
    // 留原的本来就在原负责人名下：只认确实挂着 / 点名他已结束项目的，关回去，接手标记不动
    const 留原 = 重开.留原;
    if (!留原) return;
    const 结束的 = await tx.project.findMany({ where: { customerId, ownerId: r.fromOwnerId, result: { not: null } }, select: { id: true, customerId: true, ownerId: true } });
    const 留 = await 结束项目留下判(tx, new Map([[customerId, r]]), 结束的);
    if (!留) return;
    const 关回 = { done: true, doneAt: r.at };
    for (const 段 of 分片(ids(留原.待办))) {
      for (const t of await tx.task.findMany({ where: { id: { in: 段 }, customerId, ownerId: r.fromOwnerId, done: false }, select: { id: true, title: true } })) {
        if (留.待办({ customerId, title: t.title })) await tx.task.update({ where: { id: t.id }, data: { ...关回, title: `${t.title}${进公海关待办尾}` } });
      }
    }
    for (const 段 of 分片(ids(留原.计划))) {
      for (const x of await tx.followPlan.findMany({ where: { id: { in: 段 }, customerId, ownerId: r.fromOwnerId, done: false }, select: { id: true, subject: true, projectId: true, afterSaleProjectId: true } })) {
        if (留.计划({ ...x, customerId })) await tx.followPlan.update({ where: { id: x.id }, data: { ...关回, subject: `${x.subject}${进公海关待办尾}` } });
      }
    }
  });
}

/**
 * 转让：原负责人在这个项目上没做完的待办和跟进计划。认法同 进公海关待办（待办挂客户、不挂项目）：
 * 客户不归他（或在公海里）、他在这位客户下也没有别的项目 → 他在这位客户上没做完的都算；
 * 不然（客户还归他、或他还管着这位客户别的项目）只算标题里点了这个项目名的（「项目名」）。
 * 带：改给新负责人，别的不动；不带：标成已完成、标题接 转让关待办尾。返回待办加计划一共几条
 */
async function 转让带待办(
  tx: Prisma.TransactionClient,
  p: { id: string; customerId: string; name: string },
  原: string, 新: string, 带: boolean, at: Date, 搬走?: 搬走的,
): Promise<number> {
  return 看全部(async () => {
    const c = await tx.customer.findUnique({ where: { id: p.customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
    const 别的项目 = await tx.project.count({ where: { customerId: p.customerId, ownerId: 原, id: { not: p.id } } });
    const 全算 = (!c || !!c.pool || c.salesOwnerId !== 原) && !别的项目;
    const 们 = await tx.task.findMany({
      // AI 建档撞号的提醒是给原负责人本人的，转让时不带也不关（同 carry-over-db 带走一位）
      where: { customerId: p.customerId, ownerId: 原, done: false, NOT: { title: { endsWith: 撞号提醒尾 } }, ...(全算 ? {} : { title: { contains: `「${p.name}」` } }) },
      select: { id: true, title: true, carriedFrom: true },
    });
    // 跟进计划和待办同一件事（11-29 客户 E-544：转让、交接、退公海三种做法同口径）：范围同待办，
    // 点名项目的另认挂了这个项目的（售后回访 afterSaleProjectId、培育计划 projectId）；勾 = 改给新负责人，不勾 = 同刻关掉、subject 接同一句尾
    const 计划们 = await tx.followPlan.findMany({
      where: {
        customerId: p.customerId, ownerId: 原, done: false,
        // 全算、点名都不动挂在别的项目上的计划（如已赢单项目的售后回访，同 进公海关待办）
        AND: [{ OR: [{ projectId: null }, { projectId: p.id }] }, { OR: [{ afterSaleProjectId: null }, { afterSaleProjectId: p.id }] }],
        ...(全算 ? {} : { OR: [{ subject: { contains: `「${p.name}」` } }, { projectId: p.id }, { afterSaleProjectId: p.id }] }),
      },
      select: { id: true, subject: true, carriedFrom: true },
    });
    if (!们.length && !计划们.length) return 0;
    if (带) {
      if (搬走) {
        for (const t of 们) { 搬走.待办.push(t.id); 搬走.原标[t.id] = t.carriedFrom ?? null; }
        for (const x of 计划们) { 搬走.计划.push(x.id); 搬走.原标[x.id] = x.carriedFrom ?? null; }
      }
      if (们.length) await tx.task.updateMany({ where: { id: { in: 们.map((t) => t.id) } }, data: { ownerId: 新 } });
      if (计划们.length) await tx.followPlan.updateMany({ where: { id: { in: 计划们.map((x) => x.id) } }, data: { ownerId: 新 } });
      // 系统提醒（将回收提醒）不标「接手带来」：全算时同客户其他项目的提醒也在里面
      await 标接手带来(tx, { 待办: 们.filter((t) => !是将回收提醒(t.title)).map((t) => t.id), 计划: 计划们.map((x) => x.id) }, 原);
      return 们.length + 计划们.length;
    }
    for (const t of 们) {
      await tx.task.update({
        where: { id: t.id },
        data: { done: true, doneAt: at, ...(t.title.endsWith(转让关待办尾) ? {} : { title: `${t.title}${转让关待办尾}` }) },
      });
    }
    for (const x of 计划们) {
      await tx.followPlan.update({
        where: { id: x.id },
        data: { done: true, doneAt: at, ...(x.subject.endsWith(转让关待办尾) ? {} : { subject: `${x.subject}${转让关待办尾}` }) },
      });
    }
    return 们.length + 计划们.length;
  });
}

/**
 * 带走公海项目 用：客户层关掉的那批（名下有没有在推项目都要带回，P-公海-06）：只认现在真归 新 的客户。
 * 没勾也要进：已结束的别线项目仍归原负责人，挂在上面的重新打开还给他。没传勾（不是公海领取 / 分配）不碰
 * 别线判 由 carry-over-db.ts 传进来（这里不反过来引它）
 */
export async function 公海带回客户层(
  tx: Prisma.TransactionClient, customerIds: string[], 新: string, 带待办: boolean, 操作人: string,
  别线判: (db: Prisma.TransactionClient, 新: string) => Promise<Prisma.ProjectWhereInput | null>,
) {
  const 归我 = (await 分段查(customerIds, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 新 }, select: { id: true } }))).map((c) => c.id);
  const 判 = await 别线判(tx, 新);
  const 别线结束 = 判 ? await 分段查(归我, (段) => tx.project.findMany({ where: { AND: [{ customerId: { in: 段 }, result: { not: null } }, 判] }, select: { id: true, customerId: true, ownerId: true } })) : [];
  return 出公海带回客户待办(tx, 归我, 新, 带待办, 别线结束, 操作人);
}
