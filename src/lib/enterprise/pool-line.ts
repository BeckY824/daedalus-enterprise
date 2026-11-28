/**
 * 公海按业务线看和领（E-494 第 1 阶段，复核稿 11-28）。判线一处写：公海线of（纯函数）+ 批量取料（公海客户线们 / 公海项目线们）。
 * 以后 Even 改口径只动这一个文件。
 *
 * 判线顺序（E-494 原话 + 我方兜底，等 E-495 回复）：
 *   ① 客户地址（客户四格）→ ② 项目所在地（复用 customer-region.ts 区域线of：港澳台算外贸）→ ③ 首次负责人的线（占位账号不算、没设线跳过）
 *   → ④ 手填业务线（只认内贸 / 外贸，没填或「暂不分配」跳过）→ ⑤ null = 两条线都可
 * 首次负责人 = 客户换负责人日志里最早一条「原负责人是真人」的记录（占位账号、空的不算）；项目另认项目留痕的最早 from。
 *
 * 谁受限：同 公海操作限线（pool-line-guard.ts）——系统管理员、没设业务线的人不限；其余按自己的线，只看 / 只领本线和 null 的。
 * 市场成员号码查重后的领取（dedupe-claim.ts）不走这里。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 无负责人占位邮箱 } from "../pool";
import { 看全部 } from "@/lib/team-scope";
import type { 谁 } from "./permissions";
import type { 组织 } from "./org-core";
import type { 业务线 } from "@/lib/sync/dept-policy";
import type { 客户地址 } from "./customer-v2";
import type { 线 } from "./lead-assign";
import { 区域线of, 区域定线, 区域of } from "./customer-region";
import { 是业务线 } from "./assign-line";
import { 公海操作限线 } from "./pool-line-guard";

type 库 = Prisma.TransactionClient | typeof prisma;
type 地址 = Partial<客户地址> | null | undefined;

export type 判线料 = {
  /** 按优先级排好的地址（客户行：客户 → 项目；项目行：项目 → 客户）；第一个认得出区域的说了算 */
  地址们: readonly 地址[];
  /** 首次负责人当前的成员线（没有 / 没设线 = null） */
  首次负责人线?: string | null;
  /** 手填的业务线（客户 / 项目上的 bizLine） */
  手填线?: string | null;
};

export type 公海线 = 线 | null;

/** 公海里一行算哪条线：null = 两条线都可 */
export function 公海线of(x: 判线料): 公海线 {
  for (const a of x.地址们) {
    const l = 区域定线(区域of(a));
    if (l) return l;
  }
  if (是业务线(x.首次负责人线)) return x.首次负责人线;
  if (是业务线(x.手填线)) return x.手填线;
  return null;
}

/** 这一行本线的人看得见 / 领得了：不限线、行没线、行的线 = 我的线 */
export const 本线可见 = (限: 业务线 | null, 行线: 公海线): boolean => !限 || !行线 || 行线 === 限;

/** 我受哪条线限（null = 不限），同公海操作 */
export const 公海看领限线 = 公海操作限线;

const 一批 = 800;
const 分批 = <T,>(a: readonly T[]): T[][] => {
  const 出: T[][] = [];
  for (let i = 0; i < a.length; i += 一批) 出.push(a.slice(i, i + 一批));
  return 出;
};

async function 占位Id们(db: 库): Promise<string[]> {
  return (await db.user.findMany({ where: { email: 无负责人占位邮箱 }, select: { id: true } })).map((u) => u.id);
}

/** 成员线（含停用的，EntMember 行还在）：userId → 线 */
async function 成员线们(db: 库): Promise<Map<string, string | null>> {
  return new Map((await db.entMember.findMany({ select: { userId: true, line: true } })).map((m) => [m.userId, m.line]));
}

type 客户料 = { id: string; addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null; bizLine: string | null };
type 项目料 = { id: string; customerId: string; addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null; bizLine: string | null; createdAt: Date };
const 客户列 = { id: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, bizLine: true } as const;
const 项目列 = { ...客户列, customerId: true, createdAt: true } as const;

/** 各客户最早一条真人原负责人（批量：一句取全部、内存里留最早） */
async function 客户首次负责人们(db: 库, ids: readonly string[] | null, 占位: ReadonlySet<string>): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const 取 = async (where: Prisma.CustomerOwnerLogWhereInput) => {
    const 行 = await db.customerOwnerLog.findMany({ where: { fromOwnerId: { not: null }, ...where }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { customerId: true, fromOwnerId: true } });
    for (const r of 行) if (r.fromOwnerId && !占位.has(r.fromOwnerId) && !出.has(r.customerId)) 出.set(r.customerId, r.fromOwnerId);
  };
  if (ids === null) await 取({ customer: { pool: { isNot: null } } });
  else for (const 批 of 分批(ids)) await 取({ customerId: { in: 批 } });
  return 出;
}

/** 各项目最早一条真人原负责人（项目留痕 pool-release / transfer 的 from） */
async function 项目首次负责人们(db: 库, ids: readonly string[], 占位: ReadonlySet<string>): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  for (const 批 of 分批(ids)) {
    const 行 = await db.projectNodeLog.findMany({ where: { projectId: { in: 批 }, kind: { in: ["pool-release", "transfer"] }, fromOwnerId: { not: null } }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { projectId: true, fromOwnerId: true } });
    for (const r of 行) if (r.fromOwnerId && !占位.has(r.fromOwnerId) && !出.has(r.projectId)) 出.set(r.projectId, r.fromOwnerId);
  }
  return 出;
}

/**
 * 公海客户各算哪条线。ids = null：整个客户公海（公海页用，6 万多位，一次 4 句，进程内缓存 20 秒）；给 ids：只这几位（领取用）。
 * 客户行的「项目所在地」取名下最早建的、地址不空的项目
 */
export async function 公海客户线们(db: 库, ids: readonly string[] | null): Promise<Map<string, 公海线>> {
  const 占位 = new Set(await 占位Id们(db));
  const [线表, 首次] = await Promise.all([成员线们(db), 客户首次负责人们(db, ids, 占位)]);
  const 客户们: 客户料[] = [];
  const 项目们: 项目料[] = [];
  const 取 = async (客户where: Prisma.CustomerWhereInput) => {
    客户们.push(...(await 看全部(() => db.customer.findMany({ where: { deletedAt: null, ...客户where }, select: 客户列 }))));
    项目们.push(...(await 看全部(() => db.project.findMany({ where: { deletedAt: null, customer: { deletedAt: null, ...客户where } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: 项目列 }))));
  };
  if (ids === null) await 取({ pool: { isNot: null } });
  else for (const 批 of 分批(ids)) await 取({ id: { in: 批 }, pool: { isNot: null } });
  const 项目地址of = new Map<string, 项目料>();
  for (const p of 项目们) if (!项目地址of.has(p.customerId) && 区域线of(null, p)) 项目地址of.set(p.customerId, p);
  const 出 = new Map<string, 公海线>();
  for (const c of 客户们) {
    const 人 = 首次.get(c.id);
    出.set(c.id, 公海线of({ 地址们: [c, 项目地址of.get(c.id)], 首次负责人线: 人 ? 线表.get(人) : null, 手填线: c.bizLine }));
  }
  return 出;
}

let 缓存: { 于: number; 值: Promise<Map<string, 公海线>> } | null = null;
/** 整个客户公海的线，进程内缓存 20 秒（公海页每次翻页、每个分组数都要，不能每次现算 6 万行） */
export function 整个公海客户线们(): Promise<Map<string, 公海线>> {
  const 现 = Date.now();
  if (!缓存 || process.env.NODE_ENV === "test" || 现 - 缓存.于 > 20_000) {
    const 值 = 公海客户线们(prisma, null);
    值.catch(() => { if (缓存?.值 === 值) 缓存 = null; });
    缓存 = { 于: 现, 值 };
  }
  return 缓存.值;
}
export const 忘掉公海线缓存 = (): void => { 缓存 = null; };

/** 项目各算哪条线（项目行：项目地址 → 客户地址 → 首次负责人 → 客户的首次负责人 → 手填线） */
export async function 公海项目线们(db: 库, ids: readonly string[]): Promise<Map<string, 公海线>> {
  const 出 = new Map<string, 公海线>();
  if (!ids.length) return 出;
  const 占位 = new Set(await 占位Id们(db));
  const [线表, 项首次] = await Promise.all([成员线们(db), 项目首次负责人们(db, ids, 占位)]);
  const 项目们: (项目料 & { customer: 客户料 })[] = [];
  for (const 批 of 分批(ids)) {
    项目们.push(...(await 看全部(() => db.project.findMany({ where: { id: { in: 批 }, deletedAt: null }, select: { ...项目列, customer: { select: 客户列 } } }))));
  }
  const 客户首次 = await 客户首次负责人们(db, [...new Set(项目们.map((p) => p.customerId))], 占位);
  for (const p of 项目们) {
    const 人 = 项首次.get(p.id) ?? 客户首次.get(p.customerId);
    出.set(p.id, 公海线of({ 地址们: [p, p.customer], 首次负责人线: 人 ? 线表.get(人) : null, 手填线: p.bizLine ?? p.customer.bizLine }));
  }
  return 出;
}

/** 公海页：这个人看不到的别线公海客户 id（不受限 = 空） */
export async function 别线公海客户ids(me: 谁, org: 组织 | null): Promise<string[]> {
  const 限 = 公海看领限线(me, org);
  if (!限) return [];
  const 表 = await 整个公海客户线们();
  const 出: string[] = [];
  for (const [id, l] of 表) if (!本线可见(限, l)) 出.push(id);
  return 出;
}

/** 公海页：项目行里别线的项目 id */
export async function 别线公海项目ids(me: 谁, org: 组织 | null, 项目ids: readonly string[]): Promise<Set<string>> {
  const 限 = 公海看领限线(me, org);
  if (!限 || !项目ids.length) return new Set();
  const 表 = await 公海项目线们(prisma, 项目ids);
  return new Set(项目ids.filter((id) => 表.has(id) && !本线可见(限, 表.get(id) ?? null)));
}

/** 领取在服务端挡：这批里有别线的回一句话（整批不领，同公海操作），全是本线（或不限线）回 null */
export async function 领取按线拦(db: 库, me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<string | null> {
  const 限 = 公海看领限线(me, org);
  if (!限) return null;
  const 客户ids = [...new Set(ids.客户 ?? [])];
  const 项目ids = [...new Set(ids.项目 ?? [])];
  const [客户表, 项目表] = await Promise.all([客户ids.length ? 公海客户线们(db, 客户ids) : new Map<string, 公海线>(), 公海项目线们(db, 项目ids)]);
  const 别 = [...客户表].filter(([, l]) => !本线可见(限, l)).length + [...项目表].filter(([, l]) => !本线可见(限, l)).length;
  return 别 ? `有 ${别} 个客户 / 项目不是${限}线的，只能领取本业务线（${限}）的公海客户和项目，整批没有领取` : null;
}
