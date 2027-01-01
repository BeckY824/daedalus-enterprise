import { cache } from "react";
import { 记领取评级 } from "@/lib/enterprise/pool-rating-db";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 退放 } from "@/lib/enterprise/pool-word";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import type { 换负责人记录 } from "@/lib/owner-log";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 系统 } from "@/lib/project-core/timeout";
import { 当下归零, 记撤销转让 } from "@/lib/enterprise/tri-state-transfer";
import { 冷却起点 } from "@/lib/enterprise/pool-cooldown";
import { 待补建进公海关 } from "@/lib/enterprise/unbuilt-record";
import { 去掉合并挪来的 } from "@/lib/enterprise/merge-moved-logs";

/**
 * 客户换负责人的记录（企业版 D-36，2026-10-24）：谁转的、从谁到谁、什么时候；from = 「历史负责人」。
 * 换负责人的几条路都走这一处：改负责人 / 批量分配 / 公海领取 / 公海分配（带走并记下）、成员停用转交、两种撤销。
 * 挂靠申请的审批人也在这里跟着换（挂靠审批跟着换，P-挂靠-02）；进公海（pool-release）那次不跟，直接关掉（挂靠申请进公海关）。
 * 放在换负责人的同一个事务里写：负责人改了、记录没写上的情况不会有
 */
/** market-assign = 客户第一次从市场成员分给销售（P-转-03、P-公海-11）：算分配、不算转客户，只是记录分得出。
 *  overdue-assign = 超时未跟进自动转时客户随线索给了接手人（lib/enterprise/reply-overdue.ts，11-17）：同样算分配、不算转客户
 *  repeat-sleep-assign = 重复咨询遇沉睡客户自动分配时客户随线索给了接手人（lib/enterprise/repeat-sleep.ts，E-706）：同上，但三态钟归零（换人方式「重复咨询分配」，不计转让次数） */
export type 换负责人种类 = "assign" | "market-assign" | "claim" | "pool-assign" | "deactivate" | "undo" | "pool-release" | "overdue-assign" | "repeat-sleep-assign";

/**
 * 挂靠审批人跟着客户负责人走（P-挂靠-02，企业版 11-10）：客户换了负责人，还待处理、还没转过上级的挂靠申请，审批人换成新负责人。
 * 转过上级的不动（已经在实线上级手里）。别的版本没有挂靠申请，这一句什么都改不到
 */
async function 挂靠审批跟着换(tx: Pick<Prisma.TransactionClient, "entDupeHit">, 换: readonly { customerId: string; to: string }[]): Promise<void> {
  const 按人 = new Map<string, string[]>();
  for (const x of 换) 按人.set(x.to, [...(按人.get(x.to) ?? []), x.customerId]);
  for (const [to, cs] of 按人) {
    await tx.entDupeHit.updateMany({
      where: { customerId: { in: cs }, action: "申请挂靠", status: "待处理", escalatedAt: null },
      data: { approverId: to },
    });
  }
}

/** 直接转时留在换负责人记录上的一份（12-22）：原因必填，最近跟进 / 重复咨询取不到是 null */
export type 转让留痕 = { 原因: string; 最近跟进: Date | null; 重复咨询: number | null };

/** 转的那一刻读：每位客户的最近一次跟进、重复咨询次数（出口 C 建的线索数，不含回收站里的：软删统一滤掉）。读不到的给 null，不拦转让 */
export async function 取转让留痕(ids: readonly string[], 原因: string): Promise<Map<string, 转让留痕>> {
  const 出 = new Map<string, 转让留痕>();
  if (!ids.length) return 出;
  const [客户们, 重复们] = await 看全部(() => Promise.all([
    // 一次转上千位客户：整串 in 过 SQLite 参数上限会 P2029，分段查（各段键不重叠，groupBy 结果直接拼）
    分段查(ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, lastFollowAt: true } })),
    分段查(ids, (段) => prisma.project.groupBy({ by: ["repeatOfCustomerId"], where: { repeatOfCustomerId: { in: 段 } }, _count: { _all: true } })),
  ]));
  const 次 = new Map(重复们.map((r) => [r.repeatOfCustomerId as string, r._count._all]));
  for (const c of 客户们) 出.set(c.id, { 原因, 最近跟进: c.lastFollowAt ?? null, 重复咨询: 次.get(c.id) ?? 0 });
  return 出;
}

export async function 记换负责人(
  tx: Pick<Prisma.TransactionClient, "customer" | "customerOwnerLog" | "entDupeHit" | "setting" | "entCustomerStateLog" | "entCustomerMerge">,
  换: { customerId: string; from: string | null; to: string }[],
  操作人: string,
  kind: 换负责人种类,
  留痕?: ReadonlyMap<string, 转让留痕>,
): Promise<void> {
  const 真换了 = 换.filter((x) => x.from !== x.to);
  if (!真换了.length) return;
  // 企业版三态（M-公海-20 / M-公海-37）：转让 / 离职交接当下按此刻的规则定归不归零、存下，之后改规则不回改；三态关着留空
  const 归零 = await 当下归零(tx, 真换了.map((x) => x.customerId), kind);
  await tx.customerOwnerLog.createMany({
    data: 真换了.map((x) => {
      const 痕 = 留痕?.get(x.customerId);
      return { customerId: x.customerId, userId: 操作人, fromOwnerId: x.from, toOwnerId: x.to, kind, clockReset: 归零.get(x.customerId) ?? null, ...(痕 ? { reason: 痕.原因, lastFollowAt: 痕.最近跟进, repeatCount: 痕.重复咨询 } : {}) };
    }),
  });
  // 从公海出来的记下当时的评级（T-1176，开关关着什么都不做）
  if (kind === "claim" || kind === "pool-assign") await 记领取评级(tx as Prisma.TransactionClient, 真换了, 操作人, kind);
  // 进公海：公海客户没有负责人、也不是挂靠对象（P-挂靠-01），审批人不跟到占位账号上，待处理的直接关
  // 出口 C「重复咨询待补建」记录同样自动关（客户 E-227 三处默认 ③：客户中途进了公海，改走公海领取）
  if (kind === "pool-release") {
    await 记客户放回人(tx, 真换了.map((x) => ({ id: x.customerId, 从: x.from })));
    await 挂靠申请进公海关(tx, 真换了.map((x) => x.customerId));
    await 待补建进公海关(tx, 真换了.map((x) => x.customerId));
  }
  else await 挂靠审批跟着换(tx, 真换了);
}

/**
 * 客户放进公海时把原负责人存在 Customer.poolPrevOwnerId（迁移 20261203220100）：和 pool-release 留痕同一笔事务，每次进公海覆盖；
 * 值 = 那条 pool-release 的 from（toOwnerId 是占位账号）。只在在公海里时有意义，出公海不清。
 * 没走 记换负责人 直接写 pool-release 的地方（pool-owner-backfill.ts）自己调它
 */
export async function 记客户放回人(tx: Pick<Prisma.TransactionClient, "customer">, 们: { id: string; 从: string | null }[]): Promise<void> {
  const 组 = new Map<string | null, Set<string>>();
  for (const x of 们) {
    const 人 = x.从 || null;
    let 集 = 组.get(人);
    if (!集) 组.set(人, (集 = new Set()));
    集.add(x.id);
  }
  for (const [人, 集] of 组) {
    const ids = [...集];
    // 看全部：限定层回避条件会挡住刚进公海的客户（回避认列，不再过上限退回按留痕），0 行不报错
    for (const 段 of 分片(ids)) {
      const 改 = await 看全部(() => tx.customer.updateMany({ where: { id: { in: 段 } }, data: { poolPrevOwnerId: 人 } }));
      if (改.count !== 段.length) throw new Error(`记客户${退放()}人：应改 ${段.length} 行，实际 ${改.count} 行（整笔回滚）`);
    }
  }
}

/** 挂靠申请（EntDupeHit）客户进了公海被关掉时记的状态，同 已批准 / 已拒绝 一列 */
export const 挂靠进公海状态 = "客户已进公海";

/**
 * 客户进公海（换到公海占位账号那次，P-挂靠-01 / 02，企业版 11-10）：客户下还待处理的挂靠申请都关掉，
 * 转没转过上级都关；处理人留空（不是谁拒的）、处理时刻记当时。
 * 给申请人的通知不在这里发（notify 走外面的 prisma，SQLite 下要等这笔事务提交，会卡住），
 * 调用方事务提交后调 attach-approval.ts 进公海挂靠通知。
 * 撤销放进公海时不复活（还原进公海前负责人 不碰挂靠申请）：简单起见，申请人要挂靠再申请一次
 */
async function 挂靠申请进公海关(tx: Pick<Prisma.TransactionClient, "entDupeHit">, customerIds: readonly string[]): Promise<void> {
  const 现在 = new Date();
  for (let i = 0; i < customerIds.length; i += 500) {
    await tx.entDupeHit.updateMany({
      where: { customerId: { in: customerIds.slice(i, i + 500) }, action: "申请挂靠", status: "待处理" },
      data: { status: 挂靠进公海状态, decidedById: null, decidedAt: 现在 },
    });
  }
}

/**
 * 换负责人之后多久内还能撤（30 分钟）。是假设、不是定稿：撤销提示条只亮几秒，
 * 30 分钟留够网络慢、标签页挂着没关、提示条点了没回来再点一次；再长就不算「刚才那一下」了
 */
export const 撤销时限毫秒 = 30 * 60 * 1000;

/**
 * 撤销换负责人只认「我自己刚才那一下」：这几位客户各自最近的一条换负责人记录，得是 操作人 把他从 原 换到 现 的。
 * 原 / 现 是前端传回来的（撤销提示条带着）：光凭「现在还归 现」认，业务员把 原 填成自己、现 填成同事，
 * 就能把同事的客户「撤」到自己名下（2026-10-28 越权排查）。回能撤的客户 id。
 * 只认 撤销时限 之内的那一下（2026-10-28 审查）：不限时的话，拿旧的撤销参数隔几天还能撤，
 * 业务员能把早已不归他的客户拉回来（只要中间没人再换过）。时限外没有记录 = 最近那一下太旧，撤不了。
 * 看全部里查：客户换了人，操作人多半已经看不到这位客户和他的记录了
 */
export async function 是我刚换的(撤: { customerId: string; 原: string; 现: string }[], 操作人: string): Promise<Set<string>> {
  if (!撤.length) return new Set();
  // 只取时限内的记录：最近一条若早于时限，时限内就没有记录，等于撤不了；最近一条在时限内，它也就是时限内最近的那条
  const 起 = new Date(Date.now() - 撤销时限毫秒);
  // 一次撤上千位：大 IN 要分段，orderBy 的 at、id 也要 select，不然 Prisma 拆批合并时 panic（no entry found for key）
  const 记录 = (await Promise.all(分片([...new Set(撤.map((x) => x.customerId))], 400).map((段) => 看全部(() => prisma.customerOwnerLog.findMany({
    where: { customerId: { in: 段 }, at: { gte: 起 } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { id: true, at: true, customerId: true, userId: true, fromOwnerId: true, toOwnerId: true },
  }))))).flat();
  const 最近 = new Map<string, (typeof 记录)[number]>();
  for (const r of 记录) if (!最近.has(r.customerId)) 最近.set(r.customerId, r);
  return new Set(撤.filter((x) => {
    const r = 最近.get(x.customerId);
    return !!r && r.userId === 操作人 && r.fromOwnerId === x.原 && r.toOwnerId === x.现;
  }).map((x) => x.customerId));
}

/**
 * 这位客户进公海前真正的负责人：公海里客户挂占位账号（M-公海-03），活还在原负责人名下，
 * 领 / 分 / 撤销时要按原负责人找活。旧 是真人时 to 不会等于他（pool-release 的 to 永远是占位），原样返回。
 * 取最近一条：进出过几次公海的，只认这一次进去时的那位。
 * 合并客户挪来的不认（两家都在公海、系统管理员并的：只认留下那家自己那条，merge-moved-logs.ts）
 */
export async function 公海前负责人(tx: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entCustomerMerge">, customerId: string, 旧: string): Promise<string> {
  const [r] = await 去掉合并挪来的(tx, await tx.customerOwnerLog.findMany({
    where: { customerId, toOwnerId: 旧, kind: "pool-release" },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { id: true, customerId: true, fromOwnerId: true },
  }));
  return r?.fromOwnerId ?? 旧;
}

/**
 * 公海前负责人 的批量版：一批客户各自的「进公海前负责人」，回 客户 id → 那位（结果逐位和逐位调 公海前负责人 一致）。
 * 每位客户 旧 不同：按客户分段拉 pool-release 记录（orderBy 的 at、id 也要 select），再在内存里留 to === 该客户的 旧 的，
 * 去掉合并挪来的，取最近一条；没有记录 = 旧 自己
 */
export async function 公海前负责人们(tx: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entCustomerMerge">, 客户们: { id: string; 旧: string }[]): Promise<Map<string, string>> {
  const 旧of = new Map(客户们.map((c) => [c.id, c.旧]));
  const 记录 = await 分段查([...旧of.keys()], (段) => tx.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: "pool-release" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, at: true, customerId: true, toOwnerId: true, fromOwnerId: true } }), { 每段: 400 });
  const 对得上 = 记录.filter((r) => r.toOwnerId === 旧of.get(r.customerId));
  const 出 = new Map<string, string>();
  for (const r of await 去掉合并挪来的(tx, 对得上)) if (!出.has(r.customerId)) 出.set(r.customerId, r.fromOwnerId ?? 旧of.get(r.customerId)!);
  for (const [id, 旧] of 旧of) if (!出.has(id)) 出.set(id, 旧);
  return 出;
}

/**
 * 公海里的客户，人们 里谁是「最近一次进公海时的负责人」（P-公海-04 原负责人回避）：回 客户 id → 那位。
 * 只认最近一次：最近那条「换到占位账号」的 from 才算；曾经负责过、后来转走的人不算（范围不比项目侧 公海里历史负责人是 更宽）。
 * 只看挂占位账号的客户：负责人还是真人的是部署前进公海的老数据，调用方接着按 salesOwnerId 认。
 * db 用不限定的（看全部里）：这时候公海里的客户原负责人本来就看不到。
 * 合并客户挪来的不认（两家都在公海并的：回避只认留下那家自己最近一次进公海时那位，merge-moved-logs.ts）
 */
export async function 公海客户原负责人是(db: Pick<Prisma.TransactionClient, "user" | "customer" | "customerOwnerLog" | "entCustomerMerge">, 人们: string[], 限定客户?: string[]): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!人们.length || (限定客户 && !限定客户.length)) return 出;
  const 占位 = (await db.user.findUnique({ where: { email: 无负责人占位邮箱 }, select: { id: true } }))?.id;
  if (!占位) return 出;
  const 候选 = await db.customer.findMany({
    where: {
      salesOwnerId: 占位,
      pool: { isNot: null },
      deletedAt: null,
      ...(限定客户 ? { id: { in: 限定客户 } } : {}),
      ownerLogs: { some: { toOwnerId: 占位, fromOwnerId: { in: 人们 } } },
    },
    select: { id: true },
  });
  const 人 = new Set(人们);
  for (let i = 0; i < 候选.length; i += 400) {
    const 记录 = await 去掉合并挪来的(db, await db.customerOwnerLog.findMany({
      where: { customerId: { in: 候选.slice(i, i + 400).map((c) => c.id) }, toOwnerId: 占位 },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      select: { id: true, customerId: true, fromOwnerId: true },
    }));
    const 看过 = new Set<string>();
    for (const r of 记录) {
      if (看过.has(r.customerId)) continue;
      看过.add(r.customerId);
      if (r.fromOwnerId && 人.has(r.fromOwnerId)) 出.set(r.customerId, r.fromOwnerId);
    }
  }
  return 出;
}

/**
 * 公海里的客户，人们 里谁是「最近一次进公海时的负责人」（回避认 Customer.poolPrevOwnerId，E-417 包 2）：回 客户 id → 那位。
 * 在公海、没删、列在 人们 里、进公海还没满 90 天（E-978 冷却，pool-cooldown.ts）的才算；领走时列留着、不在公海的不算。不再区分占位负责人 / 真人负责人（老数据靠回填写了列）。
 * 包 看全部：公海里的客户原负责人本来就看不到，读列不能被回避自己挡住
 */
export async function 公海客户放回人们(db: Pick<Prisma.TransactionClient, "customer">, 人们: string[], 限定客户?: string[], 现在: Date = new Date()): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  if (!人们.length || (限定客户 && !限定客户.length)) return 出;
  const 冷却内 = { is: { at: { gte: 冷却起点(现在, (await (await import("@/lib/enterprise/return-cooldown-setting")).读冷却天数(db))) } } }; // E-978：进公海满冷却天数的不算（他能领回、看得到）
  for (const 人段 of 分片(人们, 400)) {
    if (限定客户) {
      for (const 客户段 of 分片(限定客户, 400)) {
        for (const r of await 看全部(() => db.customer.findMany({
          where: { pool: 冷却内, deletedAt: null, poolPrevOwnerId: { in: 人段 }, id: { in: 客户段 } },
          select: { id: true, poolPrevOwnerId: true },
        }))) if (r.poolPrevOwnerId) 出.set(r.id, r.poolPrevOwnerId);
      }
    } else {
      for (const r of await 看全部(() => db.customer.findMany({
        where: { pool: 冷却内, deletedAt: null, poolPrevOwnerId: { in: 人段 } },
        select: { id: true, poolPrevOwnerId: true },
      }))) if (r.poolPrevOwnerId) 出.set(r.id, r.poolPrevOwnerId);
    }
  }
  return 出;
}

/**
 * 界面灰领取按钮用（接口拦在 pool-actions.ts 领取）：这几位公海客户里原负责人是我的（Customer.poolPrevOwnerId，E-417 包 2）。回客户 id
 */
export async function 我放出去的公海客户(们: { id: string; 在公海: boolean; salesOwnerId: string }[], 我: string, 现在: Date = new Date()): Promise<string[]> {
  const 公海们 = 们.filter((c) => c.在公海);
  if (!公海们.length) return [];
  return [...(await 公海客户放回人们(prisma, [我], 公海们.map((c) => c.id), 现在)).keys()];
}

/**
 * 撤销换负责人（P-撤销-01，企业版）：被撤的那条 from → to 删掉，不另记一条（操作日志 AuditLog 照留）。
 * 只删最近那条且不是 pool-release：撤领取时被撤的是 占位 → 我 那条，进公海那条还得留着，它记着原负责人。
 * 要在把负责人还回去之前或之后调都行，条件只看记录本身
 */
export async function 删被撤的换负责人记录(
  tx: Pick<Prisma.TransactionClient, "customerOwnerLog" | "entDupeHit" | "setting" | "entCustomerStateLog" | "entCustomerClock">,
  customerId: string | string[], from: string, to: string,
  /** 谁撤的（三态 T7 撤销留痕记他）；不传记原转让人 */
  撤销人?: string,
  /** 传了就把被删的记录 id 填进去（作废异议按它认是哪次转让，T-0767） */
  撤的记录?: string[],
): Promise<Map<string, Date>> {
  // 回：被删的那条记录各自的时刻（客户 id → at）。撤销后收回通知只认不早于这次转让的通知（notice-recall.ts），别的调用方不用管
  const 时刻 = new Map<string, Date>();
  // 上千位一起撤：按客户分段（每位只看自己最近那条，段与段互不相干）
  if (Array.isArray(customerId) && customerId.length > 400) {
    for (const 段 of 分片(customerId, 400)) for (const [k, v] of await 删被撤的换负责人记录(tx, 段, from, to, 撤销人, 撤的记录)) 时刻.set(k, v);
    return 时刻;
  }
  // 一批客户（同一个 from → to）一次查、一次删：每位只删自己最近那条
  const 们 = await tx.customerOwnerLog.findMany({
    where: { customerId: { in: typeof customerId === "string" ? [customerId] : customerId }, fromOwnerId: from, toOwnerId: to, NOT: { kind: "pool-release" } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { id: true, customerId: true, kind: true, userId: true, at: true },
  });
  const 最近 = new Map<string, (typeof 们)[number]>();
  for (const r of 们) if (!最近.has(r.customerId)) 最近.set(r.customerId, r);
  // 企业版三态 T7：撤销转让留一行痕，同一对负责人 7 天内第 2 次起撤销不还原次数（tri-state-transfer.ts 记撤销转让）
  const 撤的转让 = [...最近.values()].filter((r) => r.kind === "assign");
  if (撤的转让.length) await 记撤销转让(tx, 撤的转让, from, to, 撤销人 ?? 撤的转让[0].userId);
  if (最近.size) await tx.customerOwnerLog.deleteMany({ where: { id: { in: [...最近.values()].map((r) => r.id) } } });
  // 撤销 = 负责人还回 from：挂靠审批人也跟着还（P-挂靠-02）
  await 挂靠审批跟着换(tx, [...最近.keys()].map((c) => ({ customerId: c, to: from })));
  for (const [k, r] of 最近) { 时刻.set(k, r.at); 撤的记录?.push(r.id); }
  return 时刻;
}

/**
 * 撤销放进公海（P-撤销-01，企业版）：负责人按进公海那条 pool-release 还回去，那条删掉。不信前端传的值。
 * 进公海时关掉的挂靠申请不跟着复活（挂靠申请进公海关），简单起见。
 * 老数据进公海没清负责人、没有这条的不动（负责人本来就是他）。
 * 合并客户挪来的那条不认（两家都在公海并的：还给留下那家自己进公海前的负责人，merge-moved-logs.ts）
 */
export async function 还原进公海前负责人(tx: Pick<Prisma.TransactionClient, "customer" | "customerOwnerLog" | "entCustomerMerge">, 客户们: string[]): Promise<void> {
  for (const customerId of 客户们) {
    const c = await tx.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true } });
    if (!c) continue;
    const [r] = await 去掉合并挪来的(tx, await tx.customerOwnerLog.findMany({
      where: { customerId, toOwnerId: c.salesOwnerId, kind: "pool-release" },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      select: { id: true, customerId: true, fromOwnerId: true },
    }));
    if (!r?.fromOwnerId) continue;
    await tx.customer.update({ where: { id: customerId }, data: { salesOwnerId: r.fromOwnerId } });
    await tx.customerOwnerLog.delete({ where: { id: r.id } });
  }
}

/**
 * 详情页的「历史负责人」：这位客户全部换负责人记录，按时间正序，人名换好。
 * 名字按 id 直接查、不挑在职——停用（离职）的人登不进来，但他当过负责人、转过人照旧显示名字
 */
/** 一位客户的换负责人日志原行（时间正序）：一次渲染里只读一遍——左栏历史负责人和客户三态（收三态客户 的预读）共用 */
export const 换负责人原行of = cache((customerId: string) => prisma.customerOwnerLog.findMany({ where: { customerId }, orderBy: [{ at: "asc" }, { id: "asc" }] }));

export async function 历史负责人of(customerId: string, 领取评级?: (原行: Awaited<ReturnType<typeof 换负责人原行of>>) => Promise<Map<string, string>>): Promise<换负责人记录[]> {
  const 记录 = await 换负责人原行of(customerId);
  if (!记录.length) return [];
  const 评 = await 领取评级?.(记录);
  const ids = [...new Set(记录.flatMap((r) => [r.userId, r.fromOwnerId, r.toOwnerId]).filter((x): x is string => !!x))];
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const 叫 = (id: string | null) => (id ? (名.get(id) ?? "已删除的成员") : null);
  return 记录.map((r) => ({ at: r.at.toISOString(), 操作人: r.userId === 系统.id ? 系统.name : (名.get(r.userId) ?? null), 从: 叫(r.fromOwnerId), 到: 叫(r.toOwnerId), kind: r.kind, ...(r.kind === "claim" || r.kind === "pool-assign" ? { 自己领: r.userId === r.toOwnerId } : {}), ...(r.clockReset ? { 三态归零: true as const } : {}), ...(r.reason != null ? { 原因: r.reason, 最近跟进: r.lastFollowAt?.toISOString() ?? null, 重复咨询: r.repeatCount ?? null } : {}), ...(评?.has(r.id) ? { 领取评级: 评.get(r.id) } : {}) }));
}
