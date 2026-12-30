/**
 * T-1734 离职交接「分线交给」的发起：他名下全部按业务线分成两笔待确认交接（way = 分线全部），内贸、外贸接手人各自确认。
 * 每一行只盖自己清单里的客户和项目（handover-db.ts）。整批在一个事务里，先全核完再建：任何一笔不成，一笔都不建。
 * 客户按 交接的线 分；项目、待办、计划跟客户走；判不出线的客户、挂在别人客户上的项目和待办、线索、渠道、主渠道归「其余」那一笔。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { getBusiness } from "@/lib/business";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 停用分拣, type 停用分拣结果 } from "@/lib/offboard-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 离职前了结旧转让, 旧转让作废通知, type 了结掉的 } from "@/lib/enterprise/offboard-void";
import { 待确认, 分线全部, 读ids, 离职范围of, 是分线行, 离职盖住的客户, 离职盖住的项目, 离职段 } from "@/lib/enterprise/handover-db";
import { 交接的线, 客户交接行 } from "@/lib/enterprise/handover-line-filter";
import { 客户冷却问题, 项目冷却问题, 读冷却设置 } from "@/lib/enterprise/return-cooldown-db";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";

type 线 = "内贸" | "外贸";

export type 离职确认 = {
  客户: string[];
  项目: string[];
  /** 实际转过去的「N 位客户、M 个项目…」；一样没转成为空 */
  段: string;
  /** 转不了跳过的（交接期间被放回公海、换了人、结束了、删了）：几位客户、几个项目，没有为空 */
  跳过: string;
  /** 全部那种的分拣明细（留痕用） */
  分?: Awaited<ReturnType<typeof 停用分拣>>;
  /** 随客户带走的同事待分配项目（E-339）：事务提交后调用方发 离职带走待分配通知 */
  同事待分配: 同事待分配条[];
  /** 别线项目不随客户交、留在原负责人名下的个数（1212A-70f）；没有 = 缺省 */
  留别线?: number;
};

/** 确认那一刻在写入同一事务里判到跨线：整笔不写，交接还是待确认（1212A-70f） */
export type 离职确认跨线 = { 跨线: string; 点: { 字?: string; 编号?: string } };

/** 按 交接的线 判线要读的客户字段（发起、确认同一份） */
const 判线字段 = { id: true, bizLine: true, salesOwnerId: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, ownerLogs: { where: { kind: "pool-release" }, select: { fromOwnerId: true } } } as const;

export type 分线结果 =
  | {
      ok: true;
      发起: { 交接: string; 接手人: string; 线: 线; 其余: boolean; 客户: string[]; 项目: string[]; 段: string }[];
      /** 已被别的待确认交接盖住、这次没算进去的客户数 */
      跳过: number;
      /** 跟客户走、但项目标的线和那一笔相反的项目数 */
      跨线项目: number;
    }
  | { ok: false; error: string };

export async function 发起分线交给(me: 谁, fromId: string, 参: { 内贸: string; 外贸: string; 其余给?: 线 }, 现在: Date = new Date()): Promise<分线结果> {
  // 组织、设置、离职人的线事务外读好（事务里读会占着唯一连接）
  const org = await 权限组织();
  if (!org) return { ok: false, error: "组织架构还没设好，不能按业务线分" };
  const 设置 = await 读冷却设置();
  const 带项目 = (await getBusiness()).projectMode === true;
  const 离职线 = (await prisma.entMember.findUnique({ where: { userId: fromId }, select: { line: true } }))?.line;
  const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [参.内贸, 参.外贸] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  let 旧: 了结掉的[] = [];
  const 结 = await 看全部(() => 查完再写(async (tx): Promise<分线结果> => {
    const 行们 = await tx.entHandover.findMany({ where: { kind: "离职", fromUserId: fromId, status: 待确认 }, select: { way: true, customerIds: true, projectIds: true } });
    if (行们.some((h) => 是分线行(h.way) || 离职范围of(h.way) === "全部")) return { ok: false, error: "TA 名下的已经全部交给别人、在等确认：先撤回这笔，或等对方确认" };
    const 盖客 = new Set(行们.flatMap((h) => [...(离职盖住的客户(h) ?? [])]));
    const 盖项 = new Set(行们.flatMap((h) => [...(离职盖住的项目(h) ?? [])]));

    const 分 = await 停用分拣(tx, fromId, "转交", true);
    const 全项目 = 带项目 ? await 分段查(分.项目, (段) => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true, bizLine: true } })) : [];
    const 项目们 = 全项目.filter((p) => !盖项.has(p.id) && !盖客.has(p.customerId));
    const 没盖的 = async (ids: string[], 读: (段: string[]) => Promise<{ id: string; customerId: string | null }[]>) =>
      盖客.size ? (await 分段查(ids, 读)).filter((x) => !x.customerId || !盖客.has(x.customerId)).map((x) => x.id) : ids;
    const 待办 = await 没盖的(分.待办, (段) => tx.task.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
    const 计划 = await 没盖的(分.计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
    const 客户们 = await 分段查(分.客户.filter((id) => !盖客.has(id)), (段) => tx.customer.findMany({
      where: { id: { in: 段 } },
      select: 判线字段,
    }));
    const 客线 = new Map(客户们.map((c) => [c.id, 交接的线(客户交接行(c), 离职线, org)]));
    const 数 = { 内贸: 0, 外贸: 0 };
    for (const l of 客线.values()) if (l) 数[l]++;
    // 其余给：没传按离职人的线，没设线给客户多的一边（一样多给内贸）；只有一条线有客户时并到那一笔
    let 其余给: 线 = 参.其余给 ?? (离职线 === "内贸" || 离职线 === "外贸" ? 离职线 : 数.外贸 > 数.内贸 ? "外贸" : "内贸");
    if (!数[其余给]) {
      const 另 = 其余给 === "内贸" ? "外贸" : "内贸";
      if (数[另]) 其余给 = 另;
    }

    const 笔们 = (["内贸", "外贸"] as const).map((l) => {
      const 其余 = l === 其余给;
      const 客户 = 客户们.filter((c) => (客线.get(c.id) ?? 其余给) === l).map((c) => c.id);
      const 客集 = new Set(客户);
      const 本项目 = 项目们.filter((p) => 客集.has(p.customerId) || (其余 && !客线.has(p.customerId)));
      return { 线: l, 其余, 接手人: 参[l], 客户, 项目: 本项目 };
    });
    // 待办、计划跟客户走：不在任何一笔客户清单里的归其余
    const 跟 = async (ids: string[], 读: (段: string[]) => Promise<{ customerId: string | null }[]>) => {
      const n = { 内贸: 0, 外贸: 0 };
      for (const x of await 分段查(ids, 读)) n[(x.customerId && 客线.get(x.customerId)) || 其余给]++;
      return n;
    };
    const 待办数 = await 跟(待办, (段) => tx.task.findMany({ where: { id: { in: 段 } }, select: { customerId: true } }));
    const 计划数 = await 跟(计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 } }, select: { customerId: true } }));
    const 建 = 笔们.map((b) => {
      const 个数 = {
        客户: b.客户.length, 项目: b.项目.length, 计划和待办: 待办数[b.线] + 计划数[b.线],
        线索: b.其余 ? 分.线索.length : 0, 渠道: b.其余 ? 分.渠道.length : 0, 主渠道: b.其余 ? 分.主渠道.length : 0,
      };
      return { ...b, 个数, 段: 离职段(个数) };
    }).filter((b) => b.段);
    if (!建.length) return { ok: false, error: "没有要交的" };

    // 先每一笔都核完再建：中途返回 { ok: false } 不会回滚已建的行
    for (const b of 建) {
      const 人线 = org.成员.get(b.接手人)?.line;
      if (人线 && 人线 !== b.线) return { ok: false, error: `「${名.get(b.接手人) ?? ""}」是${人线}线的，不能接${b.线}这一笔` };
      const 冷 = (await 客户冷却问题(b.客户, b.接手人, me.id, 现在, true, tx, 设置))
        ?? (b.其余 ? await 项目冷却问题(b.项目.map((p) => p.id), b.接手人, me.id, 现在, true, tx, 设置) : null);
      if (冷) return { ok: false, error: `${b.线}接手人「${名.get(b.接手人) ?? ""}」：${冷}` };
    }
    旧 = await 离职前了结旧转让(tx, 建.flatMap((b) => b.客户), me.id);
    const 发起: Extract<分线结果, { ok: true }>["发起"] = [];
    let 跨线项目 = 0;
    for (const b of 建) {
      const 项目 = b.项目.map((p) => p.id);
      const h = await tx.entHandover.create({
        data: {
          kind: "离职", way: 分线全部, fromUserId: fromId, toUserId: b.接手人, byUserId: me.id,
          customerIds: JSON.stringify(b.客户), projectIds: JSON.stringify(项目),
          counts: JSON.stringify({ ...b.个数, 分线: b.线 === "内贸" ? 1 : 2, 其余: b.其余 ? 1 : 0 }),
        },
      });
      跨线项目 += b.项目.filter((p) => p.bizLine === (b.线 === "内贸" ? "外贸" : "内贸")).length;
      发起.push({ 交接: h.id, 接手人: b.接手人, 线: b.线, 其余: b.其余, 客户: b.客户, 项目, 段: b.段 });
    }
    return { ok: true, 发起, 跳过: 分.客户.filter((id) => 盖客.has(id)).length, 跨线项目 };
  }, { timeout: 30_000 }));
  if (结.ok) await 旧转让作废通知(旧, fromId, me.id);
  return 结;
}

/**
 * 确认一笔分线行（事务里，先于任何写入）：按此刻的数据重新分，只拿这条线的客户和它们的项目、待办、计划。
 * 「其余」那一笔另带判不出线的客户、不在他可转客户上的项目和待办（别处，调用方照整包走 留下别线项目）、线索、渠道、主渠道。
 * 被别的待确认单条行盖住的不动。接手人的线、清单里客户的线和这一笔不符 = { 不符 }，整笔不写。
 */
export async function 分线分拣(
  tx: Prisma.TransactionClient, h: { id: string; fromUserId: string; customerIds: string }, to: string, 带项目: boolean, org: Awaited<ReturnType<typeof 权限组织>>,
): Promise<{ 不符: string } | { 分: 停用分拣结果; 跟: Pick<停用分拣结果, "项目" | "待办" | "计划"> }> {
  if (!org) return { 不符: "组织架构还没设好，不能按业务线分" };
  const from = h.fromUserId;
  const 本行 = await tx.entHandover.findUnique({ where: { id: h.id }, select: { counts: true } });
  const 记 = JSON.parse(本行?.counts || "{}") as { 分线?: number; 其余?: number };
  const 线: 线 = 记.分线 === 2 ? "外贸" : "内贸";
  const 其余 = 记.其余 === 1;
  const 人线 = org.成员.get(to)?.line;
  if (人线 && 人线 !== 线) return { 不符: `接手人现在是${人线}线的，不能接${线}这一笔；请发起人撤回后换人` };

  const 别行 = await tx.entHandover.findMany({ where: { kind: "离职", fromUserId: from, status: 待确认, way: { not: 分线全部 } }, select: { way: true, customerIds: true, projectIds: true } });
  const 盖客 = new Set(别行.flatMap((x) => [...(离职盖住的客户(x) ?? [])]));
  const 盖项 = new Set(别行.flatMap((x) => [...(离职盖住的项目(x) ?? [])]));
  const 离职线 = (await tx.entMember.findUnique({ where: { userId: from }, select: { line: true } }))?.line;
  const 分 = await 停用分拣(tx, from, "转交", true);
  if (!带项目) 分.项目 = [];
  const 可转 = new Set(分.客户);
  const 客户们 = await 分段查(分.客户.filter((id) => !盖客.has(id)), (段) => tx.customer.findMany({ where: { id: { in: 段 } }, select: 判线字段 }));
  const 客线 = new Map(客户们.map((c) => [c.id, 交接的线(客户交接行(c), 离职线, org)]));
  const 原 = new Set(读ids(h.customerIds));
  const 改线 = [...客线].filter(([id, l]) => 原.has(id) && l && l !== 线).length;
  if (改线) return { 不符: `发起之后有 ${改线} 位客户的业务线改了，和${线}这一笔对不上；请发起人撤回后重新分` };
  const 客户 = 客户们.filter((c) => (客线.get(c.id) ?? (其余 ? 线 : null)) === 线).map((c) => c.id);
  const 本客 = new Set(客户);

  // 项目、待办、计划跟客户走；不在他可转客户上的归其余
  const 归 = async (ids: string[], 读: (段: string[]) => Promise<{ id: string; customerId: string | null }[]>) => {
    const 行 = await 分段查(ids, 读);
    return {
      跟: 行.filter((x) => x.customerId && 本客.has(x.customerId)).map((x) => x.id),
      别: 其余 ? 行.filter((x) => !x.customerId || (!可转.has(x.customerId) && !盖客.has(x.customerId))).map((x) => x.id) : [],
    };
  };
  const 项目 = await 归(分.项目.filter((id) => !盖项.has(id)), (段) => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
  const 待办 = await 归(分.待办, (段) => tx.task.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
  const 计划 = await 归(分.计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } }));
  return {
    分: { ...分, 客户, 项目: 项目.别, 待办: 待办.别, 计划: 计划.别, 线索: 其余 ? 分.线索 : [], 渠道: 其余 ? 分.渠道 : [], 主渠道: 其余 ? 分.主渠道 : [] },
    跟: { 项目: 项目.跟, 待办: 待办.跟, 计划: 计划.跟 },
  };
}
