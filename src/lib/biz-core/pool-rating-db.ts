/**
 * 公海认领评级：开关、取信号、存、重算、领取时记下（T-1176）。开关关着：不算、不存、不查。
 * 存的行不分人看，给人看一律走 pool-rating-read.ts。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import { 看全部 } from "@/lib/team-scope";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 有联系方式们 } from "@/lib/biz-core/contact-has";
import { 有规矩 } from "@/lib/house-rules";
import { 算评级, 评级版本, type 评级信号, type 评级结果 } from "@/lib/biz-core/pool-rating";

export const 公海评级开关key = "enterprise.pool_rating.on";
export async function 公海评级开着(): Promise<boolean> {
  return 有规矩("公海") && (await getSetting<boolean>(公海评级开关key)) === true;
}

/** 名字对这个人要打码的公海客户：评级当「未评」，不进按评级的排序、筛选、计数 */
export async function 看不到评级的公海客户(userId: string): Promise<string[] | "全部"> {
  const 码 = await 名字打码器(userId);
  if (!码.要打) return [];
  // 全打码的人不用读全公海、不用传名单
  if (码.全藏) return "全部";
  return (await prisma.customerPool.findMany({ select: { customerId: true } })).map((p) => p.customerId).filter((id) => 码.打(id));
}

type 库 = Prisma.TransactionClient;
const 归组 = <T>(行: readonly T[], 键: (x: T) => string): Map<string, T[]> => {
  const 出 = new Map<string, T[]>();
  for (const x of 行) { const k = 键(x); const a = 出.get(k); if (a) a.push(x); else 出.set(k, [x]); }
  return 出;
};
const 原文 = (raw: string): 评级信号["原"] => {
  let o: Record<string, unknown> = {};
  try { o = (JSON.parse(raw) ?? {}) as Record<string, unknown>; } catch { /* 留档坏了当没有 */ }
  const v = (k: string) => String(o[k] ?? "");
  return { 状态: v("原客户状态"), 未成交原因: v("原未成交原因"), 标签: v("原标签"), 类型: v("原客户类型") };
};

/** 一批客户（≤500）的信号。db 给事务客户端时在事务里读 */
export async function 取评级信号(db: 库, ids: string[]): Promise<Map<string, 评级信号>> {
  const 出 = new Map<string, 评级信号>();
  for (const 段 of 分片(ids)) {
    const 在 = { in: 段 };
    const 客户 = await db.customer.findMany({ where: { id: 在, deletedAt: null }, select: { id: true, name: true, poolReturns: true, poolInvalidAt: true, addrProvince: true, channel: { select: { name: true } } } });
    const 跟 = 归组(await db.followUp.findMany({ where: { customerId: 在, deletedAt: null }, select: { customerId: true, occurredAt: true, createdAt: true, content: true } }), (x) => x.customerId!);
    const 项 = 归组(await db.project.findMany({ where: { customerId: 在, deletedAt: null, phase: { in: ["商机", "订单"] } }, select: { customerId: true, phase: true, result: true } }), (x) => x.customerId!);
    // 有电话、有微信邮箱和公海页「有无电话」同一套判法
    const 有电话们 = await 有联系方式们(db, 段, "电话"), 有微邮们 = await 有联系方式们(db, 段, "微信邮箱");
    const 外 = new Map((await db.customerExtra.findMany({ where: { customerId: 在 }, select: { customerId: true, source: true } })).map((x) => [x.customerId, x]));
    const 档 = new Map((await db.entExternalRef.findMany({ where: { entity: "customer", targetId: 在 }, select: { targetId: true, raw: true } })).map((x) => [x.targetId, x.raw]));
    // 号码和别的客户一样的几位：整批查一次，走 (kind, numberKey) 索引；回收站里的不算「别人」
    const 重 = new Set((await db.$queryRawUnsafe<{ id: string }[]>(
      `SELECT DISTINCT a."customerId" AS id FROM "ContactMethod" a JOIN "ContactMethod" b ON b."kind" = a."kind" AND b."numberKey" = a."numberKey" AND b."customerId" <> a."customerId" JOIN "Customer" c ON c.id = b."customerId" AND c."deletedAt" IS NULL WHERE a."numberKey" <> '' AND a."customerId" IN (${段.map(() => "?").join(",")})`,
      ...段)).map((x) => x.id));
    for (const c of 客户) {
      const p = 项.get(c.id) ?? [], e = 外.get(c.id);
      出.set(c.id, {
        名称: c.name,
        跟进: (跟.get(c.id) ?? []).map((f) => ({ 时刻: f.occurredAt, 建于: f.createdAt, 内容: f.content })),
        进过商机: p.length > 0,
        // 记「无效结束」的订单落的是异常状态，不算成交
        成交过: p.some((x) => x.phase === "订单" && x.result !== "异常状态" && x.result !== "丢单"),
        退回次数: c.poolReturns ?? 0,
        有电话: 有电话们.has(c.id),
        有微信邮箱: 有微邮们.has(c.id),
        来源: `${c.channel?.name ?? ""}${e?.source ?? ""}`,
        有省份: !!c.addrProvince,
        原: 原文(档.get(c.id) ?? ""),
        已标无效: c.poolInvalidAt !== null,
        号码重复: 重.has(c.id),
      } satisfies 评级信号);
    }
  }
  return 出;
}

const 行of = (customerId: string, r: 评级结果, 现在: Date) => ({ customerId, grade: r.级, score: r.分, basis: JSON.stringify(r.依据), reason: r.理由, needCheck: r.先核对, version: 评级版本, at: 现在 });

/** 重算这些客户并存下（一段一个短事务，不堵写）。开关关着什么都不做。回写了几位 */
export async function 重算公海评级(ids: readonly string[], 现在: Date): Promise<number> {
  if (!(await 公海评级开着())) return 0;
  let 数 = 0;
  for (const 段 of 分片(ids)) {
    const 行 = [...(await 看全部(() => 取评级信号(prisma as unknown as 库, 段)))].map(([id, s]) => 行of(id, 算评级(s, 现在), 现在));
    await prisma.$transaction(async (tx) => {
      await tx.customerPoolRating.deleteMany({ where: { customerId: { in: 段 } } });
      await tx.customerPoolRating.createMany({ data: 行 });
    });
    数 += 行.length;
  }
  return 数;
}

/**
 * 该重算的公海客户：没算过、口径换了、早于 界（当天夜扫时刻），或算完之后又进过公海 / 改过客户 / 改过沟通 / 加过号码。
 * 后三样只看 界 之后的改动（早于 界 算的已经整个算进第一段）：从改动那张表的时间索引往回找，CROSS JOIN 钉住顺序，
 * 不然每分钟要把全公海扫三遍。时间列库里是毫秒整数
 */
export async function 待重算公海客户(界: Date): Promise<string[]> {
  const t = 界.getTime();
  const 行 = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT p."customerId" AS id FROM "CustomerPool" p LEFT JOIN "CustomerPoolRating" r ON r."customerId" = p."customerId"
     WHERE (r."customerId" IS NULL OR r."version" <> ? OR r."at" < ? OR p."at" > r."at") AND EXISTS (SELECT 1 FROM "Customer" c WHERE c.id = p."customerId" AND c."deletedAt" IS NULL)
     UNION SELECT r."customerId" FROM "Customer" c CROSS JOIN "CustomerPoolRating" r ON r."customerId" = c.id JOIN "CustomerPool" p ON p."customerId" = c.id WHERE c."updatedAt" > ? AND c."updatedAt" > r."at" AND +c."deletedAt" IS NULL
     UNION SELECT r."customerId" FROM "FollowUp" f CROSS JOIN "CustomerPoolRating" r ON r."customerId" = f."customerId" JOIN "CustomerPool" p ON p."customerId" = r."customerId" WHERE f."updatedAt" > ? AND f."updatedAt" > r."at"
     UNION SELECT r."customerId" FROM "ContactMethod" m CROSS JOIN "CustomerPoolRating" r ON r."customerId" = m."customerId" JOIN "CustomerPool" p ON p."customerId" = r."customerId" WHERE m."createdAt" > ? AND m."createdAt" > r."at"`,
    评级版本, t, t, t, t);
  return 行.map((x) => x.id);
}

let 在算 = false;
/** 钟上一遍（每分钟）：过了 00:05 全公海当天重算一次，平时只算有变化的。中断了下一遍接着算；上一遍没跑完不叠 */
export async function 公海评级钟一遍(现在: Date = new Date()): Promise<number> {
  if (在算 || !(await 公海评级开着())) return 0;
  在算 = true;
  try {
    const 界 = new Date(现在);
    界.setHours(0, 5, 0, 0);
    if (界 > 现在) 界.setDate(界.getDate() - 1);
    return await 重算公海评级(await 待重算公海客户(界), 现在);
  } finally {
    在算 = false;
  }
}

/**
 * 公海领取 / 分配时记下当时的级、分、口径版本（给以后回看准不准，不给员工看）。在换负责人的同一个事务里调。
 * 没存过分的记「未评」（级、分留空），不在事务里当场算
 */
export async function 记领取评级(tx: 库, 换: readonly { customerId: string; to: string }[], 操作人: string, kind: string, 现在: Date = new Date()): Promise<void> {
  if (!(await 公海评级开着())) return;
  const ids = [...new Set(换.map((x) => x.customerId))];
  const 有 = new Map((await 分段查(ids, (段) => tx.customerPoolRating.findMany({ where: { customerId: { in: 段 } }, select: { customerId: true, grade: true, score: true, version: true } }))).map((r) => [r.customerId, r]));
  const data = 换.map((x) => {
    const r = 有.get(x.customerId);
    return { customerId: x.customerId, toUserId: x.to, byUserId: 操作人, kind, grade: r?.grade ?? null, score: r?.score ?? null, version: r?.version ?? 评级版本, at: 现在 };
  });
  if (data.length) await tx.customerPoolRatingClaim.createMany({ data });
}
