/**
 * X³ 读数里几位不同的客户显示名一样（打码后撞名，或本来就同名）：名字后带「（同名第 N 位）」，模型才分得清、不并。
 * 只比本次结果里出现的行和这段对话里见过的；不撞名一个字不加。
 * 序号整段对话固定：「显示名指纹 → 客户指纹（第几个就是第几位）」记在 ctx.同名，随回答存进这段对话的 refs.同名，下一问带回来。
 * 这份东西经过浏览器：名字、库里编号都只存指纹（权限收回后重开对话也带不出客户名）；位置只追加、不重排。由 name-mask 的 读数工具套打码 调用。
 */
import { createHash } from "node:crypto";
import { 分片 } from "@/lib/sql-chunk";
import { 名字号打码 } from "@/lib/name-phone";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";

const 尾 = /（同名第\s*\d+\s*位）/g;
export type 同名表 = [string, string[]][];
/** 认不出 = 同一显示名超过上限、没存全的那几条（按显示名指纹）：旧序号一律不认 */
type 表型 = Map<string, string[]> & { 认不出?: Set<string> };
type 带表 = { 同名?: 表型 };
const 表上限 = 500;
const 列上限 = 50;
const 是指纹 = (v: unknown): v is string => typeof v === "string" && /^[a-p]{16}$/.test(v);
const 序名 = (名: string, 列: string[], 指: string) => `${名}（同名第 ${列.indexOf(指) + 1} 位）`;

/** 显示名、客户编号的指纹：16 个字母（不带数字，读对话时的号码打码碰不到它） */
function 指纹(字: string): string {
  const b = createHash("sha256").update(字).digest();
  return [...b.subarray(0, 8)].map((x) => String.fromCharCode(97 + (x >> 4), 97 + (x & 15))).join("");
}

/** 浏览器带回来的 / 库里存着的那份：形状不对的丢掉（旧样子键是名字，整条丢）。空列、超上限的列 = 认不出 */
export function 收同名表(v: unknown): 表型 {
  const 出: 表型 = new Map<string, string[]>();
  for (const x of Array.isArray(v) ? v.slice(0, 表上限) : []) {
    if (!Array.isArray(x) || !是指纹(x[0]) || !Array.isArray(x[1])) continue;
    if (!x[1].length || x[1].length > 列上限) { (出.认不出 ??= new Set()).add(x[0]); continue; }
    const 列 = x[1].filter(是指纹);
    if (列.length) 出.set(x[0], 列);
  }
  return 出;
}

/** 回答带出去存的那份；超过上限时撞名的优先留。一个名字超过列上限的整条记成认不出（空列），不截一半 */
export function 出同名(ctx: 带表): { 同名?: 同名表 } {
  const 全 = new Map(ctx.同名);
  for (const k of ctx.同名?.认不出 ?? []) 全.set(k, []);
  for (const [k, 列] of 全) if (列.length > 列上限) 全.set(k, []);
  const 重 = (列: string[]) => Number(列.length !== 1);
  return 全.size ? { 同名: [...全].sort((a, b) => 重(b[1]) - 重(a[1])).slice(0, 表上限) } : {};
}

/** 回答收尾：提到的人里撞名的补上序号（先单独读到、后面才撞名的那位也补），没带序号的撞名名字就不会被链到某一位 */
export async function 补序号(名单: { id: string; name: string }[], ctx: 带表): Promise<void> {
  for (const r of 名单) {
    const 名 = r.name.replace(尾, "");
    const 列 = ctx.同名?.get(指纹(名));
    if (!列 || 列.length < 2) continue;
    const 指 = 指纹(r.id);
    if (!列.includes(指)) 列.push(指);
    r.name = 序名(名, 列, 指);
  }
}

const 认不回 = { summary: "这个序号认不回来", data: { error: "这段对话里认不出这个序号是哪一位。用不带序号的名字 search_customers 查，按负责人 / 学校重新挑；回答里说明序号重新分过，前面的序号不能照用" } };

/** 指纹 → 客户编号：一问（一个 ctx）只扫一遍客户表 */
const 扫过 = new WeakMap<object, Map<string, string>>();
async function 认客户(指: string, ctx: object): Promise<string | undefined> {
  let 全 = 扫过.get(ctx);
  if (!全) {
    const { defaultClient } = await import("@/lib/prisma");
    全 = new Map((await defaultClient.customer.findMany({ select: { id: true } })).map((c) => [指纹(c.id), c.id]));
    扫过.set(ctx, 全);
  }
  return 全.get(指);
}

/**
 * 模型把带序号的名字当参数传回来：去掉序号再查、再落库；get_customer 只给名字时按序号认回那一位。
 * 认不回来的返回 拒（直接当工具结果），不去列候选另编序号
 */
export async function 去序号(工具: string, args: Record<string, unknown>, ctx: 带表): Promise<{ args: Record<string, unknown>; 拒?: typeof 认不回 }> {
  const 走 = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(尾, "");
    if (Array.isArray(v)) return v.map(走);
    if (v && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, 走(x)]));
    return v;
  };
  const 出 = 走(args) as Record<string, unknown>;
  const 原名 = args.name;
  const n = 工具 === "get_customer" && !args.id && typeof 原名 === "string" ? /（同名第\s*(\d+)\s*位）\s*$/.exec(原名) : null;
  if (!n) return { args: 出 };
  const 键 = 指纹((原名 as string).replace(尾, "").trim());
  const 指 = ctx.同名?.认不出?.has(键) ? undefined : ctx.同名?.get(键)?.[Number(n[1]) - 1];
  const id = 指 ? await 认客户(指, ctx) : undefined;
  return id ? { args: { ...出, id } } : { args: 出, 拒: 认不回 };
}

/** groupBy 的结果里这一列是空（null / 空串）的行并成一行 */
export function 空值归一组<T extends Record<string, unknown> & { _count?: unknown }>(g: T[], 列: string): T[] {
  const 是空 = (r: T) => r[列] === null || r[列] === "";
  const 空 = g.filter(是空);
  if (空.length < 2) return g;
  const 合 = { ...空[0], [列]: null, _count: { _all: 空.reduce((a, r) => a + (r._count as { _all: number })._all, 0) } } as T;
  return [...g.filter((r) => !是空(r)), 合];
}

const 行客户 = (o: Record<string, unknown>) =>
  [o.customerId, o.客户Id, o.客户id, (o.customer as { id?: unknown } | null | undefined)?.id, o.id].find((x): x is string => typeof x === "string" && x.length > 0);

/** 原 = 打码前的结果（行上认得出客户编号），出 = 打码后的（同一形状）；就地改 出 */
export async function 同名编号(原: unknown, 出: unknown, ctx: 带表): Promise<void> {
  const 处: { 容: Record<string, unknown>; 键: string; 原字: string; cid: string }[] = [];
  const 走 = (a: unknown, b: unknown) => {
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return;
    const A = a as Record<string, unknown>, B = b as Record<string, unknown>;
    const cid = Array.isArray(a) ? undefined : 行客户(A);
    for (const k of Object.keys(A)) {
      if (typeof A[k] === "string") { if (cid && typeof B[k] === "string") 处.push({ 容: B, 键: k, 原字: A[k] as string, cid }); }
      else 走(A[k], B[k]);
    }
  };
  走(原, 出);
  if (!处.length) return;
  const { defaultClient } = await import("@/lib/prisma");
  const 客们 = new Map<string, { 形: Set<string>; 建: number }>();
  for (const 段 of 分片([...new Set(处.map((x) => x.cid))])) {
    for (const c of await defaultClient.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, id: true, createdAt: true, pool: { select: { customerId: true } } } })) {
      const 名 = [客户显名(c), c.name, c.shortName].filter((x): x is string => !!x);
      客们.set(c.id, { 建: c.createdAt.getTime(), 形: new Set(名.flatMap((x) => [x, 公海名打码(x, !!c.pool)]).flatMap((x) => [x, 名字号打码(x)])) });
    }
  }
  const 中 = 处.filter((x) => 客们.get(x.cid)?.形.has(x.原字));
  if (!中.length) return;
  const 表 = (ctx.同名 ??= new Map<string, string[]>());
  const 指们 = new Map<string, string>(中.map((x) => [x.cid, 指纹(x.cid)]));
  // 同一批里新见的按建档先后排
  for (const x of [...中].sort((p, q) => 客们.get(p.cid)!.建 - 客们.get(q.cid)!.建 || p.cid.localeCompare(q.cid))) {
    const 键 = 指纹(x.容[x.键] as string);
    const 列 = 表.get(键) ?? [];
    const 指 = 指们.get(x.cid)!;
    if (!列.includes(指)) 表.set(键, [...列, 指]);
  }
  let 加了 = false;
  for (const x of 中) {
    const 显 = x.容[x.键] as string;
    const 列 = 表.get(指纹(显))!;
    if (列.length < 2) continue;
    x.容[x.键] = 序名(显, 列, 指们.get(x.cid)!);
    加了 = true;
  }
  const o = 出 as { data?: unknown } | null;
  // 放在最前：结果太长时从后面切
  if (加了 && o?.data && typeof o.data === "object" && !Array.isArray(o.data))
    o.data = { 同名说明: "名字后带「（同名第 N 位）」的是几位不同的客户：回答里带着序号分开写，不要合并成一位，也不要把一位的项目记到另一位名下；前面没带序号写过的同一个名字就是第 1 位", ...o.data };
}
