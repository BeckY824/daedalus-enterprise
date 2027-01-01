/**
 * 提成公式（T-0699）接到真实项目上：读公式、取各项的值、算一次、给提成卡备数。只在服务端用；算法在 commission-formula.ts，保存在 commission-formula-db.ts。
 * 固定（算固定）、提成卡预估、没固定的原因、核对表预演、保存前试算都走 按公式算，不各取一份数
 */
import { 读设置原文 } from "@/lib/settings";
import { 默认币种 } from "@/lib/currency"; import { 事务里读 } from "@/lib/pack-read";
import { 看全部 } from "@/lib/team-scope";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 提成公式键, type 提成卡, type 结算口径 } from "@/packs/finance/lib/commission";
import { 公式引用, 项的费用Id, 算公式, 规整存的公式, 规整按人公式, 读公式快照, type 公式取值, type 公式结果, type 公式费用项, type 存的公式, type 按人公式, type 钱值 } from "@/packs/finance/lib/commission-formula";
import { 公式白话 } from "@/packs/finance/lib/commission-formula-words";
import { 合计合同, 别币种们, type 合同行 } from "@/lib/project-core/contracts";
import { 合同金额们of } from "@/lib/project/contracts-db";
import { 其他费用迁出标记键, 带自定义费用, 读算法包, 读费用字段们 } from "@/packs/finance/lib/fee-algo";
import { 全部费用看得到, 我看得到的费用字段ids } from "@/packs/finance/lib/fee-values";
import { 可开票金额 } from "@/lib/project-core/invoice-amount";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 订单展示金额, 订单金额列of, 结算状态值 } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 公式没固定找谁话, 公式没算出来话, 藏底价费用没填话, 公式补上就固定话, 公式补齐还没固定话, 公式算不出找谁话, 公式补齐了话, 公式要重确认话, 没固定原因 } from "@/lib/project-core/settle-words";
import { 谁能配比例 } from "@/lib/project-core/commission-rate-words";
import type { 包库型 } from "@/lib/pack-db";

type 设置库 = Pick<包库型<"财务">, "setting">;
export type 公式库 = Pick<包库型<"财务">, "setting" | "project" | "entCustomFeeField" | "entProjectFeeValue" | "entProjectFx" | "entProjectContract">;

// ---------------------------------------------------------------- 读设置

/** 存的是一个对象才往上加；没存过 = 空对象；坏 JSON、不是对象 = null（不敢整份盖掉） */
export async function 读对象(db: 设置库, key: string): Promise<Record<string, unknown> | null> {
  const r = await 读设置原文(key, db);
  if (r === null) return {};
  try {
    const v: unknown = JSON.parse(r);
    return v == null ? {} : typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}
export const 格of = (o: Record<string, unknown> | null, uid: string): unknown => (o && Object.hasOwn(o, uid) ? o[uid] : undefined);

/** 某人存着的公式（事务里用 tx 读）：没配 = null，认不出 = 「坏」。口径是不是「公式」另看 事务里负责人的口径 */
export async function 读某人公式(db: 设置库, userId: string): Promise<存的公式 | "坏" | null> {
  const o = await 读对象(db, 提成公式键);
  return o ? 规整存的公式(格of(o, userId)) : "坏";
}
export const 读按人公式 = async (db: 设置库): Promise<按人公式> => 规整按人公式(await 读对象(db, 提成公式键));

/** 公式能挑的费用项：全部自定义费用字段（停用的也在，好说出名字）；由标准字段「其他费用」迁出来的那个标不可选（E-1146-4） */
export async function 读公式费用项们(db: Pick<包库型<"财务">, "setting" | "entCustomFeeField">): Promise<公式费用项[]> {
  const 迁 = 格of(await 读对象(db, 其他费用迁出标记键), "字段Id");
  return (await 读费用字段们(db)).map((f) => ({ id: f.id, name: f.name, enabled: f.enabled, ...(f.id === 迁 ? { 不可选: true as const } : {}) }));
}

/**
 * 底价藏不藏、谁填、要不要求填，按哪种口径办（E-1508 03、E-1540 第 3 条）：公式用到底价 = 视同按底价提成；没用到、没配、认不出 = 仍是「公式」（和结算金额口径一样不要底价）。
 * 只管底价这几件事；怎么算提成一律看真的口径
 */
export const 底价视同 = (口径: 结算口径, 公式: 存的公式 | "坏" | null | undefined): 结算口径 => (口径 === "公式" && 公式 && 公式 !== "坏" && 公式引用(公式).用底价 ? "底价" : 口径);

// ---------------------------------------------------------------- 取值、算一次

/** 核对表预演：写完之后这几格会是什么（没给 = 库里现值）；合同行 = 录了合同的单改完的那几行 */
export type 公式项目改 = { contractAmount?: number | null; contractCurrency?: string | null; brokerFee?: number | null; invoiceAmountOverride?: number | null; 合同行?: readonly 合同行[] };
export type 要算的项目 = {
  id: string; phase: string; 成交: { 数: number; 币种: string }; 底价行: { basePrice: number | null; basePriceCurrency?: string | null } | null | undefined;
  /** 预演：写入时会先自动取赢单日汇率的那个币种，缺汇率先按 1 判会不会固定 */ 会取汇率?: string | null; 改?: 公式项目改;
};
/** 公式用到、还空着的费用（0 算填了）；可开票金额没手改过时，它要减的那几项也算 */
export type 缺费项 = { /** 自定义费用项才有 */ 字段Id?: string; 名: string };
export type 按公式算结果 = (公式结果 | { ok: false; 码: "公式没配好"; 话: string }) & { 缺费?: 缺费项[] };

/** f 不给 = 所有能挑的项都取（选真实项目试算用） */
export const 取公式取值 = async (db: 公式库, f: 存的公式 | null, x: 要算的项目): Promise<公式取值> => (await 取值和缺费(db, f, x)).取值;
async function 取值和缺费(db: 公式库, f: 存的公式 | null, x: 要算的项目): Promise<{ 取值: 公式取值; 缺费: 缺费项[] }> {
  const 库里 = await 事务里读("财务", "项目", db).project.findUniqueOrThrow({ where: { id: x.id }, select: { id: true, currency: true, contractAmount: true, contractCurrency: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true } });
  const { 合同行, ...改 } = x.改 ?? {};
  const p = { ...库里, ...改 };
  const 合同 = 合同行 ? 合计合同(合同行, p) : (await 合同金额们of([p], db as never)).get(p.id)!;
  // 录过合同、现在一份生效的都没有：合计是 0，但那不是「金额 0」，按没填算
  const 合同数 = 合同.来源 === "合同表" && !合同.生效份数 ? null : 合同.数;
  // 库里没记合同币种 = 项目币种；合同里有别的币种 = 只有一部分，把币种写全，算的时候按「币种不同」拒
  const 主币 = 合同.币种 || p.contractCurrency || p.currency, 别 = 别币种们(合同).map((c) => c.币种);
  const 合同币种 = 别.length ? [主币, ...别].join("、") : 主币;
  const 包 = await 读算法包([p.id], db);
  const 开 = 可开票金额({ ...带自定义费用(p, 包), contractAmount: 合同数, contractCurrency: 主币 }, 费用口径of(), 包?.算法);
  const 引 = f && new Set(公式引用(f).费用Ids);
  const 费项 = !引 || 引.size ? (await 读公式费用项们(db)).filter((v) => (!引 || 引.has(v.id)) && v.enabled && !v.不可选) : [];
  const 费值 = new Map((费项.length ? await db.entProjectFeeValue.findMany({ where: { projectId: p.id }, select: { fieldId: true, amount: true, currency: true } }) : []).map((v) => [v.fieldId, v]));
  const 要汇率 = x.成交.币种 !== 默认币种 && (!f || f.下限 != null || f.上限 != null);
  const 率 = 要汇率 && 回款汇率开着() && x.phase === "订单" ? (await db.entProjectFx.findUnique({ where: { projectId_currency: { projectId: p.id, currency: x.成交.币种 } }, select: { rate: true } }))?.rate ?? null : null;
  const 减 = !开.手改 && !!f && 公式引用(f).项们.includes("可开票金额") && 包?.算法.模式 !== "合同金额", 口径 = 费用口径of(), 算过 = new Map((包?.值of(p.id) ?? []).map((v) => [v.字段Id, v.金额]));
  const 缺 = new Map<string, 缺费项>();
  if (p.brokerFee == null && f && (公式引用(f).项们.includes("居间费") || (减 && 口径.居间费 && 包?.算法.居间费 !== false))) 缺.set("居间费", { 名: "居间费" });
  // 「其他费用」迁成自定义费用项以后这一列填不了，不能拿它挡
  if (减 && p.otherFee == null && 口径.其他费用 && 包?.算法.其他费用 !== false && 格of(await 读对象(db, 其他费用迁出标记键), "字段Id") === undefined) 缺.set("其他费用", { 名: "其他费用" });
  for (const v of 减 ? 包?.字段们 ?? [] : []) if (算过.get(v.id) == null) 缺.set(v.id, { 字段Id: v.id, 名: v.name });
  if (引) for (const v of 费项) if (费值.get(v.id)?.amount == null) 缺.set(v.id, { 字段Id: v.id, 名: v.name });
  return { 缺费: [...缺.values()], 取值: {
    币种: x.成交.币种, 结算金额: x.成交.数,
    底价: { 值: x.底价行?.basePrice ?? null, 币种: x.底价行?.basePriceCurrency || p.currency },
    合同金额: { 值: 合同数, 币种: 合同币种 },
    可开票金额: { 值: 开.值, 币种: 开.手改 ? 主币 : 合同币种, ...(开.币种不同 ? { 币种不同: 开.币种不同 } : {}) },
    居间费: { 值: p.brokerFee, 币种: 主币 },
    费用: new Map(费项.map((v): [string, 钱值 & { 名: string }] => [v.id, { 名: v.name, 值: 费值.get(v.id)?.amount ?? null, 币种: 费值.get(v.id)?.currency ?? null }])),
    汇率: 率 ?? (x.会取汇率 === x.成交.币种 ? 1 : null),
  } };
}

/** 这个项目按这条公式算一次（只读）：算不出 = 不出数、说原因，绝不退回别的算法 */
export async function 按公式算(db: 公式库, f: 存的公式 | "坏" | null, x: 要算的项目): Promise<按公式算结果> {
  if (!f || f === "坏") return { ok: false, 码: "公式没配好", 话: 没固定原因.公式没算 };
  const { 取值, 缺费 } = await 看全部(() => 取值和缺费(db, f, x));
  return { ...算公式(f, 取值), ...(缺费.length ? { 缺费 } : {}) };
}

const 看得到的费用名 = (缺: readonly 缺费项[], 可见: ReadonlySet<string>): string[] => 缺.filter((v) => !v.字段Id || 可见.has(v.字段Id)).map((v) => v.名);
/** 自动补固定等着填的费用。每一项都点名，只给看得到全部费用的人；别人走 看不全的人听到 */
export const 费用没填话 = (缺: readonly 缺费项[]): string => `${缺.map((v) => v.名).join("、")}没填，填上才自动固定提成，没有就填 0`;

/** 没固定时说的话：缺的补上（底价、汇率、合同、费用、可开票金额，或公式重新配好）都会自动固定；只有没结算金额要撤销重来。原话没说会自动的补一句 */
export function 公式没固定话(r: Exclude<按公式算结果, { ok: true }>): string {
  if (r.码 === "没结算金额") return `${r.话}；${公式要重确认话}`;
  if (r.缺费) return `${r.话.replace(/，[^，]*自动固定提成$/, "")}；${费用没填话(r.缺费)}`;
  return r.码 === "没合同金额" || r.码 === "费用项不可用" || (r.码 === "币种不同" && r.话 !== 没固定原因.币种对不上) ? `${r.话}；${公式补上就固定话}` : r.话;
}

/** 按公式提成的没固定是卡在哪（settle-unfixed.ts 没固定的原因 用）：和 算固定 同一次计算；算得出 = 确认那一刻还算不出、后来齐了却没赶上自动补。只看得到 = 看的人看不到全部费用时传他看得到的：照提成卡的 看不全的人听到 说，不点他看不到的（T-0836） */
export async function 公式卡在哪(db: 包库型<"财务">, projectId: string, 公式: 存的公式 | "坏" | null, 只看得到?: ReadonlySet<string>, /** 确认之前预告用：成交金额按确认之后的结算金额算 */ 当已确认 = false): Promise<string | undefined> {
  const 开 = 结算开着();
  const p = await 事务里读("财务", "项目", db).project.findUnique({ where: { id: projectId }, select: { ...订单金额列of(开), entCommission: { select: { basePrice: true, basePriceCurrency: true } } } });
  if (!p) return undefined;
  const x = { id: projectId, phase: p.phase, 成交: 订单展示金额(当已确认 ? { ...p, settleStatus: 结算状态值.已确认 } : p, 开), 底价行: p.entCommission }, 算 = await 按公式算(db, 公式, x);
  if (只看得到 && 公式 && 公式 !== "坏") { const 说 = await 看不全的人听到(db, 公式, x, 算, 只看得到); return 公式没算出来话(说.没数, 说.后); }
  return 算.ok ? (算.缺费 ? 费用没填话(算.缺费) : 公式补齐了话) : 公式没固定话(算);
}

/**
 * 没藏底价、但不一定看得到全部费用的人（组员、负责人、销售管理，和有费用看不到的财务）听到的两句（T-0836）：
 * 把他看不到的费用从公式里拿掉再算一遍，只照这一遍说——公式里有没有他看不到的、那项填没填、币种对不对，话都一字不差。
 * 可开票金额里「有几项币种不同」会把看不到的数进去，这里也不提
 */
async function 看不全的人听到(db: 公式库, f: 存的公式, x: 要算的项目, r: 按公式算结果, 可: ReadonlySet<string>): Promise<{ 没数?: string; 后: string }> {
  const 看式: 存的公式 = { ...f, 行: f.行.map((v) => ({ ...v, 项们: v.项们.filter((y) => { const 费 = 项的费用Id(y.项); return 费 == null || 可.has(费); }) })) };
  const 值 = await 看全部(() => 取公式取值(db, 看式, x));
  const 看 = 算公式(看式, { ...值, 可开票金额: { 值: 值.可开票金额.值, 币种: 值.可开票金额.币种 } });
  const 名 = 看得到的费用名(r.缺费 ?? [], 可);
  return {
    ...(r.ok ? {} : { 没数: 看.ok ? 公式算不出找谁话 : 看.话 }),
    后: !看.ok && 看.码 === "没结算金额" ? 公式要重确认话 : 名.length ? 藏底价费用没填话(名) : 看.ok ? 公式没固定找谁话 : 公式补齐还没固定话,
  };
}

// ---------------------------------------------------------------- 提成卡

/**
 * 提成卡.公式。看不全的人（底价对他藏、或公式 / 快照里有他看不到的费用项）只给合计：算式、项名、值、比例、行都不出这个函数
 *   - 预估：负责人此刻按公式提成才有，按现在的公式和项目现值算；算不出 = null，原因在 没数
 *   - 实际：按公式固定过的行，不论他现在什么口径；只读固定时的快照
 *   - 用底价：底价没对他藏就给（看不到某个费用项的负责人本人也要填底价，不给就摆不出那一格）
 */
export async function 读公式卡数(me: 谁, db: 公式库, x: 要算的项目 & {
  公式口径: boolean; 公式: 存的公式 | "坏" | null; 隐: boolean; /** 财务名单、系统管理员（commission-db 的 一律看得到底价） */ 一律看: boolean; /** 看的人就是负责人 */ 本人: boolean; /** 底价要按新币种重填时的那句：比算公式的原因说得清楚 */ 要重填话: string | null; /** 结算已确认 */ 已确认: boolean;
  固定行: { fixedAt: Date | null; fixedDeal: number | null; fixedTotal: number | null; fixedMode: string | null; fixedFormula: string | null } | null | undefined;
}): Promise<提成卡["公式"]> {
  const c = x.固定行?.fixedAt && x.固定行.fixedTotal != null && x.固定行.fixedMode === "公式" ? x.固定行 : null;
  if (!c && !x.公式口径) return undefined;
  type 引的 = Parameters<typeof 公式引用>[0] | null;
  const 快照 = c ? 读公式快照(c.fixedFormula) : null, 公式 = x.公式口径 && x.公式 !== "坏" ? x.公式 : null;
  const 用费 = (f: 引的) => (f ? 公式引用(f).费用Ids : []);
  const r = x.公式口径 ? await 按公式算(db, x.公式, x) : null;
  const 可 = (!x.隐 || x.本人) && (用费(公式).length || 用费(快照).length || r?.缺费?.some((v) => v.字段Id)) ? new Set(await 我看得到的费用字段ids(me, x.id)) : new Set<string>();
  const 看得全 = (f: 引的) => !x.隐 && 用费(f).every((id) => 可.has(id));
  const 出: NonNullable<提成卡["公式"]> = {};
  if (c) 出.实际 = { 成交金额: c.fixedDeal ?? 0, 合计: c.fixedTotal!, 固定于: c.fixedAt!.toISOString(), ...(快照 && 快照.合计 !== c.fixedTotal ? { 按算式: 快照.合计 } : {}), ...(快照 && 看得全(快照) ? { 快照 } : {}) };
  if (!r) return 出;
  if (公式 && 看得全(公式)) 出.算式 = 公式白话(公式, 用费(公式).length ? await 读公式费用项们(db) : []);
  if (公式 && !x.隐 && 公式引用(公式).用底价) 出.用底价 = true;
  出.预估 = r.ok ? { 合计: r.快照.合计, ...(看得全(公式) ? { 快照: r.快照 } : {}) } : null;
  const 等费用 = r.缺费 && (r.ok || r.码 !== "没结算金额") ? r.缺费 : null;
  // 底价对他藏着：只有负责人本人听得到缺哪项费用（限他看得到的），别人只说找谁核对（T-0833）
  // 看不到全部费用的人另说（T-0836）；公式没配好时没有哪一项可说，照旧
  const 另说 = 公式 && !c && !x.隐 && !(x.一律看 && await 全部费用看得到(me)) ? await 看不全的人听到(db, 公式, x, r, 可) : null;
  if (!c && x.已确认) 出.后 = 另说 ? 另说.后 : x.隐 ? (等费用 && x.本人 ? 藏底价费用没填话(看得到的费用名(等费用, 可)) : 公式没固定找谁话) : 等费用 ? 费用没填话(等费用) : r.ok ? 公式补齐了话 : r.码 === "没结算金额" ? 公式要重确认话 : 公式补上就固定话;
  if (!r.ok && !c && !x.隐) {
    // 费用项的名字、币种只给看得到的人
    const 不带名 = r.码 === "公式没配好" || r.码 === "没底价" || r.码 === "没结算金额" || r.码 === "没合同金额";
    出.没数 = x.要重填话 ?? 另说?.没数 ?? (不带名 || 看得全(公式) ? r.话 : `提成公式里有费用项算不出来，请找${谁能配比例}核对`);
  }
  return 出;
}
