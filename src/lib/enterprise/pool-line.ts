/**
 * 公海按业务线看和领（E-494 第 1 阶段，客户最终口径 E-500 11-28）。判线一处写：公海线of（纯函数）+ 批量取料（公海客户线们 / 公海项目线们）。
 * 以后 Even 改口径只动这一个文件。
 *
 * 判线链条（E-500，r3 加电话 E-505）：⓪ 管理设线（系统管理员设 / 改的线，poolLine）最先认、压过下面所有；没设才走：
 *   ① 项目地址 → ② 客户地址（大陆不含港澳台 = 内贸，其余含港澳台 = 外贸，复用 customer-region.ts 区域判）
 *   → ②½ 电话（客户和联系人的号码：大陆手机 = 内贸，+ / 00 开头非 86 = 外贸，大陆座机不判；号码互相打架 = 这一步判不出，常量 电话冲突即判不出 默认 true 时整条判不出、不往下看首次负责人，E-509）
 *   → ③ 首次负责人的线（客户换负责人日志里最早的「合格」原负责人：占位账号、没设线的、市场类不承担业务线的角色都跳过，往日志里下一位找；全跳完才落到 ④ 现负责人）
 *   → ④ 现负责人的线（占位账号不算）→ 判不出（管理设线存在专用列 poolLine，见 设公海线，flowLine 不参与公海判线）（常量 未定线）
 *   不拿手填业务线（bizLine）兜底。
 * 谁看 / 谁领（公海看领范围）：销售、销售管理、条线总管理只看只领本线；系统管理员两线都看都领；没设业务线的非系统管理员没有公海权限，
 *   除非系统管理员给他单勾了「公海两线都看」（EntMember.poolBoth，E-506，只影响公海，不改线索分配）；
 *   判不出的行：设了线的人和系统管理员都看得到，谁都领不了，系统管理员设线之后才进对应线。
 * 市场成员号码查重后的领取（dedupe-claim.ts）不走这里；全局搜索照旧。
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
import { 区域定线, 区域of, 按区域分配的角色们 } from "./customer-region";
import { 是业务线 } from "./assign-line";
import { 企业版 } from "./switch";
import { 是系统管理员 } from "./permissions";
import { 客户显名, 显名列 } from "./customer-title";
import { 没设线看公海话, 报错理由最长 } from "./pool-line-text";
import { 规整手机号 } from "@/lib/phone";
import { 是占位号 } from "@/lib/placeholder-phone";

type 库 = Prisma.TransactionClient | typeof prisma;
type 地址 = Partial<客户地址> | null | undefined;

/** 判不出（地址、首次负责人、现负责人、管理设线都没有） */
export const 未定线 = "未定线" as const;

/**
 * 号码打架（同一客户既有大陆号又有境外号，或多个号码互相矛盾）时怎么办。Even 11-29 E-509：直接判不出，不往下看首次负责人。
 * true = 整条落成判不出（只有管理设线能救）；false = 这一步当没判出，接着看首次负责人 → 现负责人
 */
export const 电话冲突即判不出 = true;

/** 一个号码判哪条线：大陆手机 1[3-9]xx 11 位（可带 +86 / 86）= 内贸；+ / 00 开头非 86（含 852 / 853 / 886）= 外贸；大陆座机、占位号、认不出的 = null 不判 */
export function 号码线(v: string | null | undefined): 线 | null {
  if (!v || 是占位号(v)) return null;
  const s = 规整手机号(v);
  if (/^1[3-9]\d{9}$/.test(s)) return "内贸";
  if (s.startsWith("+") && !/^\+86/.test(s) && /^\+\d{7,}/.test(s)) return "外贸";
  return null;
}

/** 一堆号码合起来判：都不判 = null；都同一线 = 那条线；既有内贸又有外贸 = 冲突 */
export function 电话定线(号码们: readonly (string | null | undefined)[]): 线 | null | "冲突" {
  const 线们 = new Set(号码们.map(号码线).filter((l): l is 线 => !!l));
  return 线们.size > 1 ? "冲突" : ([...线们][0] ?? null);
}

export type 判线料 = {
  /** 按优先级排好的地址（项目 → 客户）；第一个认得出区域的说了算 */
  地址们: readonly 地址[];
  /** 客户和联系人的号码（地址判不出时才看；空 = 这一步跳过） */
  电话们?: readonly (string | null | undefined)[];
  /** 首次负责人当前的成员线（没有 / 没设线 / 市场类 = null） */
  首次负责人线?: string | null;
  /** 现负责人当前的成员线（占位账号、没设线 = null） */
  现负责人线?: string | null;
  /** 管理给判不出的行设的线（poolLine） */
  管理设线?: string | null;
};

export type 公海线 = 线 | typeof 未定线;

/** 公海里一行算哪条线：内贸 / 外贸 / 未定线（判不出） */
export function 公海线of(x: 判线料, 冲突即判不出: boolean = 电话冲突即判不出): 公海线 {
  // 管理设线（系统管理员设 / 改的线，E-494 r3 E-505「判错了管理员能改线」）排最前：改线要压过地址、电话、负责人的判法，否则判错的行改不动
  if (是业务线(x.管理设线)) return x.管理设线;
  for (const a of x.地址们) {
    const l = 区域定线(区域of(a));
    if (l) return l;
  }
  const 电 = 电话定线(x.电话们 ?? []);
  if (电 === "冲突") {
    // 号码打架：默认整条判不出，只认管理设线（系统管理员改线，E-494 r3）；关掉开关时当这一步没判出、接着往下
    if (冲突即判不出) return 未定线;
  } else if (电) return 电;
  for (const l of [x.首次负责人线, x.现负责人线]) if (是业务线(l)) return l;
  return 未定线;
}

/** 这个人看 / 领公海的范围 */
export type 范围 = {
  /** 只能本线（null = 两线都行：系统管理员） */
  限: 业务线 | null;
  /** 没设业务线的非系统管理员：没有公海权限 */
  无权: boolean;
  /** 不拦（不是企业版、测试里没开按线） */
  放行?: boolean;
  /** 是系统管理员（只有他有设线 / 改线入口、能看报错名单；勾了「公海两线都看」的人限也是 null，但不是他，E-494 r3 审查必改 1） */
  管: boolean;
};
export function 公海看领范围(me: 谁, org: 组织 | null): 范围 {
  const 放 = { 限: null, 无权: false, 放行: true, 管: false };
  if (!企业版() || !org) return 放;
  // 测试钩子（同 公海分组缓存测试）：别的测试的夹具没有地址、判出来都是判不出，默认关；按线的用例自己打开
  // 只认 vitest 自己设的 VITEST（生产进程里没人设它；tests/ent-pool-line-hook-guard.test.ts 钉死源码只有这一种写法）
  if (process.env.VITEST === "true" && !(globalThis as { __公海按线测试?: boolean }).__公海按线测试) return 放;
  if (是系统管理员(me, org)) return { 限: null, 无权: false, 管: true };
  // 限哪条线 = 自己成员记录上的业务线；没设线 = 没有公海权限（E-500：设了线再开）
  const m = org.成员.get(me.id);
  // 单勾「公海两线都看」的人（E-506）：两线都看都领，不管设没设线；只管公海，线索分配不读它
  if (m?.公海两线 && !m.line) return { 限: null, 无权: false, 管: false };
  const 限 = m?.line ?? null;
  return { 限, 无权: !限, 管: false };
}
/** 范围里一行看得见：判不出的设了线的人都看得到 */
export const 行可见 = (r: 范围, 行线: 公海线): boolean => r.放行 || (!r.无权 && (行线 === 未定线 || !r.限 || 行线 === r.限));
/** 范围里一行领得了：判不出的谁都领不了 */
export const 行可领 = (r: 范围, 行线: 公海线): boolean => !!r.放行 || (!r.无权 && 行线 !== 未定线 && (!r.限 || 行线 === r.限));
const 不受限 = (r: 范围): boolean => !!r.放行;
/** 看公海时不用判线：放行的、系统管理员（限 null、有权）。无权的不在内，下面这些函数仍照实算（调用方应先用 公海无权 短路） */
const 不看线 = (r: 范围): boolean => !!r.放行 || r.管;
/** 没设业务线的非系统管理员：公海什么都看不到、什么都不能动（调用方先判这个，别去生成整公海的排掉名单） */
export const 公海无权 = (me: 谁, org: 组织 | null): boolean => 公海看领范围(me, org).无权;

const 一批 = 800;
export const 分批 = <T,>(a: readonly T[]): T[][] => {
  const 出: T[][] = [];
  for (let i = 0; i < a.length; i += 一批) 出.push(a.slice(i, i + 一批));
  return 出;
};

async function 占位Id们(db: 库): Promise<string[]> {
  return (await db.user.findMany({ where: { email: 无负责人占位邮箱 }, select: { id: true } })).map((u) => u.id);
}

/** 成员线（含停用的，EntMember 行还在）：userId → 线；市场类（市场管理、渠道运营）不承担业务线，当没有 */
async function 成员线们(db: 库): Promise<Map<string, string | null>> {
  return new Map((await db.entMember.findMany({ select: { userId: true, line: true, bizRole: true } })).map((m) => [m.userId, 按区域分配的角色们.includes(m.bizRole as never) ? null : m.line]));
}

type 客户料 = { id: string; phone: string; salesOwnerId: string; poolLine: string | null; addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null; bizLine: string | null };
type 项目料 = { id: string; customerId: string; ownerId: string; poolLine: string | null; addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null; bizLine: string | null; createdAt: Date };
const 客户列 = { id: true, phone: true, salesOwnerId: true, poolLine: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, bizLine: true } as const;
const 项目列 = { id: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, bizLine: true, ownerId: true, poolLine: true, customerId: true, createdAt: true } as const;

/** 首次负责人合格：不是占位账号、有业务线（没设线 / 市场类在 成员线们 里是 null）；不合格的跳过，往日志里下一位找（E-500） */
const 合格首次 = (id: string, 占位: ReadonlySet<string>, 线表: ReadonlyMap<string, string | null>): boolean => !占位.has(id) && 是业务线(线表.get(id));

/** 客户的号码们：客户自己的联系电话 + 名下没删的联系人电话（判线「看电话」那一步用）。ids = null：整个客户公海 */
async function 客户电话们(db: 库, 客户们: readonly { id: string; phone: string }[], ids: readonly string[] | null): Promise<Map<string, string[]>> {
  const 出 = new Map<string, string[]>(客户们.map((c) => [c.id, c.phone ? [c.phone] : []]));
  const 取 = async (where: Prisma.ContactWhereInput) => {
    for (const r of await 看全部(() => db.contact.findMany({ where: { deletedAt: null, phone: { not: null }, ...where }, select: { customerId: true, phone: true } }))) {
      if (r.phone) 出.get(r.customerId)?.push(r.phone);
    }
  };
  if (ids === null) await 取({ customer: { pool: { isNot: null }, deletedAt: null } });
  else for (const 批 of 分批(ids)) await 取({ customerId: { in: 批 } });
  return 出;
}

/** 各客户最早一位合格的原负责人（批量：一句取全部、内存里留最早） */
async function 客户首次负责人们(db: 库, ids: readonly string[] | null, 占位: ReadonlySet<string>, 线表: ReadonlyMap<string, string | null>): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const 取 = async (where: Prisma.CustomerOwnerLogWhereInput) => {
    const 行 = await 看全部(() => db.customerOwnerLog.findMany({ where: { fromOwnerId: { not: null }, ...where }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { customerId: true, fromOwnerId: true } }));
    for (const r of 行) if (r.fromOwnerId && 合格首次(r.fromOwnerId, 占位, 线表) && !出.has(r.customerId)) 出.set(r.customerId, r.fromOwnerId);
  };
  if (ids === null) await 取({ customer: { pool: { isNot: null } } });
  else for (const 批 of 分批(ids)) await 取({ customerId: { in: 批 } });
  return 出;
}

/** 各项目最早一位合格的原负责人（项目留痕 pool-release / transfer 的 from） */
async function 项目首次负责人们(db: 库, ids: readonly string[], 占位: ReadonlySet<string>, 线表: ReadonlyMap<string, string | null>): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  for (const 批 of 分批(ids)) {
    const 行 = await 看全部(() => db.projectNodeLog.findMany({ where: { projectId: { in: 批 }, kind: { in: ["pool-release", "transfer"] }, fromOwnerId: { not: null } }, orderBy: [{ at: "asc" }, { id: "asc" }], select: { projectId: true, fromOwnerId: true } }));
    for (const r of 行) if (r.fromOwnerId && 合格首次(r.fromOwnerId, 占位, 线表) && !出.has(r.projectId)) 出.set(r.projectId, r.fromOwnerId);
  }
  return 出;
}

/**
 * 公海客户各算哪条线。ids = null：整个客户公海（公海页用，6 万多位，一次 4 句，进程内缓存 20 秒）；给 ids：只这几位（领取用）。
 * 客户行的「项目所在地」取名下最早建的、地址不空的项目
 */
export async function 公海客户线们(db: 库, ids: readonly string[] | null, 含非公海 = false): Promise<Map<string, 公海线>> {
  const 占位 = new Set(await 占位Id们(db));
  const 线表 = await 成员线们(db);
  const 首次 = await 客户首次负责人们(db, ids, 占位, 线表);
  const 客户们: 客户料[] = [];
  const 项目们: 项目料[] = [];
  const 取 = async (客户where: Prisma.CustomerWhereInput) => {
    客户们.push(...(await 看全部(() => db.customer.findMany({ where: { deletedAt: null, ...客户where }, select: 客户列 }))));
    项目们.push(...(await 看全部(() => db.project.findMany({ where: { deletedAt: null, customer: { deletedAt: null, ...客户where } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: 项目列 }))));
  };
  if (ids === null) await 取({ pool: { isNot: null } });
  else for (const 批 of 分批(ids)) await 取({ id: { in: 批 }, ...(含非公海 ? {} : { pool: { isNot: null } }) });
  const 电话of = await 客户电话们(db, 客户们, ids === null ? null : 客户们.map((c) => c.id));
  const 项目地址of = new Map<string, 项目料>();
  for (const p of 项目们) if (!项目地址of.has(p.customerId) && 区域定线(区域of(p))) 项目地址of.set(p.customerId, p);
  const 出 = new Map<string, 公海线>();
  for (const c of 客户们) {
    const 人 = 首次.get(c.id);
    出.set(c.id, 公海线of({ 地址们: [项目地址of.get(c.id), c], 电话们: 电话of.get(c.id), 首次负责人线: 人 ? 线表.get(人) : null, 现负责人线: 线表.get(c.salesOwnerId), 管理设线: c.poolLine }));
  }
  return 出;
}

let 缓存: { 于: number; 值: Promise<Map<string, 公海线>> } | null = null;
/** 整个客户公海的线，进程内缓存 20 秒（公海页每次翻页、每个分组数都要，不能每次现算 6 万行） */
export function 整个公海客户线们(): Promise<Map<string, 公海线>> {
  const 现 = Date.now();
  if (!缓存 || process.env.NODE_ENV === "test" || 现 - 缓存.于 > 20_000) {
    const 值 = 看全部(() => 公海客户线们(prisma, null));
    值.catch(() => { if (缓存?.值 === 值) 缓存 = null; });
    缓存 = { 于: 现, 值 };
  }
  return 缓存.值;
}
export const 忘掉公海线缓存 = (): void => { 缓存 = null; 项目缓存 = null; };

/**
 * 项目各算哪条线（项目行：项目自己的管理设线 → 项目地址 → 客户地址 → …）。客户上的管理设线（改线）只管项目自己没有地址判出线的项目：项目地址是链第一格，客户层改线不盖它（E-494 r3 审查）
 */
export async function 公海项目线们(db: 库, ids: readonly string[], 选项: { 不认客户负责人?: boolean } = {}): Promise<Map<string, 公海线>> {
  const 出 = new Map<string, 公海线>();
  if (!ids.length) return 出;
  const 占位 = new Set(await 占位Id们(db));
  const 线表 = await 成员线们(db);
  const 项首次 = await 项目首次负责人们(db, ids, 占位, 线表);
  const 项目们: (项目料 & { customer: 客户料 })[] = [];
  for (const 批 of 分批(ids)) {
    项目们.push(...(await 看全部(() => db.project.findMany({ where: { id: { in: 批 }, deletedAt: null }, select: { ...项目列, customer: { select: 客户列 } } }))));
  }
  const 客户ids = [...new Set(项目们.map((p) => p.customerId))];
  const 客户首次 = await 客户首次负责人们(db, 客户ids, 占位, 线表);
  const 电话of = await 客户电话们(db, 项目们.map((p) => p.customer), 客户ids);
  for (const p of 项目们) {
    const 人 = 项首次.get(p.id) ?? 客户首次.get(p.customerId);
    出.set(p.id, 公海线of({ 地址们: [p, p.customer], 电话们: 电话of.get(p.customerId), 首次负责人线: 人 ? 线表.get(人) : null, 现负责人线: 线表.get(p.ownerId) ?? (选项.不认客户负责人 ? null : 线表.get(p.customer.salesOwnerId)), 管理设线: p.poolLine ?? (区域定线(区域of(p)) ? null : p.customer.poolLine) }));
  }
  return 出;
}

/** 「只带判得出线的」：领取人不限线又没有接手线可按（没设线的系统管理员、勾了两线都看的人）时的 只带线 值，判不出的公海项目不带（E-503 / E-505，E-494 r3 审查可改 4） */
export const 只带判得出线 = "*";
/**
 * 领客户随客户带走公海项目时按哪条线带（E-494 S8，E-503）：领取人本线的才带，别线的、判不出的留在公海。
 * 领取人的线 = 操作人的范围限（销售、销管、条线总管理 = 自己成员线）；系统管理员不限线，按接手人自己的成员线；
 * 不限线又没有可按的线（没设线的系统管理员、勾了两线都看的人领给自己）= 只带判得出线的（判不出的谁都不能领，留在公海），不再「全带」；
 * 没有公海权限 / 不是企业版 / 测试没开按线 = null（不筛，照旧全带）。
 */
export function 领取带线(操作人: 谁, org: 组织 | null, 接手人: string): string | null {
  const 范 = 公海看领范围(操作人, org);
  if (范.放行 || !org) return null;
  if (范.限) return 范.限;
  if (范.无权) return null;
  const l = org.成员.get(接手人)?.line;
  return 是业务线(l) ? l : 只带判得出线;
}

/**
 * 号码查重领取（P-公海-12，E-515）、客户不在客户公海时的转负责人 / 市场转客户：操作人是市场 / 管理，带线按接手人算（不按操作人的范围）：接手人有业务线 = 那条线，没有 = 只带判得出线的；不拦的（不是企业版 / 测试没开）= null
 */
export function 按接手人带线(操作人: 谁, org: 组织 | null, 接手人: string): string | null {
  if (公海看领范围(操作人, org).放行 || !org) return null;
  const l = org.成员.get(接手人)?.line;
  return 是业务线(l) ? l : 只带判得出线;
}

/** 「一个都不带」：接手人的线和操作人的范围对不上时的 只带线 值（不会等于任何线，也不是 只带判得出线），公海项目全留在公海（E-494 r6） */
export const 一个都不带 = "-";
/**
 * 公海分配 / 分配线索 / 领取 共用的带线（E-494 r6）：领给自己 = 领取带线（操作人本线）；分给别人一律按接手人的线带，不按操作人的范围：
 * 接手人有业务线 = 那条线；没设线 = 只带判得出线的；接手人的线和操作人的范围限对不上（内贸销管分给外贸销售）= 一个都不带（客户照给，项目留公海，不整笔拦）；
 * 不拦的（不是企业版 / 测试没开）= null
 */
export function 分配带线(操作人: 谁, org: 组织 | null, 接手人: string): string | null {
  if (操作人.id === 接手人) return 领取带线(操作人, org, 接手人);
  const 接 = 按接手人带线(操作人, org, 接手人);
  if (接 === null) return null;
  const 限 = 公海看领范围(操作人, org).限;
  return 限 && 接 !== 只带判得出线 && 接 !== 限 ? 一个都不带 : 接;
}

/**
 * 这几个公海项目里算 线 的（带走公海项目 筛本线用）。判线按「领之前」的样子：客户这时已改成领取人，不能再拿客户现负责人兜底，不然别线项目全成了领取人的线；
 * 查不到的（已删）不在表里，原样放行（不改它们原来的带法）。判不出的不带（E-500：判不出的谁都领不了）
 */
export async function 本线公海项目(db: 库, ids: readonly string[], 线: string): Promise<Set<string>> {
  const 表 = await 公海项目线们(db, ids, { 不认客户负责人: true });
  if (线 === 只带判得出线) return new Set(ids.filter((id) => !表.has(id) || 表.get(id) !== 未定线));
  return new Set(ids.filter((id) => !表.has(id) || 表.get(id) === 线));
}

/** 公海页：这个人看不到的别线公海客户 id（不受限 = 空） */
export async function 别线公海客户ids(me: 谁, org: 组织 | null): Promise<string[]> {
  const 范 = 公海看领范围(me, org);
  if (不看线(范)) return [];
  const 表 = await 整个公海客户线们();
  const 出: string[] = [];
  for (const [id, l] of 表) if (!行可见(范, l)) 出.push(id);
  return 出;
}

let 项目缓存: { 于: number; 值: Promise<Map<string, 公海线>> } | null = null;
/** 整个项目公海的线，进程内缓存 20 秒（概览公海数、渠道名单要整批数；公海项目 6 万多条，不能每次现算） */
export function 整个公海项目线们(): Promise<Map<string, 公海线>> {
  const 现 = Date.now();
  if (!项目缓存 || process.env.NODE_ENV === "test" || 现 - 项目缓存.于 > 20_000) {
    const 值 = 看全部(async () => { const rs = await prisma.project.findMany({ where: { pooledAt: { not: null }, deletedAt: null }, select: { id: true } }); return 公海项目线们(prisma, rs.map((r) => r.id)); });
    值.catch(() => { if (项目缓存?.值 === 值) 项目缓存 = null; });
    项目缓存 = { 于: 现, 值 };
  }
  return 项目缓存.值;
}

/** 这个人看不到的别线公海项目 id（整个项目公海；不受限 = 空）。概览公海数用 */
export async function 别线公海项目全部ids(me: 谁, org: 组织 | null): Promise<string[]> {
  const 范 = 公海看领范围(me, org);
  if (不看线(范)) return [];
  const 表 = await 整个公海项目线们();
  const 出: string[] = [];
  for (const [id, l] of 表) if (!行可见(范, l)) 出.push(id);
  return 出;
}

/** 当前请求这个人是不是没设线的（公海无权）；不是企业版 / 没认出人 = false */
export async function 当前人公海无权(): Promise<boolean> {
  if (!企业版()) return false;
  const [{ 现在的人id }, { 权限组织 }] = await Promise.all([import("./visibility"), import("./org")]);
  const id = await 现在的人id();
  return id ? 公海无权({ id }, await 权限组织()) : false;
}

/** 当前请求这个人看不到的别线公海项目 id（计数入口用：概览公海数）；不受限 / 没认出人 = 空 */
export async function 当前人别线公海项目ids(): Promise<string[]> {
  if (!企业版()) return [];
  const [{ 现在的人id }, { 权限组织 }] = await Promise.all([import("./visibility"), import("./org")]);
  const id = await 现在的人id();
  return id ? 别线公海项目全部ids({ id }, await 权限组织()) : [];
}

/** 公海页：项目行里别线的项目 id */
export async function 别线公海项目ids(me: 谁, org: 组织 | null, 项目ids: readonly string[]): Promise<Set<string>> {
  const 范 = 公海看领范围(me, org);
  if (不看线(范) || !项目ids.length) return new Set();
  const 表 = await 公海项目线们(prisma, 项目ids);
  return new Set(项目ids.filter((id) => 表.has(id) && !行可见(范, 表.get(id)!)));
}

/**
 * 一批公海项目里滤掉这个人看不到的别线项目（内存里滤，不拼 NOT IN 名单：渠道名单 / 渠道页「另 M 条在公海」用）。
 * 线来自整个公海的 20 秒缓存；不看线的（放行、系统管理员）原样返回，不触发整公海重算；没设线的什么都看不到，直接空。
 * 选项 判不出也滤（首页 AI 用：判不出的和别线一样只给名字，E-494 r2）：默认判不出的留着（设了线的人看得到）
 */
export async function 滤掉别线公海项目<T extends { id: string }>(me: 谁, org: 组织 | null, 行: readonly T[], 选项: { 判不出也滤?: boolean } = {}): Promise<T[]> {
  const 范 = 公海看领范围(me, org);
  if (不看线(范)) return [...行];
  if (范.无权 || !行.length) return [];
  const 表 = await 整个公海项目线们();
  // S3：缓存里缺的（20 秒内新进公海的）当场算线再补，别线新入公海的不多露那 20 秒；量通常很小
  const 缺 = 行.filter((r) => !表.has(r.id)).map((r) => r.id);
  const 补 = 缺.length ? await 公海项目线们(prisma, 缺) : new Map<string, 公海线>();
  return 行.filter((r) => { const l = 表.get(r.id) ?? 补.get(r.id); return !l || (选项.判不出也滤 ? 行可领(范, l) : 行可见(范, l)); });
}

/** 这批公海项目里判不出内贸 / 外贸的 id（首页 AI 列项目用：判不出的行只给名字，和公海页一个做法，E-494 r3） */
export async function 公海项目判不出(ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const 表 = await 公海项目线们(prisma, ids);
  return new Set(ids.filter((id) => 表.get(id) === 未定线));
}

/** 这个人看公海要不要按线过滤（false = 放行 / 系统管理员，什么都看得到；true 含没设线的） */
export const 公海要过滤 = (me: 谁, org: 组织 | null): boolean => !不看线(公海看领范围(me, org));

/**
 * 首页 AI、全局搜索联系人组用：这批客户里「只能给名字」的公海客户 id——别线的、判不出的、没设线的人看到的全部公海客户（E-494 r2）。
 * 不在公海的客户不算；不看线的（放行、系统管理员）回空。线来自整个公海 20 秒缓存，缓存里缺的当场补算
 */
export async function 公海只给名字的客户(me: 谁, org: 组织 | null, ids: readonly string[]): Promise<Set<string>> {
  const 范 = 公海看领范围(me, org);
  const 去重 = [...new Set(ids)];
  if (不看线(范) || !去重.length) return new Set();
  const 在公海: string[] = [];
  for (const 批 of 分批(去重)) 在公海.push(...(await 看全部(() => prisma.customerPool.findMany({ where: { customerId: { in: 批 } }, select: { customerId: true } }))).map((r) => r.customerId));
  if (!在公海.length) return new Set();
  if (范.无权) return new Set(在公海);
  const 表 = await 整个公海客户线们();
  const 缺 = 在公海.filter((id) => !表.has(id));
  const 补 = 缺.length ? await 公海客户线们(prisma, 缺) : new Map<string, 公海线>();
  return new Set(在公海.filter((id) => { const l = 表.get(id) ?? 补.get(id); return !l || !行可领(范, l); }));
}

/**
 * 首页 AI 带条件 / 分组 / 只计数的查询用（E-494 r5）：这个人能领的（本线、判得出线的）公海客户、项目 id，查询里公海行只留这些，别线 / 判不出 / 没设线者的公海行不进计数、分组、条件命中。
 * 回 null = 不用过滤（放行、系统管理员）；没设线的人回两个空集。不封顶：调用方拿 Set 在内存里筛候选行（不拼几万条的 IN）；线来自整个公海的 20 秒缓存
 */
export async function 公海可领ids(me: 谁, org: 组织 | null): Promise<{ 客户: Set<string>; 项目: Set<string> } | null> {
  const 范 = 公海看领范围(me, org);
  if (不看线(范)) return null;
  if (范.无权) return { 客户: new Set(), 项目: new Set() };
  const [客户表, 项目表] = await Promise.all([整个公海客户线们(), 整个公海项目线们()]);
  const 客户 = new Set<string>(), 项目 = new Set<string>();
  for (const [id, l] of 客户表) if (行可领(范, l)) 客户.add(id);
  for (const [id, l] of 项目表) if (行可领(范, l)) 项目.add(id);
  return { 客户, 项目 };
}

/** 这批里判不出内贸 / 外贸的客户、项目 id（系统管理员设线的入口：没人领得了、要醒目提示） */
export async function 公海判不出的(db: 库, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<{ 客户: Set<string>; 项目: Set<string> }> {
  const 客户ids = [...new Set(ids.客户 ?? [])];
  const 项目ids = [...new Set(ids.项目 ?? [])];
  const [客户表, 项目表] = await Promise.all([客户ids.length ? 公海客户线们(db, 客户ids, true) : new Map<string, 公海线>(), 项目ids.length ? 公海项目线们(db, 项目ids) : new Map<string, 公海线>()]);
  return { 客户: new Set(客户ids.filter((id) => 客户表.get(id) === 未定线)), 项目: new Set(项目ids.filter((id) => 项目表.get(id) === 未定线)) };
}

/** 领取在服务端挡：这批里有别线的回一句话（整批不领，同公海操作），全是本线（或不限线）回 null */
export async function 领取按线拦(db: 库, me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<string | null> {
  const 范 = 公海看领范围(me, org);
  if (不受限(范)) return null;
  if (范.无权) return "你还没有设业务线，先请系统管理员给你设上业务线，才能领公海";
  const 客户ids = [...new Set(ids.客户 ?? [])];
  const 项目ids = [...new Set(ids.项目 ?? [])];
  const [客户表, 项目表] = await Promise.all([客户ids.length ? 公海客户线们(db, 客户ids) : new Map<string, 公海线>(), 公海项目线们(db, 项目ids)]);
  const 全 = [...客户表.values(), ...项目表.values()];
  const 未 = 全.filter((l) => l === 未定线).length;
  const 别 = 全.filter((l) => l !== 未定线 && !行可领(范, l)).length;
  if (未) return `有 ${未} 个客户 / 项目还没判出内贸 / 外贸（地址和负责人都查不到），先请系统管理员设线，整批没有领取`;
  return 别 ? `有 ${别} 个客户 / 项目不是${范.限}线的，只能领取本业务线（${范.限}）的公海客户和项目，整批没有领取` : null;
}

/**
 * 系统管理员给判不出的行设线（E-500：判不出的谁都领不了，设线后才进对应线）。写在专用列 poolLine（客户 + 名下项目，不碰线索流转用的 flowLine），判线链条最后一格认它。
 * 只给系统管理员；只认内贸 / 外贸。默认只给判不出的行设（整批里有判得出的就整批拒并点名）；选项.改线 = true 是「改线」（E-494 r3）：判得出的行也能改，
 * poolLine 在判线链条最前面认，改完两线的公海列表、计数、领取权限随缓存一起换（忘掉公海线缓存）；整批里有已经是这条线的行也整批拒。
 * 写操作日志（AuditLog，action = pool-line）：谁、何时、哪几行、原线 → 新线、依据哪条报错（公海线判错报错，没人报就不写），每行一条。
 */
export async function 设公海线(me: 谁, org: 组织 | null, ids: { 客户?: readonly string[]; 项目?: readonly string[] }, 线值: unknown, 选项: { 改线?: boolean } = {}): Promise<{ ok: true; 客户: number; 项目: number } | { ok: false; error: string }> {
  if (!org || !是系统管理员(me, org)) return { ok: false, error: "只有系统管理员能给公海客户 / 项目设业务线" };
  if (!是业务线(线值)) return { ok: false, error: "业务线只能选内贸或外贸" };
  const 客户ids = [...new Set(ids.客户 ?? [])];
  const 项目ids = [...new Set(ids.项目 ?? [])];
  const 操作人 = await prisma.user.findUnique({ where: { id: me.id }, select: { name: true } });
  let 客户数 = 0, 项目数 = 0;
  const 拒: { 话: string } = { 话: "" };
  await prisma.$transaction(async (tx) => {
    // 先整批核：谁在公海、谁已判出线（判得出的不能设，整批不做）
    const 客户在: string[] = [];
    for (const 批 of 分批(客户ids)) 客户在.push(...(await tx.customer.findMany({ where: { id: { in: 批 }, deletedAt: null, pool: { isNot: null } }, select: { id: true } })).map((c) => c.id));
    const 项目在: string[] = [];
    for (const 批 of 分批(项目ids)) 项目在.push(...(await tx.project.findMany({ where: { id: { in: 批 }, deletedAt: null, pooledAt: { not: null } }, select: { id: true } })).map((p) => p.id));
    const [客户表, 项目表] = await Promise.all([客户在.length ? 公海客户线们(tx, 客户在) : new Map<string, 公海线>(), 项目在.length ? 公海项目线们(tx, 项目在) : new Map<string, 公海线>()]);
    const 判得出客户 = 客户在.filter((id) => 客户表.get(id) !== undefined && 客户表.get(id) !== 未定线);
    const 判得出项目 = 项目在.filter((id) => 项目表.get(id) !== undefined && 项目表.get(id) !== 未定线);
    if (选项.改线) {
      const 已 = [...客户在.filter((id) => 客户表.get(id) === 线值), ...项目在.filter((id) => 项目表.get(id) === 线值)];
      if (已.length) { 拒.话 = `有 ${已.length} 个客户 / 项目已经是${线值}线，没有改；先刷新看看`; return; }
    } else if (判得出客户.length + 判得出项目.length) {
      const 名 = [
        ...(await tx.customer.findMany({ where: { id: { in: 判得出客户.slice(0, 5) } }, select: { ...显名列 } })).map((c) => `「${客户显名(c)}」`),
        ...(await tx.project.findMany({ where: { id: { in: 判得出项目.slice(0, 5) } }, select: { name: true } })).map((p) => `项目「${p.name}」`),
      ];
      const 共 = 判得出客户.length + 判得出项目.length;
      拒.话 = `${名.join("、")}${共 > 名.length ? ` 等 ${共} 个` : ""}已经按地址或负责人判出内贸 / 外贸，设线对它不生效；只能给判不出的行设线，整批没有设`;
      return;
    }
    const 现在 = new Date();
    const 日志: Prisma.AuditLogCreateManyInput[] = [];
    const 报错们 = await 公海线待处理报错(tx, { 客户: 客户在, 项目: 项目在 });
    const 记 = (entity: string, entityId: string, 名: string) => {
      const 原 = (entity === "Customer" ? 客户表.get(entityId) : 项目表.get(entityId)) ?? 未定线;
      const 报 = 报错们.get(entityId);
      日志.push({ at: 现在, userId: me.id, userName: 操作人?.name ?? "", action: "pool-line", entity, entityId, summary: `${选项.改线 ? "改" : "设"}公海业务线：${entity === "Customer" ? "" : "项目"}「${名}」${原} → ${线值}${报 ? `（依据 ${报.by} 的报错：${报.reason}）` : ""}`, detail: JSON.stringify({ from: 原, to: 线值, report: 报 ?? null }) });
    };
    for (const 批 of 分批(客户在)) {
      客户数 += (await tx.customer.updateMany({ where: { id: { in: 批 } }, data: { poolLine: 线值 } })).count;
      // 名下项目只改项目本身没有项目地址判出线的；项目地址已判出线的保持自己的线（项目地址是判线链第一格，客户层的设线 / 改线不盖它）
      const 名下 = await tx.project.findMany({ where: { customerId: { in: 批 }, deletedAt: null }, select: { id: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true } });
      const 跟客户 = 名下.filter((p) => !区域定线(区域of(p))).map((p) => p.id);
      if (跟客户.length) 项目数 += (await tx.project.updateMany({ where: { id: { in: 跟客户 } }, data: { poolLine: 线值 } })).count;
      for (const c of await tx.customer.findMany({ where: { id: { in: 批 } }, select: { ...显名列 } })) 记("Customer", c.id, 客户显名(c));
    }
    for (const 批 of 分批(项目在)) {
      项目数 += (await tx.project.updateMany({ where: { id: { in: 批 } }, data: { poolLine: 线值 } })).count;
      for (const p of await tx.project.findMany({ where: { id: { in: 批 } }, select: { id: true, name: true } })) 记("Project", p.id, p.name);
    }
    if (日志.length) await tx.auditLog.createMany({ data: 日志 });
  });
  if (拒.话) return { ok: false, error: 拒.话 };
  忘掉公海线缓存();
  return { ok: true, 客户: 客户数, 项目: 项目数 };
}

/** 一行上还没处理的「线判错了」报错（最近一条报错之后没有人改过线）：行 id → 谁、理由、报错日志 id */
export type 线报错 = { id: string; by: string; reason: string; at: Date };
export async function 公海线待处理报错(db: 库, ids: { 客户?: readonly string[]; 项目?: readonly string[] }): Promise<Map<string, 线报错>> {
  const 全 = [...new Set([...(ids.客户 ?? []), ...(ids.项目 ?? [])])];
  const 出 = new Map<string, 线报错>();
  for (const 批 of 分批(全)) {
    const 日志们 = await db.auditLog.findMany({ where: { entityId: { in: 批 }, action: { in: ["pool-line-report", "pool-line"] } }, orderBy: { at: "asc" }, select: { id: true, at: true, action: true, entityId: true, userName: true, detail: true } });
    for (const l of 日志们) {
      if (!l.entityId) continue;
      if (l.action === "pool-line") { 出.delete(l.entityId); continue; }
      let reason = "";
      try { reason = String((JSON.parse(l.detail ?? "{}") as { reason?: unknown }).reason ?? ""); } catch { /* 没写成 JSON 的当没理由 */ }
      出.set(l.entityId, { id: l.id, by: l.userName, reason, at: l.at });
    }
  }
  return 出;
}

/**
 * 公海行上的「线判错了」（E-505：销售能报错）：任何有公海权限的非系统管理员，对公海里的客户 / 项目写一句理由；
 * 记一条操作日志（action = pool-line-report，系统管理员改线时按它写「依据」），并通知所有系统管理员（站内铃铛 + 飞书，notify 一并推）。
 * 不动任何线：改线只有系统管理员（设公海线 选项.改线）。同一人、同一行、同一句理由只通知一次（通知去重键）。
 */
export async function 报公海线判错(me: 谁, org: 组织 | null, 行: { 客户?: string; 项目?: string }, 理由值: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!企业版() || !org) return { ok: false, error: "仅企业版" };
  const 范 = 公海看领范围(me, org);
  if (范.放行) return { ok: false, error: "公海没有按业务线分，没有线可报" };
  if (范.无权) return { ok: false, error: 没设线看公海话 };
  if (是系统管理员(me, org)) return { ok: false, error: "你是系统管理员，直接在这一行上改线就行" };
  const 理由 = typeof 理由值 === "string" ? 理由值.trim() : "";
  if (!理由) return { ok: false, error: "请写一句理由，系统管理员才知道哪里判错了" };
  if (理由.length > 报错理由最长) return { ok: false, error: `理由最多 ${报错理由最长} 个字` };
  const 客户id = 行.客户 && !行.项目 ? String(行.客户) : null;
  const 项目id = 行.项目 ? String(行.项目) : null;
  if (!客户id && !项目id) return { ok: false, error: "没指明是哪一行" };
  let 名 = "", 线: 公海线 = 未定线;
  if (项目id) {
    const p = await prisma.project.findFirst({ where: { id: 项目id, deletedAt: null, pooledAt: { not: null } }, select: { id: true, name: true } });
    if (!p) return { ok: false, error: "这个项目已经不在公海了，刷新看看" };
    名 = `项目「${p.name}」`;
    线 = (await 公海项目线们(prisma, [p.id])).get(p.id) ?? 未定线;
  } else if (客户id) {
    const c = await prisma.customer.findFirst({ where: { id: 客户id, deletedAt: null, pool: { isNot: null } }, select: { ...显名列 } });
    if (!c) return { ok: false, error: "这位客户已经不在公海了，刷新看看" };
    名 = `「${客户显名(c)}」`;
    线 = (await 公海客户线们(prisma, [客户id])).get(客户id) ?? 未定线;
  }
  const entity = 项目id ? "Project" : "Customer";
  const entityId = (项目id ?? 客户id)!;
  const 报人 = (await prisma.user.findUnique({ where: { id: me.id }, select: { name: true } }))?.name ?? "";
  const 现线话 = 线 === 未定线 ? "现在判不出内贸 / 外贸" : `现在判成${线}线`;
  await prisma.auditLog.create({ data: { at: new Date(), userId: me.id, userName: 报人, action: "pool-line-report", entity, entityId, summary: `公海业务线判错报错：${名}${现线话}；理由：${理由}`, detail: JSON.stringify({ line: 线, reason: 理由 }) } });
  const { notify } = await import("./notify");
  const { 系统管理员们 } = await import("./tri-state-people");
  const { createHash } = await import("node:crypto");
  await notify(系统管理员们(org), {
    kind: "公海线报错", title: `${报人} 报了一条公海业务线判错：${名}`, body: `${现线话}。理由：${理由}\n请在这一行上点「改业务线」处理。`,
    link: 项目id ? `/projects/${项目id}` : `/customers/${客户id}`,
    key: `pool-line-report:${entityId}:${me.id}:${createHash("sha1").update(理由).digest("hex").slice(0, 8)}`,
  });
  return { ok: true };
}
