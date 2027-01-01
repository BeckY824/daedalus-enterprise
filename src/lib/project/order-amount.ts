import type { Prisma } from "@/generated/prisma";
import { 历史成交无合同的, 是历史成交无合同 } from "@/lib/project-core/system-created";
import { 别币种们 } from "@/lib/project-core/contracts";
import { 合同行排除of, 取带合同的项目们 } from "@/lib/project-core/contracts-sql";

/**
 * 订单阶段的金额口径（客户 12-01 定；12-12 金额第一刀加「结算」一支，E-1250）：订单阶段按三支取数，互斥、先到先得：
 *   ① 结算：「财务管理」开着 ∧ 结算状态 = 已确认 ∧ 结算金额非空 → 结算金额、结算币种（来源「结算」）；
 *   ② 合同：否则合同金额 contractAmount 非空 → 合同金额、合同币种（来源「合同」）；
 *   ③ 预计：否则「金额」amount 和它的币种 currency（来源「预计」，销售填的预计成交金额）。商机、线索阶段只有第 ③ 支。
 * 看板各列合计、数据页（阶段分布、成功交付金额、按人）、渠道统计（累计成交）、项目提成的成交金额都走这里，口径只写这一处。
 * 业绩报表不走这里（它只认「商机 → 订单」那一批，保持原口径）。
 *
 * 取舍：合同金额只认「空（null）」才退回金额，0 算填了；合同币种空（老数据只填了金额）时币种退回项目币种 currency；
 * 结算币种空时同样退回项目币种。结算金额 0 算填了（已确认的 0 就是 0）。三支的币种各带各的，互不借用。
 *
 * 开关怎么管（关着一切照旧）：本文件的函数**自己不读开关**（浏览器里的 ProjectsView 也在调它，不能 import 服务端）。
 *   - 取数（行）：服务端按 结算开着()（./settle-switch）决定 select 里放不放结算三列（订单金额列of / 合计金额列of）；关着没有这三列 = 视同没有新列。
 *     行里带着结算列又想强制不用时，给函数传第二参数 `结算开 = false`；不传 = 看行里有没有。
 *   - 取数（库里）：SQL 孪生都有「开」参数（订单取合同条件of / 订单不取合同条件of / 展示外币条件 / 按展示金额分组 / 按展示金额分组含待核），
 *     不传 = 关 = 和改前一字不差。开着时多一支结算、前两支互斥（合同那支排掉已确认的结算）。
 * 守卫矩阵见 tests/ent-settle-base.test.ts（开 / 关 × 阶段 × 结算状态 × 有无合同 × 币种，函数与 SQL 逐格对拍）。
 */
export type 带金额的项目 = {
  phase: string; amount: number; currency: string; contractAmount?: number | null; contractCurrency?: string | null; source?: string | null;
  /** 结算三列：关着「财务管理」时 select 里不放，行里就没有 */
  settleAmount?: number | null; settleCurrency?: string | null; settleStatus?: string | null;
};

/** 项目上那一格合同金额 / 币种：只要原值（改合同判定、喂给算账），不做展示合计的，取列、认字段走这里；数和币种用 contracts.ts 取项目合同金额 */
export type 项目合同格 = Pick<带金额的项目, "contractAmount" | "contractCurrency">;
export const 合同格列 = { contractAmount: true, contractCurrency: true } as const;
/** 合同金额那一列的字段名：只认字段（首页 AI 查询判「这一问用没用到合同金额」），不取数 */
export const 合同金额列名 = "contractAmount";
export const 合同格字段: readonly string[] = Object.keys(合同格列);
export const 只取合同格 = (x: 项目合同格): 项目合同格 => ({ contractAmount: x.contractAmount, contractCurrency: x.contractCurrency });
export const 合同格币种 = (p: 项目合同格 & { currency: string }): string => p.contractCurrency || p.currency;
/** 金额从哪来：结算（财务确认的）/ 合同 / 预计（销售填的预计成交金额） */
export type 金额来源 = "结算" | "合同" | "预计";
/** 结算状态的取值：空 = 没填；财务填后「待确认」；财务点确认后「已确认」（只有已确认才算数） */
export const 结算状态值 = { 待确认: "待确认", 已确认: "已确认" } as const;

/** 订单展示金额含来源(项目, 结算开?) → 这个项目现在算多少钱、什么币种、从哪来。三支互斥，见文件头 */
export function 订单展示金额含来源(p: 带金额的项目, 结算开?: boolean): { 数: number; 币种: string; 来源: 金额来源 } {
  if (p.phase === "订单") {
    if (结算开 !== false && p.settleStatus === 结算状态值.已确认 && p.settleAmount != null) return { 数: p.settleAmount, 币种: p.settleCurrency || p.currency, 来源: "结算" };
    if (p.contractAmount != null) return { 数: p.contractAmount, 币种: p.contractCurrency || p.currency, 来源: "合同" };
  }
  return { 数: p.amount, 币种: p.currency, 来源: "预计" };
}

/** 订单展示金额(项目, 结算开?) → 这个项目现在算多少钱、什么币种（不带来源；老调用方不用改） */
export function 订单展示金额(p: 带金额的项目, 结算开?: boolean): { 数: number; 币种: string } {
  const { 数, 币种 } = 订单展示金额含来源(p, 结算开);
  return { 数, 币种 };
}

/** 列表上显示的金额（订单展示金额 的 SQL 孪生，金额排序用；和 订单展示金额含来源 的三支必须一致，tests/ent-settle-base 逐格对拍；纯字符串，不引依赖，浏览器包安全）：结算（开着且已确认）→ 合同 → 预计；币种各带各的、空退回项目币种 */
export function 展示币种SQL(结算开: boolean): string {
  const 结算 = `p."phase" = '订单' AND p."settleStatus" = '已确认' AND p."settleAmount" IS NOT NULL`;
  return `CASE ${结算开 ? `WHEN ${结算} THEN COALESCE(NULLIF(p."settleCurrency", ''), p."currency") ` : ""}WHEN p."phase" = '订单' AND p."contractAmount" IS NOT NULL THEN COALESCE(NULLIF(p."contractCurrency", ''), p."currency") ELSE p."currency" END`;
}
export function 展示金额SQL(结算开: boolean): string {
  const 结算 = `p."phase" = '订单' AND p."settleStatus" = '已确认' AND p."settleAmount" IS NOT NULL`;
  return `CASE ${结算开 ? `WHEN ${结算} THEN p."settleAmount" ` : ""}WHEN p."phase" = '订单' AND p."contractAmount" IS NOT NULL THEN p."contractAmount" ELSE p."amount" END`;
}

/**
 * 「合计」用的金额：同 订单展示金额，只是「历史成交・无合同」的单记 0（E-672 第四节，system-created.ts 历史成交无合同来源）。
 * 个数照旧算；单个项目自己的金额栏（卡片、列表、详情）仍用 订单展示金额。凡是把金额加起来的地方（列头、数据页、渠道统计累计成交）用这个。
 * 取舍：财务已确认的结算金额不算「无合同」——那是财务确认过的真金额，照常合计（SQL 孪生同：结算那支排在无合同那支前面）
 */
export function 合计金额(p: 带金额的项目, 结算开?: boolean): { 数: number; 币种: string } {
  const 钱 = 订单展示金额含来源(p, 结算开);
  return 钱.来源 !== "结算" && 是历史成交无合同(p) ? { 数: 0, 币种: 钱.币种 } : { 数: 钱.数, 币种: 钱.币种 };
}

/** 过了 换合同合计（contracts-db.ts）的行：主币种在 contractAmount / contractCurrency，合同合计里别的币种在 别币；多合同关着没有 */
export type 带别币金额 = 带金额的项目 & { 别币?: readonly { 币种: string; 数: number }[] };

/**
 * 这个项目要计入合计的别的币种（T-1034）：只有金额取自合同那一支才有；已确认的结算、商机 / 线索阶段不算合同里的外币。
 * 行要先过 换合同合计；没过的 / 多合同关着 = 空数组。把金额加起来的地方：合计金额 记主币种、它记其余币种，个数只算一次
 */
export function 计入别币(p: 带别币金额, 结算开?: boolean): { 币种: string; 数: number }[] {
  return p.别币?.length && 订单展示金额含来源(p, 结算开).来源 === "合同" ? p.别币.map((x) => ({ ...x })) : [];
}

/** 只合本位币的地方用（成功交付金额）：本位币那几份的和、有没有本位币的、有没有大于 0 的外币（没计入，要数单数）。不换汇 */
export function 本位币份(p: 带别币金额, 本位币: string): { 数: number; 有本位: boolean; 有外币: boolean } {
  const 份 = [合计金额(p), ...计入别币(p)];
  const 本 = 份.filter((x) => x.币种 === 本位币);
  return { 数: 本.reduce((s, x) => s + x.数, 0), 有本位: 本.length > 0, 有外币: 份.some((x) => x.币种 !== 本位币 && x.数 > 0) };
}

/**
 * 「无合同单」（看板列头「含 N 单无合同」、卡片「无合同」标）：历史成交・无合同的老单，**但财务已确认结算的不算**（它们金额进合计，和 合计金额 同口径）。
 * 结算开关关着（不传 / false）= 和 是历史成交无合同 一字不差。
 */
export function 是无合同单(p: 带金额的项目, 结算开?: boolean): boolean {
  return 是历史成交无合同(p) && 订单展示金额含来源(p, 结算开).来源 !== "结算";
}

/**
 * 「金额待核」角标算不算（E-658 的待核是对销售填的预计成交金额说的）：金额已取财务确认的结算（来源「结算」）就不再待核。
 * 关着「财务管理」（不传 / false）= 就看 amountPending 本身，一字不变
 */
export function 待核算数(p: 带金额的项目 & { amountPending?: boolean | null }, 结算开?: boolean): boolean {
  return !!p.amountPending && 订单展示金额含来源(p, 结算开).来源 !== "结算";
}

/** 库里等价条件：「无合同单」（见 是无合同单）；关着 = 历史成交无合同的，开着排掉已确认的结算（它们金额进合计） */
export function 无合同单条件of(结算开: boolean): Prisma.ProjectWhereInput {
  return 结算开 ? { AND: [历史成交无合同的, { NOT: 订单取结算条件 }] } : 历史成交无合同的;
}

/** 取这几列就够订单展示金额用（select 里展开）。关着「财务管理」用它（没有结算三列 = 视同没有新列） */
export const 订单金额列 = { phase: true, amount: true, currency: true, contractAmount: true, contractCurrency: true } as const;
/** 合计用（合计金额）还要多取来源 */
export const 合计金额列 = { ...订单金额列, source: true } as const;
/** 结算三列：只在「财务管理」开着时放进 select */
export const 结算金额列 = { settleAmount: true, settleCurrency: true, settleStatus: true } as const;
/** 订单金额列，按开关：开着多取结算三列 */
export function 订单金额列of(结算开: boolean) { return 结算开 ? ({ ...订单金额列, ...结算金额列 } as const) : 订单金额列; }
/** 合计金额列，按开关：开着多取结算三列 */
export function 合计金额列of(结算开: boolean) { return 结算开 ? ({ ...合计金额列, ...结算金额列 } as const) : 合计金额列; }

/** 库里等价条件：订单阶段、合同金额有值（这批取合同金额 + 合同币种）。**关着「财务管理」用**；开着用 订单取合同条件of(true)（排掉已确认的结算） */
export const 订单取合同条件: Prisma.ProjectWhereInput = { phase: "订单", contractAmount: { not: null } };
/** 库里等价条件：其余的（取金额 + 币种）。**关着「财务管理」用**；开着用 订单不取合同条件of(true) */
export const 订单不取合同条件: Prisma.ProjectWhereInput = { NOT: { phase: "订单", contractAmount: { not: null } } };
/**
 * 库里等价条件：订单阶段、已确认的结算、结算金额非空（这批取结算金额 + 结算币种）。只在「财务管理」开着时用。
 * settleStatus 可空：写成 not null + equals，空的算出 FALSE 而不是 NULL，放进 NOT 里才不会把没填结算的单吞掉（同 历史成交无合同的）
 */
export const 订单取结算条件: Prisma.ProjectWhereInput = { phase: "订单", settleStatus: { not: null, equals: 结算状态值.已确认 }, settleAmount: { not: null } };
/** 取合同的那批，按开关：开着时排掉已确认的结算（三支互斥）；关着 = 订单取合同条件 */
export function 订单取合同条件of(结算开: boolean): Prisma.ProjectWhereInput {
  return 结算开 ? { AND: [订单取合同条件, { NOT: 订单取结算条件 }] } : 订单取合同条件;
}
/** 取预计金额的那批，按开关：开着时既不是合同也不是结算；关着 = 订单不取合同条件 */
export function 订单不取合同条件of(结算开: boolean): Prisma.ProjectWhereInput {
  return 结算开 ? { NOT: { OR: [订单取合同条件, 订单取结算条件] } } : 订单不取合同条件;
}

/**
 * 库里等价条件：展示金额 > 0 且展示币种不是 币（数据页「外币」个数用）。
 * 合同币种、结算币种空时币种退回项目币种，所以每支拆成「币种有值 / 空」两三支。
 * 结算开（默认 false = 和改前一字不差）：开着时多一支已确认的结算，前两支改互斥
 */
export function 展示外币条件(币: string, 结算开 = false, 合同开 = false): Prisma.ProjectWhereInput {
  const 外币分支: Prisma.ProjectWhereInput[] = [
    { AND: [订单不取合同条件of(结算开), { currency: { not: 币 }, amount: { gt: 0 } }] },
    { AND: [订单取合同条件of(结算开), { contractAmount: { gt: 0 } }, { OR: [{ contractCurrency: { not: null, notIn: [币, ""] } }, { contractCurrency: { in: [""] }, currency: { not: 币 } }, { contractCurrency: null, currency: { not: 币 } }] }] },
  ];
  if (结算开) 外币分支.push({ AND: [订单取结算条件, { settleAmount: { gt: 0 } }, { OR: [{ settleCurrency: { not: null, notIn: [币, ""] } }, { settleCurrency: { in: [""] }, currency: { not: 币 } }, { settleCurrency: null, currency: { not: 币 } }] }] });
  // 合同开（多合同开着）：这条只管没有合同行的项目，有合同行的由 带合同行的外币个数 另数
  return 合同开 ? { AND: [...合同行排除of(true), { OR: 外币分支 }] } : { OR: 外币分支 };
}

/**
 * 有合同行的项目里「展示金额 > 0 且币种不是 币」的个数（展示外币条件 的孪生，合同开着时和它相加）：
 * 取自合同表的看每个币种的合计（任一非本位币的币种合计 > 0 就算外币单）；已确认的结算 / 非订单阶段仍按那一支。一句取回、内存里数。
 */
export async function 带合同行的外币个数(db: { project: unknown }, where: Prisma.ProjectWhereInput, 币: string, 结算开 = false): Promise<number> {
  const 行们 = await 取带合同的项目们(db, where, [], 结算开);
  let n = 0;
  for (const p of 行们) {
    const 钱 = 订单展示金额含来源({ ...p, contractAmount: p.合同.数, contractCurrency: p.合同.币种 } as never, 结算开);
    if (钱.来源 === "合同" ? p.合同.分币种.some((x) => x.币种 !== 币 && x.数 > 0) : 钱.数 > 0 && 钱.币种 !== 币) n++;
  }
  return n;
}

type 分组行<K extends string> = { [P in K]: P extends "currency" ? string : unknown } & { currency: string; _count: { _all: number }; _sum: { amount: number }; 无合同?: number };

/**
 * 按展示金额分组合计（SQL 侧等价表达）：groupBy 没法写 coalesce，就拆几句——
 *   ① 不取合同那批：by（含 currency）、合计 amount；
 *   ② 订单且合同金额有值那批：by 再带 contractCurrency、合计 contractAmount，币种换成合同币种（空退回 currency）；
 *   ④ 结算开着时：订单且已确认的结算那批：by 再带 settleCurrency、合计 settleAmount，币种换成结算币种（空退回 currency）；这时 ①② 都排掉这批（三支互斥）。
 * 几句按 by 的键合并（币种已是展示币种），个数相加。结算开（第四参数，默认 false = 和改前一字不差）。by 必须含 "currency"，别的键随意（phase / node / result / ownerId …）。
 * where 原样套在两句上（Prisma 条件，外面已经把范围限好）。返回的每组：by 的各键 + _count._all + _sum.amount（展示金额合计）。
 */
export async function 按展示金额分组<K extends string>(
  db: { project: unknown },
  where: Prisma.ProjectWhereInput,
  by: readonly K[],
  结算开 = false,
  合同开 = false,
): Promise<分组行<K>[]> {
  const proj = db.project as { groupBy: (a: unknown) => Promise<Record<string, unknown>[]> };
  // ① 里排掉「历史成交・无合同」的单（金额不进合计）；它们由 ③ 单独数个数并回同一组、金额记 0，另记 无合同 个数给列头悬停用
  // ③ 里已确认的结算不算「无合同」（它们走 ④、记真金额）
  // 合同开（多合同开着，金额第二刀 G 单）：这四句只管没有合同行的项目（AND 无合同行条件，和关着时同一份数）；有合同行的项目由 ⑤ 按合同合计并回（见 contracts-sql.ts）。不传 = 关 = 一字不差
  const 排 = 合同行排除of(合同开);
  const [一, 二, 三, 四, 五] = await Promise.all([
    proj.groupBy({ by: [...by], where: { AND: [where, ...排, 订单不取合同条件of(结算开), { NOT: 历史成交无合同的 }] }, _count: { _all: true }, _sum: { amount: true } }),
    proj.groupBy({ by: [...by, "contractCurrency"], where: { AND: [where, ...排, 订单取合同条件of(结算开)] }, _count: { _all: true }, _sum: { contractAmount: true } }),
    proj.groupBy({ by: [...by], where: { AND: [where, ...排, 历史成交无合同的, ...(结算开 ? [{ NOT: 订单取结算条件 }] : [])] }, _count: { _all: true } }),
    结算开
      ? proj.groupBy({ by: [...by, "settleCurrency"], where: { AND: [where, ...排, 订单取结算条件] }, _count: { _all: true }, _sum: { settleAmount: true } })
      : Promise.resolve([] as Record<string, unknown>[]),
    合同开 ? 取带合同的项目们(db, where, by.filter((k) => k !== "currency"), 结算开) : Promise.resolve([]),
  ]);
  const 出 = new Map<string, 分组行<K>>();
  const 并 = (行: Record<string, unknown>, 币种: string, 个: number, 钱: number, 无合同 = 0) => {
    const 键值: Record<string, unknown> = {};
    for (const k of by) 键值[k] = k === "currency" ? 币种 : 行[k];
    const key = JSON.stringify(by.map((k) => 键值[k]));
    const 有 = 出.get(key) as 分组行<K> | undefined;
    if (有) { 有._count._all += 个; 有._sum.amount += 钱; if (无合同) 有.无合同 = (有.无合同 ?? 0) + 无合同; return; }
    出.set(key, { ...键值, _count: { _all: 个 }, _sum: { amount: 钱 }, ...(无合同 ? { 无合同 } : {}) } as unknown as 分组行<K>);
  };
  for (const r of 一) 并(r, r.currency as string, (r._count as { _all: number })._all, ((r._sum as { amount: number | null }).amount) ?? 0);
  for (const r of 二) 并(r, ((r.contractCurrency as string | null) || (r.currency as string)), (r._count as { _all: number })._all, ((r._sum as { contractAmount: number | null }).contractAmount) ?? 0);
  for (const r of 三) 并(r, r.currency as string, (r._count as { _all: number })._all, 0, (r._count as { _all: number })._all);
  // 已确认的结算不再「待核」（待核是对预计成交金额说的）：by 里带 amountPending 时，这批一律记成不待核
  for (const r0 of 四) { const r = by.includes("amountPending" as K) ? { ...r0, amountPending: false } : r0; 并(r, ((r.settleCurrency as string | null) || (r.currency as string)), (r._count as { _all: number })._all, ((r._sum as { settleAmount: number | null }).settleAmount) ?? 0); }
  // ⑤ 有合同行的项目：订单且没被已确认的结算顶掉 → 合同合计，每个币种各进各的组（个数只记在主币种那份上）；其余阶段仍是预计金额
  for (const p of 五) {
    const 钱 = 订单展示金额含来源({ ...p, contractAmount: p.合同.数, contractCurrency: p.合同.币种 } as never, 结算开);
    const 行 = 钱.来源 === "结算" && by.includes("amountPending" as K) ? { ...p, amountPending: false } : p;
    并(行, 钱.币种, 1, 钱.数);
    if (钱.来源 === "合同") for (const 别 of 别币种们(p.合同)) 并(行, 别.币种, 0, 别.数);
  }
  return [...出.values()];
}

/**
 * 按展示金额分组，同时数每组里「金额待核」的单数（Project.amountPending，E-658 二：待核单照旧计入合计，只是要看得出来）。
 * 同样两句 groupBy（by 里多带 amountPending，再合回 by 的键），不多查询。每组多一个 待核（个数）
 */
export async function 按展示金额分组含待核<K extends string>(
  db: { project: unknown },
  where: Prisma.ProjectWhereInput,
  by: readonly K[],
  结算开 = false,
  合同开 = false,
): Promise<(分组行<K> & { 待核: number })[]> {
  const 细 = await 按展示金额分组(db, where, [...by, "amountPending"] as const, 结算开, 合同开);
  const 出 = new Map<string, 分组行<K> & { 待核: number }>();
  for (const g of 细 as unknown as (分组行<K> & { amountPending: boolean })[]) {
    const key = JSON.stringify(by.map((k) => (g as Record<string, unknown>)[k]));
    const 有 = 出.get(key);
    const 待 = g.amountPending ? g._count._all : 0;
    if (有) { 有._count._all += g._count._all; 有._sum.amount += g._sum.amount; 有.待核 += 待; if (g.无合同) 有.无合同 = (有.无合同 ?? 0) + g.无合同; continue; }
    const { amountPending: _略, ...余 } = g;
    出.set(key, { ...余, _count: { _all: g._count._all }, _sum: { amount: g._sum.amount }, 待核: 待, ...(g.无合同 ? { 无合同: g.无合同 } : {}) } as unknown as 分组行<K> & { 待核: number });
  }
  return [...出.values()];
}
