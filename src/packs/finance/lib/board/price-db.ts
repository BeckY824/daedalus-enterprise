/**
 * 参考底价（原名建议成交价，T-1056）：存价、比价、低价附同意。现值在 EntProjectFinance，每次改价 / 低价在 EntPriceLog 留一行。
 * 价只从这里出：别的列表、导出、搜索、首页 AI 都不读这两张表；操作日志里不写数。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读项目 } from "@/lib/pack-read";
import type { Prisma } from "@/generated/prisma";
import { 包库带原始, 包库, type 包库型 } from "@/lib/pack-db";
import { 读低价办法 } from "@/packs/finance/lib/board/settings";
import { 看全部, 凭证写 } from "@/lib/team-scope";
import { 是币种, 默认币种, 金额 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能办 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 存附件, 附件文件 } from "@/lib/attachments";
import { 是图片, 规整文件名, 超限说明, 每条最多 } from "@/lib/attachment-rules";
import fs from "node:fs";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 按身份写 } from "@/packs/finance/lib/board/write";
import { 底价填好通知, 汇率改好通知 } from "@/packs/finance/lib/board/price-ask";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 缺汇率话, 读比价汇率 } from "@/lib/project/finance-board/price-words";
import { 打得开项目, 打得开的 } from "@/lib/project/finance-board/visible";
import { 方案敲定老单 } from "@/packs/finance/lib/board/order-age-db";
import { 底价情况 } from "@/packs/finance/lib/board/price-relief";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 改价记录们 } from "@/packs/finance/lib/board/price-read";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 合同格字段, 合同格币种, type 项目合同格 } from "@/lib/project/order-amount";
import { 订单金额列 } from "@/lib/project-core/order-amount";
import { 能看建议价, 能填参考底价, 没设财务, 没设财务话, 比价, 币种不同话, 不能低于话, type 低价办法, type 比价步 } from "@/packs/finance/lib/board/price-rules";

const prisma = 包库带原始("财务");

export const 不能看建议价话 = "只有项目负责人、财务和系统管理员能看参考底价";

type 比价库 = Pick<包库型<"财务">, "entProjectFinance" | "entPriceLog" | "setting" | "entProjectFx">;

/** 一笔成交合计：按币种分开的数（合同金额.分币种 直接能传） */
export type 钱们 = readonly { 币种: string; 数: number }[];
export const 单笔 = (数: number | null | undefined, 币种: string): 钱们 => (数 == null ? [] : [{ 币种, 数 }]);

/** 赢单登记过的汇率（没填数的不算） */
async function 赢单汇率们(db: Pick<比价库, "entProjectFx">, projectId: string): Promise<Record<string, number>> {
  const 行 = await 看全部(() => db.entProjectFx.findMany({ where: { projectId }, select: { currency: true, rate: true } }));
  return Object.fromEntries(行.flatMap((r) => (r.rate ? [[r.currency, r.rate]] : [])));
}

/** 这单能用的汇率（1 外币 = 几人民币）：赢单汇率优先，没有才用财务填的比价用汇率 */
export async function 汇率表(db: 比价库, projectId: string): Promise<Map<string, number>> {
  const f = await db.entProjectFinance.findUnique({ where: { projectId }, select: { compareRates: true } });
  const 率 = new Map(Object.entries(读比价汇率(f?.compareRates)));
  for (const [币, r] of Object.entries(await 赢单汇率们(db, projectId))) 率.set(币, r);
  率.set(默认币种, 1);
  return 率;
}

/** 这笔钱折到 到 还缺哪些外币的汇率；空 = 折得了 */
function 缺哪些(钱: 钱们, 到: string, 率: Map<string, number>): string[] {
  const 别 = 钱.filter((x) => x.币种 !== 到).map((x) => x.币种);
  return 别.length ? [...new Set([...别, 到])].filter((c) => !率.get(c)) : [];
}

/** 折到参考底价的币种；缺一个汇率就折不了 = null */
export function 折算(钱: 钱们, 到: string, 率: Map<string, number>): number | null {
  if (缺哪些(钱, 到, 率).length) return null;
  if (钱.every((x) => x.币种 === 到)) return 钱.reduce((n, x) => n + x.数, 0);
  return Math.round(钱.reduce((n, x) => n + (x.币种 === 到 ? x.数 : (x.数 * 率.get(x.币种)!) / 率.get(到)!), 0) * 100) / 100;
}

const 一样钱 = (a: 钱们, b: 钱们) => a.length === b.length && a.every((x) => b.some((y) => y.币种 === x.币种 && y.数 === x.数));

/** 前 = 这次写之前的合计（null / 空 = 原来没有，直接比）；写完没变低的放行，好让人往回改 */
async function 比一下(db: 比价库, projectId: string, 后: 钱们, 前?: 钱们 | null) {
  if (!后.length || (前?.length && 一样钱(前, 后))) return { 结果: "不用比" as const };
  const f = await db.entProjectFinance.findUnique({ where: { projectId }, select: { suggestedPrice: true, suggestedCurrency: true, priceAt: true } });
  if (f?.suggestedPrice == null || !f.suggestedCurrency) return { 结果: "不用比" as const };
  const 率 = await 汇率表(db, projectId);
  const 数 = 折算(后, f.suggestedCurrency, 率);
  if (数 == null) return { 结果: "币种不同" as const, 话: 缺汇率话([...new Set(后.map((x) => x.币种))], 缺哪些(后, f.suggestedCurrency, 率)) };
  const 原 = 前?.length ? 折算(前, f.suggestedCurrency, 率) : null;
  if (原 != null && 数 >= 原) return { 结果: "不用比" as const };
  const 同意们 = await db.entPriceLog.findMany({ where: { projectId, kind: "低价" }, select: { price: true, currency: true, dealAmount: true, createdAt: true } });
  const 果 = 比价({ price: f.suggestedPrice, currency: f.suggestedCurrency, priceAt: f.priceAt }, { amount: 数, currency: f.suggestedCurrency }, 同意们, await 读低价办法(db));
  return 果.结果 === "币种不同" ? { 结果: 果.结果, 话: 币种不同话 } : 果;
}

/**
 * 成交金额和参考底价比，全仓只这一句（建 / 改 / 作废合同、合同变更、改项目、对账导入、确认订单、推进节点都调它）：回拦截话 = 别写，null = 放行。
 * 后 = 这次写完以后的合同合计（没有合同就用订单确认金额）。话里不带价。调用方要先判过这个人能写这张单，不然能拿它探价
 */
export async function 查低价(db: 比价库, projectId: string, 后: 钱们, 前?: 钱们 | null): Promise<string | null> {
  if (!财务板块开着()) return null;
  const r = await 比一下(db, projectId, 后, 前);
  return r.结果 === "低" ? r.拦 : r.结果 === "币种不同" ? r.话 : null;
}

type 项目钱 = { amount: number; currency: string } & 项目合同格;
/** 改项目那一路：这次动了预计成交金额或项目上那格合同金额才比；清成空 / 0 = 没填，不比 */
export async function 改项目低价话(db: 比价库, projectId: string, 变了: readonly string[], 新: 项目钱, 原: 项目钱): Promise<string | null> {
  if (!财务板块开着()) return null;
  const 格 = 取项目合同金额(新).数, 原格 = 取项目合同金额(原).数;
  if ((变了.includes("amount") || 变了.includes("currency")) && 新.amount > 0) {
    const 话 = await 查低价(db, projectId, 单笔(新.amount, 新.currency), 原.amount > 0 ? 单笔(原.amount, 原.currency) : null);
    if (话) return 话;
  }
  if (变了.some((k) => 合同格字段.includes(k)) && 格 != null && 格 > 0) {
    return 查低价(db, projectId, 单笔(格, 合同格币种(新)), 原格 != null && 原格 > 0 ? 单笔(原格, 合同格币种(原)) : null);
  }
  return null;
}

export type 建议价页 =
  | { 能看: false; 已附同意: boolean; /** 没填价时为什么不用现在填（T-1683） */ 话?: string }
  | {
      能看: true; 话?: string; 能填: boolean; 缺财务: boolean; 价: { price: number; currency: string; quotedBy: string } | null; 成交: { amount: number; currency: string };
      汇率: Record<string, number>; /** 赢单登记的汇率：同一币种比价时用它，不用上面那份 */ 赢单汇率: Record<string, number>; 提示: string | null; 办法: 低价办法;
      记录: { id: string; kind: string; moment: string | null; price: number | null; currency: string | null; quotedBy: string | null; dealAmount: number | null; reason: string | null; createdAt: string; 图: string[] }[];
    };

/** 看得到价 = 给负责人和财务看的，多说一句先选需求类型；看不到价的人不因为这句多出一张卡 */
export async function 没价话(projectId: string, result: string | null, 看得到价: boolean): Promise<{ 话?: string }> {
  const 情 = await 底价情况(projectId, 包库("财务"));
  if (情?.类 === "标品") return { 话: "标品不用填参考底价" };
  if (情?.历史) return result ? {} : { 话: "老项目，交付结清前由财务补上" };
  // 财务开通前就停在方案敲定的老单不填也能走，另有一句提醒（load.ts 催价），这里不说
  return 看得到价 && 情?.类 === "没选" && !result && !(await 方案敲定老单(projectId, 包库("财务"))) ? { 话: "等负责人选好需求类型；选的是标品就不用填" } : {};
}

/** 卡片用。关着、项目看不到 = null；看不了价的人只拿到「已附同意」一个是否 */
export async function 读建议价(me: 谁, projectId: string): Promise<建议价页 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  const 看得见 = await 打得开项目(me, org, projectId);
  const p = await 看全部(() => 读项目("财务").project.findFirst({ where: { id: projectId, deletedAt: null }, select: { ownerId: true, pooledAt: true, result: true, ...订单金额列 } }));
  if (!p || (!看得见 && !能办("财务", me, org))) return null;
  const 读出 = await 改价记录们(projectId, me, org);
  if (!能看建议价(me, p, org) || !读出?.全) {
    // 只查有没有价，数不下发
    const 有价 = await 看全部(() => prisma.entProjectFinance.count({ where: { projectId, suggestedPrice: { not: null } } }));
    return { 能看: false, 已附同意: !!读出?.已附同意, ...(有价 ? {} : await 没价话(projectId, p.result, false)) };
  }
  const [f, 办法] = await Promise.all([
    看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { suggestedPrice: true, suggestedCurrency: true, quotedBy: true, compareRates: true } })),
    读低价办法(),
  ]);
  const 价 = f?.suggestedPrice != null && f.suggestedCurrency ? { price: f.suggestedPrice, currency: f.suggestedCurrency, quotedBy: f.quotedBy ?? "" } : null;
  const r = 价 && p.amount > 0 ? await 看全部(() => 比一下(prisma, projectId, 单笔(p.amount, p.currency))) : null;
  return {
    ...(价 ? {} : await 没价话(projectId, p.result, true)),
    能看: true, 汇率: 读比价汇率(f?.compareRates), 赢单汇率: await 赢单汇率们(prisma, projectId), 能填: 能填参考底价(me, org), 缺财务: 没设财务(org), 价, 成交: { amount: p.amount, currency: p.currency }, 办法,
    提示: r?.结果 === "币种不同" ? r.话 : r?.结果 === "低" ? r.拦 : null,
    记录: 读出.记录们.map(({ byUserId: _, createdAt, 截图, ...x }) => ({ ...x, createdAt: createdAt.toISOString(), 图: 截图 })).reverse(),
  };
}

type 价值 = { price: number; currency: string };
/** 刚填 = 库里现在的价（null = 被清空了）；只在带了旧值且对不上时回，能填的人才走得到 */
type 结果 = { ok: true } | { ok: false; error: string; 刚填?: (价值 & { quotedBy: string }) | null };
const 拒 = (error: string): 结果 => ({ ok: false, error });
type 操作人 = 谁 & { name: string };

/** 能看价的人才能进（附同意用；改价另在 存建议价 里只放财务）；返回项目。财务 / 系统管理员改别人的单走 按身份写 */
async function 开头(me: 操作人, projectId: unknown) {
  if (!财务板块开着()) return 拒("财务板块没打开");
  const org = await 读组织();
  const p = await 看全部(() => 读项目("财务").project.findFirst({ where: { id: String(projectId ?? ""), deletedAt: null }, select: { id: true, name: true, ownerId: true, pooledAt: true, result: true } }));
  if (!p || !能看建议价(me, p, org)) return 拒(不能看建议价话);
  const 财 = 能办("财务", me, org);
  const 写 = <T,>(fn: () => Promise<T>) => (财 ? 按身份写("财务", me, org, fn, [p.id]) : fn());
  return { p, org, 财, 写 };
}

const 记日志 = (tx: Pick<包库型<"财务">, "auditLog">, me: 操作人, p: { id: string; name: string }, action: string, 摘要: string) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, summary: `${摘要}（${p.name}）`, detail: JSON.stringify({ 金额: "已隐藏" }) });

const 正数 = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);

export async function 存建议价(me: 操作人, projectId: string, x: { price?: unknown; currency?: unknown; quotedBy?: unknown; /** 页面打开时看到的价和谁报的；不传不核对 */ 看到的?: (价值 & { quotedBy: string }) | null }, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  // 只有财务名单里的人能填能改；项目负责人、系统管理员只能看（E-1630 第 2 条）
  if (!能填参考底价(me, 头.org)) return 拒(没设财务(头.org) ? 没设财务话 : "只有财务能填参考底价");
  const price = 正数(x?.price);
  if (price == null) return 拒("参考底价要大于 0");
  if (!是币种(x.currency)) return 拒("币种不认得");
  const quotedBy = typeof x.quotedBy === "string" ? x.quotedBy.trim().slice(0, 50) : "";
  if (!quotedBy) return 拒("写一下这个价是谁报的");
  const currency = x.currency, { p } = 头;
  let 改了 = false;
  let 原价: { price: number | null; currency: string | null } | null = null; // 通知按它分「填好了 / 改了 / 不发」
  const r = await 头.写(() => prisma.$transaction(async (tx) => {
    const 旧 = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { suggestedPrice: true, suggestedCurrency: true, quotedBy: true } });
    原价 = 旧 && { price: 旧.suggestedPrice, currency: 旧.suggestedCurrency };
    if (旧 && 旧.suggestedPrice === price && 旧.suggestedCurrency === currency && 旧.quotedBy === quotedBy) return { ok: true as const };
    if (x.看到的 !== undefined) {
      const 现 = 旧?.suggestedPrice != null && 旧.suggestedCurrency ? { price: 旧.suggestedPrice, currency: 旧.suggestedCurrency, quotedBy: 旧.quotedBy ?? "" } : null;
      if ((现?.price ?? null) !== (x.看到的?.price ?? null) || (现?.currency ?? null) !== (x.看到的?.currency ?? null) || (现?.quotedBy ?? null) !== (x.看到的?.quotedBy ?? null))
        return { ok: false as const, error: 现 ? `刚有人填了 ${金额(现.price, 现.currency)}（${现.quotedBy || "没写谁"}报的），要不要换成你的` : "刚才看到的价被清空了，要不要填上你的", 刚填: 现 };
    }
    const 值 = { suggestedPrice: price, suggestedCurrency: currency, quotedBy, priceById: me.id, priceAt: 现在 };
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, ...值 }, update: 值 });
    await tx.entPriceLog.create({ data: { projectId: p.id, kind: "改价", price, currency, quotedBy, byUserId: me.id, createdAt: 现在 } });
    await 记日志(tx, me, p, "price-set", "改了参考底价");
    改了 = true;
    return { ok: true as const };
  }));
  // 事务提交后才发
  if (改了) await 标这些已读({ 键: [`price-need:${p.id}`], 前缀: [`price-ask:${p.id}:`] });
  const 前 = 原价 as { price: number | null; currency: string | null } | null;
  // 数和币种都没变（只改了谁报的）不发
  if (改了 && !(前?.price === price && 前.currency === currency)) await 底价填好通知(me, p, 现在, 前?.price != null);
  return r;
}

export type 汇率改 = { 币种: string; 率: number | null; 原: number | null };
/** 比价用汇率：只有财务能改，一次可改多行；率 null = 去掉。原 = 页面上看到的旧值，对不上说明别人改过，整笔不存 */
export async function 存比价汇率(me: 操作人, projectId: string, 改: unknown, 现在: Date = new Date()): Promise<结果> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  if (!能填参考底价(me, 头.org)) return 拒(没设财务(头.org) ? 没设财务话 : "只有财务能填比价用汇率");
  const 行 = (Array.isArray(改) ? 改 : []) as 汇率改[];
  if (!行.length || 行.length > 20 || new Set(行.map((x) => x?.币种)).size !== 行.length) return 拒("汇率填得不对，刷新再试");
  for (const x of 行) {
    if (!是币种(x?.币种) || x.币种 === 默认币种) return 拒("币种不认得");
    if (x.率 !== null && !(typeof x.率 === "number" && Number.isFinite(x.率) && x.率 >= 0.000001 && x.率 <= 1e6)) return 拒("汇率要大于 0");
  }
  const { p } = 头;
  let 改了 = false;
  const r = await 头.写(() => prisma.$transaction(async (tx): Promise<结果> => {
    const 表 = 读比价汇率((await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { compareRates: true } }))?.compareRates);
    if (行.some((x) => (表[x.币种] ?? null) !== (x.原 ?? null))) return 拒("汇率刚被别人改过，刷新看看再填");
    const 变 = 行.filter((x) => (表[x.币种] ?? null) !== x.率);
    if (!变.length) return { ok: true };
    for (const x of 变) {
      if (x.率 === null) delete 表[x.币种]; else 表[x.币种] = x.率;
      await tx.entPriceLog.create({ data: { projectId: p.id, kind: "汇率", price: x.率, currency: x.币种, byUserId: me.id, createdAt: 现在 } });
    }
    const compareRates = JSON.stringify(表);
    await tx.entProjectFinance.upsert({ where: { projectId: p.id }, create: { projectId: p.id, compareRates }, update: { compareRates } });
    await 记日志(tx, me, p, "price-rate", "改了比价用汇率");
    改了 = true;
    return { ok: true };
  }));
  if (改了) await 汇率改好通知(me, p, 现在);
  return r;
}

export type 同意图 = { name: string; mime: string; 字节: Uint8Array };
const 满了话 = `一个项目最多挂 ${每条最多} 个附件，先删掉几个不要的`;
/** 单张不超过 20 MB、只收图片：回拒绝话，null = 收 */
function 图不收(f: 同意图): string | null {
  const 名 = 规整文件名(f.name);
  if (!是图片(f.mime) || !f.字节.byteLength) return `「${名}」不是图片，这里只收图片`;
  return 超限说明(名, f.字节.byteLength);
}

const 挂图 = async (tx: 包库型<"财务">, me: 操作人, projectId: string, priceLogId: string, 图: 同意图) =>
  (await 存附件(tx, { 挂在: { projectId, priceLogId } as unknown as { projectId: string }, name: 规整文件名(图.name), mime: 图.mime, 字节: 图.字节, userId: me.id })).id;

/** 低于参考底价：写原因、附定价人同意的截图，记一行、通知财务（通知里不写价）。之后再保存金额就放行 */
export async function 附同意(
  me: 操作人, projectId: string,
  x: { moment?: unknown; amount?: unknown; currency?: unknown; reason?: unknown; 图: 同意图[] }, 现在: Date = new Date(),
): Promise<结果 & { 记录号?: string }> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  const { p, org } = 头;
  const moment: 比价步 | null = x.moment === "填预计金额" || x.moment === "签合同" ? x.moment : null;
  if (!moment) return 拒("是哪一步低于参考底价？");
  const amount = 正数(x.amount);
  if (amount == null) return 拒("成交金额要大于 0");
  if (!是币种(x.currency)) return 拒("币种不认得");
  const currency = x.currency;
  const reason = typeof x.reason === "string" ? x.reason.trim().slice(0, 500) : "";
  if (!reason) return 拒("写一下为什么低于参考底价");
  if (!x.图.length) return 拒("附上定价人同意的截图");
  const 不收 = x.图.map(图不收).find(Boolean);
  if (不收) return 拒(不收);
  const 存了: string[] = [];
  let 记录号 = "";
  try {
    const r = await 头.写(() => 凭证写(() => prisma.$transaction(async (tx) => {
      const f = await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { suggestedPrice: true, suggestedCurrency: true, quotedBy: true } });
      if (f?.suggestedPrice == null) return 拒("还没填参考底价，不用附");
      if (f.suggestedCurrency !== currency) return 拒(币种不同话);
      if (Math.round(amount * 100) >= Math.round(f.suggestedPrice * 100)) return 拒("没有低于参考底价，不用附");
      if ((await 读低价办法(tx)) === "一律不能低于") return 拒(不能低于话);
      if ((await 事务里读("财务", "附件", tx).attachment.count({ where: { projectId: p.id } })) + x.图.length > 每条最多) return 拒(满了话);
      const log = await tx.entPriceLog.create({ data: { projectId: p.id, kind: "低价", moment, price: f.suggestedPrice, currency, quotedBy: f.quotedBy, dealAmount: amount, reason, byUserId: me.id, createdAt: 现在 } });
      记录号 = log.id;
      for (const 图 of x.图) 存了.push(await 挂图(tx, me, p.id, log.id, 图));
      await 记日志(tx, me, p, "price-low", "低于参考底价，附了同意截图");
      return { ok: true as const };
    })));
    if (!r.ok) return r;
  } catch (e) {
    for (const id of 存了) fs.rmSync(附件文件(id), { force: true });
    throw e;
  }
  await 通知财务(org, p, moment, 记录号, 现在);
  return { ok: true, 记录号 };
}

/** 一次传好几张：首张走 附同意 建记录，后面的逐张补进同一条。只能补自己建的那条 */
export async function 补同意图(me: 操作人, projectId: string, 记录号: string, 图: 同意图): Promise<结果 & { 记录号?: string }> {
  const 头 = await 开头(me, projectId);
  if ("ok" in 头) return 头;
  const { p } = 头;
  const 不收 = 图不收(图);
  if (不收) return 拒(不收);
  return 头.写(() => 凭证写(() => prisma.$transaction(async (tx) => {
    const log = await tx.entPriceLog.findFirst({ where: { id: 记录号, projectId: p.id, kind: "低价", byUserId: me.id }, select: { id: true } });
    if (!log) return 拒("这条同意记录找不到了，刷新看看");
    if ((await 事务里读("财务", "附件", tx).attachment.count({ where: { projectId: p.id } })) >= 每条最多) return 拒(满了话);
    await 挂图(tx, me, p.id, log.id, 图);
    return { ok: true as const, 记录号: log.id };
  })));
}

async function 通知财务(org: 组织 | null, p: { id: string; name: string }, moment: 比价步, 记录号: string, 现在: Date) {
  try {
    await notify(await 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), p.id, 现在), {
      kind: "财务待办",
      title: `项目「${p.name}」低于参考底价继续（${moment}）`,
      body: "负责人写了原因、附了同意截图，请到项目页查看。",
      link: `/projects/${p.id}`,
      key: `price-low:${记录号}`,
    });
  } catch (e) {
    console.warn("[参考底价] 通知财务没发出：", e);
  }
}
