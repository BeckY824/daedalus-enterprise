/**
 * 跨业务线转让、交接的「确认业务线」公共部分（T-1752 第一刀）。
 * 需确认 = 转出人的线、接手人的线、客户标签、这次一起转的项目标签，去掉空的以后不全相同；或按旧守卫（owner-same-line）会因两边线不同被拒。
 * 没设线的人、标签空和「暂不分配」不参与比；仅因接手人没设线不算。确认的线可以和接手人的线不一样（总控定）。
 * 上半是纯判断，下半查库 / 写库。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 建议业务线, 是业务线 } from "@/lib/biz-core/assign-line";
import { 同线话, 对象的线, 接手人的线, type 线名, type 线行 } from "@/lib/biz-core/owner-same-line-core";

export type 线确认 = { 种: "客户" | "项目"; id: string; 原负责人: string; 原线: string | null; 新线: 线名 };
/** 要写标签的一个对象：线确认 去掉人要选的 新线 */
export type 待确认对象 = Omit<线确认, "新线">;

/** 一位客户这次要转的东西（客户本身和 / 或他名下的项目） */
export type 跨线位 = {
  客户id: string;
  四样: { 转出人线: (线名 | null)[]; 接手人线: 线名 | null; 客户标签: string | null; 项目标签: (string | null)[] };
  需确认: boolean;
  /** 这次真换负责人、确认后要写标签的；需确认时每一个都要有一条 线确认 */
  对象: 待确认对象[];
  /** 按客户地址建议的线；判不出 = null，不预选 */
  建议线: 线名 | null;
  /** 需确认但没有可写标签的对象（只转了已有结局的别线项目）：照旧守卫的话拒 */
  拒话: string | null;
};

export const 批量转让一次最多 = 100;
export const 批量超量话 = (n: number) => `一次最多转让 ${批量转让一次最多} 个，请分批操作（这次选了 ${n} 个）`;

export const 线已变话 = "负责人或业务线刚被改过，请刷新重来";
export const 缺确认话 = "有跨业务线的还没选业务线，这一批都没有转，请选好再提交";
export const 线名不认话 = "业务线只能选内贸或外贸";
/** 写确认线 对不上时抛它：让整笔事务回滚，调用方接住后把 message 给操作人 */
export class 线已变 extends Error {
  constructor() { super(线已变话); this.name = "线已变"; }
}
/** 写确认线对不上（整笔已回滚）：接成一句拒绝，别的错照抛 */
export const 接线已变 = (e: unknown): { ok: false; error: string } => {
  if (e instanceof 线已变) return { ok: false, error: e.message };
  throw e;
};

/* ───────────── 纯判断 ───────────── */

export type 跨线对象行 = 线行 & { id: string; bizLine: string | null; ownerId: string; 已结束?: boolean;
  /** 同一次提交又改了业务线：判断按它；对象.原线 仍是库里的 */
  新标签?: string | null };

/** 一位客户这一组要不要确认。客户转不转看 转客户；项目只传这次一起转的。已归接手人的不算换 */
export function 判一位(
  接手人: string,
  组: { 客户: { id: string; bizLine: string | null; ownerId: string; 在公海?: boolean; 公海前负责人们?: readonly (string | null)[] }; 转客户: boolean; 项目: readonly 跨线对象行[] },
  org: 组织,
): Omit<跨线位, "建议线"> {
  const 接 = 接手人的线(org, 接手人);
  const 换客户 = 组.转客户 && 组.客户.ownerId !== 接手人;
  const 换项目 = 组.项目.filter((p) => p.ownerId !== 接手人);
  const 可写项目 = 换项目.filter((p) => !p.已结束);
  const 后 = (p: 跨线对象行) => (p.新标签 === undefined ? p : { ...p, bizLine: p.新标签 });
  const 对象: 待确认对象[] = [
    ...(换客户 ? [{ 种: "客户" as const, id: 组.客户.id, 原负责人: 组.客户.ownerId, 原线: 组.客户.bizLine }] : []),
    ...可写项目.map((p) => ({ 种: "项目" as const, id: p.id, 原负责人: p.ownerId, 原线: p.bizLine })),
  ];
  const 四样 = {
    转出人线: [...(换客户 ? [组.客户.ownerId] : []), ...可写项目.map((p) => p.ownerId)].map((id) => 接手人的线(org, id)),
    接手人线: 接,
    客户标签: 组.转客户 ? 组.客户.bizLine : null,
    项目标签: 可写项目.map((p) => 后(p).bizLine),
  };
  const 旧守卫话 = (行: 线行, 种: "客户" | "项目") => (接 ? 同线话(对象的线(行, org), 接, 种) : null);
  if (!对象.length) {
    // 已有结局的不改标签、也就没法确认：跨线的照旧拒
    const 拒话 = 换项目.map((p) => 旧守卫话(后(p), "项目")).find((x) => x) ?? null;
    return { 客户id: 组.客户.id, 四样, 需确认: !!拒话, 对象, 拒话 };
  }
  const 线们 = new Set([...四样.转出人线, 接, 四样.客户标签, ...四样.项目标签].filter(是业务线));
  const 旧守卫拒 = (换客户 && !!旧守卫话(组.客户, "客户")) || 可写项目.some((p) => !!旧守卫话(后(p), "项目"));
  return { 客户id: 组.客户.id, 四样, 需确认: 线们.size > 1 || 旧守卫拒, 对象, 拒话: null };
}

const 键 = (x: { 种: string; id: string }) => `${x.种}:${x.id}`;

/**
 * 交来的确认和此刻算出的结果对不对得上；对得上 = null。
 * 必须恰好是需确认各位的对象，一个不多一个不少，原负责人、原线和库里一致（页面值不可信，运行时逐项认）
 */
export function 对确认(位们: readonly 跨线位[], 确认: readonly 线确认[] | null | undefined): string | null {
  const 拒 = 位们.find((x) => x.拒话)?.拒话;
  if (拒) return 拒;
  const 交来: unknown = 确认 ?? [];
  if (!Array.isArray(交来)) return 线名不认话;
  const 要 = new Map(位们.filter((x) => x.需确认).flatMap((x) => x.对象).map((x) => [键(x), x]));
  const 见过 = new Set<string>();
  for (const c of 交来 as Partial<线确认>[]) {
    if (!c || (c.种 !== "客户" && c.种 !== "项目") || typeof c.id !== "string" || !是业务线(c.新线)) return 线名不认话;
    const k = 键(c as 线确认), 现 = 要.get(k);
    if (!现 || 见过.has(k) || c.原负责人 !== 现.原负责人 || c.原线 !== 现.原线) return 线已变话;
    见过.add(k);
  }
  return 见过.size === 要.size ? null : 缺确认话;
}

/* ───────────── 查库 / 写库 ───────────── */

type Db = Prisma.TransactionClient | typeof prisma;
/** 项目新线：这次提交同时把范围里的项目改成这条线（不传 = 没改） */
export type 跨线范围 = { 客户?: readonly string[]; 项目?: readonly string[]; 项目新线?: string | null };

const 放公海记录 = { where: { kind: "pool-release" }, select: { fromOwnerId: true } } as const;
const 客户选 = { id: true, bizLine: true, salesOwnerId: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, pool: { select: { customerId: true } }, ownerLogs: 放公海记录 } as const;

/** 范围里每位客户一条。范围要列全这次换负责人的客户、项目（随客户带走的项目也要列）。非企业版 = 空 */
export async function 算跨线(接手人: string, 范围: 跨线范围, db: Db = prisma, org?: 组织 | null): Promise<跨线位[]> {
  const o = org === undefined ? await 权限组织() : org;
  if (!o) return [];
  return 组装跨线(接手人, 范围, await 读跨线行(范围, db), o);
}

/** 范围里的项目行、客户行（项目带出的客户一起读）。批量逐个判时只读一次，再按项目分别组装 */
export async function 读跨线行(范围: 跨线范围, db: Db = prisma) {
  const 项目行 = await 分段查([...new Set(范围.项目 ?? [])], (段) => 看全部(() => db.project.findMany({ where: { id: { in: 段 }, deletedAt: null },
    select: { id: true, bizLine: true, ownerId: true, pooledAt: true, result: true, customerId: true, logs: 放公海记录 },
  })));
  const 转的客户 = new Set(范围.客户 ?? []);
  const 客户行 = await 分段查([...new Set([...转的客户, ...项目行.map((p) => p.customerId)])], (段) => 看全部(() => db.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: 客户选 })));
  return { 项目行, 客户行 };
}

/** 读来的行按范围组装（不查库）。行可以比范围多，多的不算 */
export function 组装跨线(接手人: string, 范围: 跨线范围, 行们: Awaited<ReturnType<typeof 读跨线行>>, o: 组织): 跨线位[] {
  const 范围项目 = new Set(范围.项目 ?? []);
  const 项目行 = 行们.项目行.filter((p) => 范围项目.has(p.id));
  const 转的客户 = new Set(范围.客户 ?? []);
  const 要读 = new Set([...转的客户, ...项目行.map((p) => p.customerId)]);
  const 客户行 = 行们.客户行.filter((c) => 要读.has(c.id));
  const 按客户 = new Map<string, 跨线对象行[]>();
  for (const p of 项目行) {
    const 行: 跨线对象行 = { id: p.id, bizLine: p.bizLine, ownerId: p.ownerId, 已结束: p.result != null, 在公海: !!p.pooledAt, 公海前负责人们: p.logs.map((l) => l.fromOwnerId), 新标签: 范围.项目新线 };
    const 组 = 按客户.get(p.customerId);
    if (组) 组.push(行); else 按客户.set(p.customerId, [行]);
  }
  return 客户行.map((c) => ({
    ...判一位(接手人, {
      客户: { id: c.id, bizLine: c.bizLine, ownerId: c.salesOwnerId, 在公海: !!c.pool, 公海前负责人们: c.ownerLogs.map((l) => l.fromOwnerId) },
      转客户: 转的客户.has(c.id),
      项目: 按客户.get(c.id) ?? [],
    }, o),
    建议线: 建议业务线(c),
  }));
}

/** 服务端重算后核确认；放行 = null（不需确认且没交确认也是 null），否则是拒绝的话、一行都别写。事务里传 tx 和事先取好的 org */
export async function 核确认(接手人: string, 范围: 跨线范围, 确认: readonly 线确认[] | null | undefined, db: Db = prisma, org?: 组织 | null): Promise<string | null> {
  return 对确认(await 算跨线(接手人, 范围, db, org), 确认);
}

/**
 * 把确认的线写到 Customer / Project 的 bizLine，必须在调用方的事务里、换负责人之前（条件带着原负责人和原线）。
 * 任何一条对不上就抛 线已变，整笔回滚
 */
export async function 写确认线(tx: Prisma.TransactionClient, 确认: readonly 线确认[]): Promise<void> {
  await 看全部(async () => {
    for (const c of 确认) {
      if (!是业务线(c.新线)) throw new Error(线名不认话);
      const 条件 = { id: c.id, bizLine: c.原线, deletedAt: null };
      const { count } = c.种 === "客户"
        ? await tx.customer.updateMany({ where: { ...条件, salesOwnerId: c.原负责人 }, data: { bizLine: c.新线 } })
        : await tx.project.updateMany({ where: { ...条件, ownerId: c.原负责人, result: null }, data: { bizLine: c.新线 } });
      if (count !== 1) throw new 线已变();
    }
  });
}
