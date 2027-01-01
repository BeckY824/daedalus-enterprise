/**
 * 提成「自定义公式」（T-0699，Even E-1481-1、E-1486-1、E-1487 二、E-1540）：类型、校验、计算、快照。纯函数，不碰库，界面也能引；读写在 commission-formula-db.ts。
 *
 *   提成 = 夹( 行1 + 行2 + … , 下限, 上限 )；行 = 基数 × 比例%；基数 = 项 ± 项 ± …（小于 0 按 0）
 *
 *   - 存的是结构化 JSON，逐字段校验（项的 id 走白名单），认不出的整个拒绝；没有自由输入，不解析也不执行任何文字。没有除法、没有两个金额相乘、没有常数项
 *   - 中间不舍入，各行相加、夹过上下限后 两位 一次；行金额用 摊尾差 让相加等于「夹前合计」（没夹到时就等于合计）
 *   - 取不出值（没底价、没合同金额、币种不同、缺汇率、费用项停用）一律不出数并说原因，绝不退回别的算法
 *   - 固定时存快照（每项当时的名称、值、币种，比例、上下限、汇率）；之后重算只读快照，不读现在的设置和费用表
 */
import { 默认币种 } from "@/lib/currency";
import { 两位, 百分数问题, 有效底价, 摊尾差 } from "@/packs/finance/lib/commission";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 没固定原因 } from "@/lib/project-core/settle-words";
import { 谁能配比例 } from "@/lib/project-core/commission-rate-words";

/** 系统字段那几项；「其他费用」不进公式（E-1146-4） */
export const 公式系统项们 = ["结算金额", "底价", "合同金额", "可开票金额", "居间费"] as const;
export type 公式系统项 = (typeof 公式系统项们)[number];
/** 给人看的名字：底价叫法跟 settle-names.ts 走，存的 id 不跟着改 */
export const 系统项名 = (项: 公式系统项): string => (项 === "底价" ? 结算底价名 : 项);
/** 自定义费用项：「费用:<EntCustomFeeField.id>」 */
export type 公式项id = 公式系统项 | `费用:${string}`;
export type 公式项 = { 项: 公式项id; 号: "+" | "-" };
export type 公式行 = { 项们: 公式项[]; 比例: number };
/** 下限、上限按人民币；null = 没设（总额本来就不低于 0） */
export type 公式 = { 行: 公式行[]; 下限: number | null; 上限: number | null };
/** 库里存的：版本从 1 起，公式内容每变一次加 1 */
export type 存的公式 = 公式 & { 版本: number };
/** 公式能挑的费用项；不可选 = 由「其他费用」迁出来的那个字段 */
export type 公式费用项 = { id: string; name: string; enabled: boolean; 不可选?: true };

export const 公式行上限 = 10;
export const 公式项上限 = 8;
const 金额上限 = 1e12;
const 费用头 = "费用:";
export const 费用项id = (字段Id: string): 公式项id => `费用:${字段Id}`;
/** 不是费用项 = null */
export const 项的费用Id = (项: string): string | null => (/^费用:[\w-]{1,64}$/.test(项) ? 项.slice(费用头.length) : null);
const 认得项 = (x: unknown): x is 公式项id => typeof x === "string" && ((公式系统项们 as readonly string[]).includes(x) || 项的费用Id(x) != null);

const 是对象 = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const 只有 = (o: Record<string, unknown>, 键: readonly string[]) => Object.keys(o).every((k) => 键.includes(k));
const 格式不对 = "公式的格式不对，刷新再试";

function 限额问题(v: unknown, 名: string): string | null {
  if (v == null) return null;
  return typeof v !== "number" || !(v >= 0 && v <= 金额上限) || Math.abs(v * 100 - Math.round(v * 100)) > 1e-4 ? `${名}要填 0 到 ${金额上限.toLocaleString("en-US")} 的数，最多两位小数` : null;
}

/** 公式哪里不对；对 = null。给了 费用们（全部自定义费用字段）就连停用、删掉的一起查；不给只查结构 */
export function 公式问题(v: unknown, 费用们?: readonly 公式费用项[]): string | null {
  if (!是对象(v) || !只有(v, ["行", "下限", "上限"]) || !Array.isArray(v.行)) return 格式不对;
  if (!v.行.length || v.行.length > 公式行上限) return `公式要有 1 到 ${公式行上限} 行`;
  for (const [i, 行] of (v.行 as unknown[]).entries()) {
    const 第 = `第 ${i + 1} 行：`;
    if (!是对象(行) || !只有(行, ["项们", "比例"]) || !Array.isArray(行.项们)) return 格式不对;
    if (行.项们.length > 公式项上限) return `${第}最多 ${公式项上限} 项`;
    const 见过 = new Set<string>();
    if (!行.项们.length) return `${第}还没选要算的项`;
    for (const [j, x] of (行.项们 as unknown[]).entries()) {
      if (!是对象(x) || !只有(x, ["项", "号"])) return 格式不对;
      if (x.项 == null || x.项 === "") return `${第}还没选要算的项`;
      if (!认得项(x.项)) return `${第}有一项认不出来，刷新再试`;
      if (x.号 !== "+" && x.号 !== "-") return 格式不对;
      if (j === 0 && x.号 !== "+") return `${第}第一项只能是加`;
      const 费 = 项的费用Id(x.项), 字段 = 费 == null ? undefined : 费用们?.find((f) => f.id === 费);
      if (见过.has(x.项)) return `${第}「${费 == null ? 系统项名(x.项 as 公式系统项) : 字段?.name ?? "同一个费用项"}」选了两次`;
      见过.add(x.项);
      if (费 == null || !费用们) continue;
      if (!字段) return `${第}有一个费用项已经删掉了，换一个项再保存`;
      if (字段.不可选) return `「${字段.name}」不能放进公式，换一个项再保存`;
      if (!字段.enabled) return `「${字段.name}」已停用，换一个项再保存`;
    }
    if (百分数问题(行.比例, "比例")) return `${第}比例要填 0–100，最多两位小数`;
  }
  const 错 = 限额问题(v.下限, "最低提成") ?? 限额问题(v.上限, "最高提成");
  if (错) return 错;
  return v.下限 != null && v.上限 != null && (v.下限 as number) > (v.上限 as number) ? "最低提成不能大于最高提成" : null;
}

/** 结构过了校验的 → 只留认识的字段、键的顺序固定；有一处认不出 = null */
export function 规整公式(v: unknown): 公式 | null {
  if (公式问题(v)) return null;
  const f = v as 公式;
  return {
    行: f.行.map((x) => ({ 项们: x.项们.map((y) => ({ 项: y.项, 号: y.号 })), 比例: 两位(x.比例) })),
    下限: f.下限 == null ? null : 两位(f.下限), 上限: f.上限 == null ? null : 两位(f.上限),
  };
}
export const 公式一样 = (a: 公式, b: 公式): boolean => JSON.stringify(规整公式({ 行: a.行, 下限: a.下限, 上限: a.上限 })) === JSON.stringify(规整公式({ 行: b.行, 下限: b.下限, 上限: b.上限 }));

const 是版本 = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1;
/** 库里一个人那一格：没存 = null；存了但认不出（缺版本也算）= 「坏」，让人重配，不当成没配 */
export function 规整存的公式(v: unknown): 存的公式 | "坏" | null {
  if (v == null) return null;
  if (!是对象(v) || !是版本(v.版本)) return "坏";
  const { 版本, ...剩 } = v;
  const f = 规整公式(剩);
  return f ? { ...f, 版本 } : "坏";
}
/** 保存时带回来核对的版本：没存过 = null；坏的取它写着的版本，连版本都没有 = 0 */
export const 看到的版本of = (v: unknown): number | null => (v == null ? null : 是对象(v) && 是版本(v.版本) ? v.版本 : 0);

export type 按人公式 = Record<string, 存的公式 | "坏">;
export function 规整按人公式(v: unknown, 在职?: (userId: string) => boolean): 按人公式 {
  if (!是对象(v)) return {};
  return Object.fromEntries(Object.entries(v).flatMap(([uid, x]) => {
    const f = uid && (!在职 || 在职(uid)) ? 规整存的公式(x) : null;
    return f ? [[uid, f]] : [];
  }));
}

/** 这个公式引用了哪些项、用不用底价（用底价的视同按底价提成：本人填、本人看得到） */
export function 公式引用(f: Pick<公式, "行">): { 项们: 公式项id[]; 费用Ids: string[]; 用底价: boolean } {
  const 项们 = [...new Set(f.行.flatMap((x) => x.项们.map((y) => y.项)))];
  return { 项们, 费用Ids: 项们.flatMap((x) => 项的费用Id(x) ?? []), 用底价: 项们.includes("底价") };
}

/** 值 null = 没填 */
export type 钱值 = { 值: number | null; 币种: string | null };
/** 算一个项目要的数，调用方取好传进来 */
export type 公式取值 = {
  /** 成交（结算）币种：结果就是这个币种 */
  币种: string;
  结算金额: number | null;
  /** 币种 = 填底价时记下的，没记 = 项目币种 */
  底价: 钱值;
  合同金额: 钱值;
  /** 可开票金额() 的结果；币种不同 = 有几项费用因币种不同没减 */
  可开票金额: 钱值 & { 币种不同?: number };
  居间费: 钱值;
  /** 只放启用中、能选的自定义费用字段（没填的也要放，值 null）；公式引用了而这里没有 = 停用或删掉了 */
  费用: ReadonlyMap<string, 钱值 & { 名: string }>;
  /** 赢单日汇率：1 单位成交币种折多少人民币；只有外币且设了上下限才用，没有 = null */
  汇率: number | null;
};

/** 没填 = 当时没填、按 0 算 */
export type 快照项 = 公式项 & { 名: string; 值: number; 币种: string; 没填?: true };
export type 快照行 = { 项们: 快照项[]; 比例: number; /** 已按「小于 0 按 0」 */ 基数: number; 提成: number };
/** EntCommission.fixedFormula 存它的 JSON；试算也回它 */
export type 公式快照 = {
  版本: number; 币种: string; 行: 快照行[];
  /** 人民币 */
  下限: number | null; 上限: number | null;
  /** 换算上下限用到的汇率；没用到 = null */
  汇率: number | null;
  夹前合计: number; 合计: number;
};
export type 算不出码 = "没结算金额" | "没底价" | "没合同金额" | "币种不同" | "缺汇率" | "费用项不可用";
export type 公式结果 = { ok: true; 快照: 公式快照 } | { ok: false; 码: 算不出码; 话: string };

/** 只用快照里也有的那几样算，固定时和之后重算走同一段 */
function 算行们(行们: readonly { 项们: readonly 快照项[]; 比例: number }[], 下限: number | null, 上限: number | null, 汇率: number | null) {
  // 各项都是两位小数的钱：两位 只是去掉加减法的浮点尾巴，不算中间舍入
  const 基数 = 行们.map((x) => Math.max(0, 两位(x.项们.reduce((a, y) => (y.号 === "+" ? a + y.值 : a - y.值), 0))));
  const 原值 = 行们.map((x, i) => (基数[i] * x.比例) / 100);
  const 和 = 原值.reduce((a, x) => a + x, 0);
  const 夹前合计 = 两位(和), 折 = 汇率 ?? 1;
  const 合计 = 两位(Math.min(Math.max(和, (下限 ?? 0) / 折), 上限 == null ? Infinity : 上限 / 折));
  // 没钱的行不背尾差（显示「基数 0、提成 0.01」会让人以为算错）
  const 有 = 原值.flatMap((x, i) => (x > 0 ? [i] : [])), 摊 = 摊尾差(有.map((i) => 原值[i]), 夹前合计);
  const 提成 = 原值.map(() => 0);
  有.forEach((i, k) => { 提成[i] = 摊[k]; });
  return { 行: 行们.map((x, i) => ({ 项们: [...x.项们], 比例: x.比例, 基数: 基数[i], 提成: 提成[i] })), 夹前合计, 合计 };
}

const 是数 = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/** 按公式算一次。取不出值 = 不出数并说原因 */
export function 算公式(f: 存的公式, v: 公式取值): 公式结果 {
  const 不出 = (码: 算不出码, 话: string): 公式结果 => ({ ok: false, 码, 话 });
  if (!是数(v.结算金额) || v.结算金额 <= 0) return 不出("没结算金额", "结算金额没填");
  const 取到 = new Map<公式项id, Omit<快照项, "号">>();
  for (const 项 of 公式引用(f).项们) {
    const 费 = 项的费用Id(项), 字段 = 费 == null ? undefined : v.费用.get(费);
    if (费 != null && !字段) return 不出("费用项不可用", `公式里有费用项已停用或删掉，请${谁能配比例}在设置里重新配公式`);
    const 格: 钱值 & { 币种不同?: number } = 字段 ?? (项 === "结算金额" ? { 值: v.结算金额, 币种: v.币种 } : v[项 as Exclude<公式系统项, "结算金额">]);
    const 名 = 字段?.名 ?? 系统项名(项 as 公式系统项);
    let 值 = 是数(格.值) ? 格.值 : null;
    if (项 === "底价") 值 = 有效底价(值);
    if (值 == null) {
      if (项 === "底价") return 不出("没底价", 没固定原因.没底价);
      if (项 === "合同金额" || 项 === "可开票金额") return 不出("没合同金额", "合同金额没填");
      取到.set(项, { 项, 名, 值: 0, 币种: v.币种, 没填: true });
      continue;
    }
    // 费用填 0 = 没有这笔，不比币种（T-0833）；合同金额、可开票金额的 0 照比（可能是别的币种没加进来）
    const 零费用 = 值 === 0 && (费 != null || 项 === "居间费");
    if (!零费用 && 格.币种 !== v.币种) return 不出("币种不同", 项 === "底价" ? 没固定原因.币种对不上 : `「${名}」是 ${格.币种 ?? "没记币种"}，结算是 ${v.币种}，没混着算`);
    if (格.币种不同) return 不出("币种不同", `「${名}」里有 ${格.币种不同} 项费用的币种和合同不同，没混着算`);
    取到.set(项, { 项, 名, 值, 币种: v.币种 });
  }
  // 下限 0 = 本来就不低于 0，不用汇率
  const 要汇率 = v.币种 !== 默认币种 && (!!f.下限 || f.上限 != null);
  if (要汇率 && !(是数(v.汇率) && v.汇率 > 0)) return 不出("缺汇率", `缺 ${v.币种} 的${没固定原因.缺赢单汇率.slice(1)}`);
  const 汇率 = 要汇率 ? v.汇率 : null;
  const 行们 = f.行.map((x) => ({ 比例: x.比例, 项们: x.项们.map((y): 快照项 => { const { 项, 名, ...剩 } = 取到.get(y.项)!; return { 项, 名, 号: y.号, ...剩 }; }) }));
  const { 行, 夹前合计, 合计 } = 算行们(行们, f.下限, f.上限, 汇率);
  return { ok: true, 快照: { 版本: f.版本, 币种: v.币种, 行, 下限: f.下限, 上限: f.上限, 汇率, 夹前合计, 合计 } };
}

/** 库里存的快照文字 → 快照；认不出、或按里面的数重算对不上 = null（不拿半份快照给人看） */
export function 读公式快照(s: string | null | undefined): 公式快照 | null {
  if (!s) return null;
  try {
    const v = JSON.parse(s) as 公式快照;
    if (!是对象(v) || !是版本(v.版本) || typeof v.币种 !== "string" || !(v.汇率 === null || (是数(v.汇率) && v.汇率 > 0)) || !Array.isArray(v.行)) return null;
    const 项好 = (y: 快照项) => typeof y.名 === "string" && 是数(y.值) && y.币种 === v.币种;
    if (!v.行.every((x) => Array.isArray(x?.项们) && x.项们.every(项好))) return null;
    if (公式问题({ 行: v.行.map((x) => ({ 比例: x.比例, 项们: x.项们.map((y) => ({ 项: y.项, 号: y.号 })) })), 下限: v.下限, 上限: v.上限 })) return null;
    const 重 = 算行们(v.行, v.下限, v.上限, v.汇率);
    return 重.合计 === v.合计 && 重.夹前合计 === v.夹前合计 && 重.行.every((x, i) => x.基数 === v.行[i].基数 && x.提成 === v.行[i].提成) ? v : null;
  } catch { return null; }
}
