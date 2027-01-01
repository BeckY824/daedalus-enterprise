/**
 * 提成「自定义公式」给人看、给人填的那一层（T-0699 U3）：正在拼的草稿哪一行不对、白话念一遍、试算、快照拆成一行行算式。
 * 纯函数、不碰库。校验和计算全走 commission-formula.ts，这里不另写算法。
 */
import { 默认币种 } from "@/lib/currency";
import type { 比例格 } from "@/lib/project-core/rate-input";
import {
  公式引用, 公式问题, 公式系统项们, 算公式, 系统项名, 费用项id, 项的费用Id,
  type 公式, type 公式快照, type 公式系统项, type 公式费用项, type 公式项, type 公式项id, type 存的公式, type 快照行,
} from "@/packs/finance/lib/commission-formula";

/** 正在拼的公式：项还没选 = null；比例同 RateInput（错的留原文）；上下限认不出 = NaN */
export type 项草稿 = { 项: 公式项id | null; 号: 公式项["号"] };
export type 行草稿 = { 项们: 项草稿[]; 比例: 比例格 };
export type 公式草稿 = { 行: 行草稿[]; 下限: number | null; 上限: number | null };

/** 设置页要的（只下发给能配的人）：每人存着的公式和版本、费用项、每人看不到哪几个费用项 */
export type 公式设置 = { 按人: Record<string, { 公式: 存的公式 | "坏"; 版本: number }>; 费用们: 公式费用项[]; 看不到: Record<string, string[]> };

export const 空行 = (): 行草稿 => ({ 项们: [{ 项: null, 号: "+" }], 比例: null });
export const 空公式 = (): 公式草稿 => ({ 行: [空行()], 下限: null, 上限: null });
/** 模板「底价 + 溢价」 */
export const 底价溢价公式 = (底价比例: number | null, 溢价比例: number | null): 公式草稿 => ({
  行: [
    { 项们: [{ 项: "底价", 号: "+" }], 比例: 底价比例 },
    { 项们: [{ 项: "结算金额", 号: "+" }, { 项: "底价", 号: "-" }], 比例: 溢价比例 },
  ], 下限: null, 上限: null,
});
/** 存着的公式 → 草稿（去掉版本） */
export const 公式转草稿 = (f: 公式): 公式草稿 => ({ 行: f.行.map((x) => ({ 项们: x.项们.map((y) => ({ ...y })), 比例: x.比例 })), 下限: f.下限, 上限: f.上限 });

/** 哪一行不对、上下限对不对；首 = 第一处的话（带第几行），全对 = null */
export function 草稿问题(f: 公式草稿, 费用们: readonly 公式费用项[]): { 行: (string | null)[]; 限额: string | null; 首: string | null } {
  const 行 = f.行.map((x) => 公式问题({ 行: [x], 下限: null, 上限: null }, 费用们)?.replace(/^第 1 行：/, "") ?? null);
  const 限额 = 公式问题({ 行: [{ 项们: [{ 项: "结算金额", 号: "+" }], 比例: 0 }], 下限: f.下限, 上限: f.上限 });
  const i = 行.findIndex(Boolean);
  return { 行, 限额, 首: i >= 0 ? `第 ${i + 1} 行：${行[i]}` : 限额 ?? 公式问题(f, 费用们) };
}

export const 公式项名 = (项: 公式项id, 费用们: readonly 公式费用项[]): string => {
  const 费 = 项的费用Id(项);
  return 费 == null ? 系统项名(项 as 公式系统项) : 费用们.find((x) => x.id === 费)?.name ?? "已删掉的费用项";
};

const 字 = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function 念(行们: readonly { 项们: readonly { 名: string; 号: 公式项["号"] }[]; 比例: number }[], 下限: number | null, 上限: number | null): string {
  const 段 = 行们.map((x) => {
    const 基 = x.项们.map((y, i) => (i === 0 ? y.名 : `${y.号 === "+" ? "加" : "减"}${y.名}`)).join("");
    return `${x.项们.length > 1 ? `（${基}）` : 基}的 ${x.比例}%`;
  });
  const 限 = [下限 ? `最低 ${字(下限)} 元` : "", 上限 != null ? `最高 ${字(上限)} 元` : ""].filter(Boolean).join("，");
  return `提成 = ${段.join("，加上")}${限 ? `；${限}` : ""}`;
}
/** 白话念一遍：「提成 = 结算底价的 2%，加上（结算金额减结算底价）的 30%；最低 1,000 元」。提成卡 算式 一格也用它 */
export const 公式白话 = (f: 公式, 费用们: readonly 公式费用项[]): string =>
  念(f.行.map((x) => ({ 比例: x.比例, 项们: x.项们.map((y) => ({ 名: 公式项名(y.项, 费用们), 号: y.号 })) })), f.下限, f.上限);
/** 固定时那个公式的白话：名字用当时的 */
export const 快照白话 = (s: 公式快照): string => 念(s.行, s.下限, s.上限);

/** 一行怎么算出来的：「结算金额 100,000 − 结算底价 70,000 = 30,000，× 30%」 */
export function 快照行话(x: 快照行, 钱: (n: number) => string): string {
  const 们 = x.项们.map((y, i) => `${i === 0 ? "" : y.号 === "+" ? " + " : " − "}${y.名} ${钱(y.值)}${y.没填 ? "（没填，按 0）" : ""}`).join("");
  const 不够 = x.项们.reduce((a, y) => (y.号 === "+" ? a + y.值 : a - y.值), 0) < -0.004;
  if (x.项们.length === 1 && !不够) return `${们} × ${x.比例}%`;
  return `${们}${不够 ? "，不够减，按 0" : ` = ${钱(x.基数)}`}，× ${x.比例}%`;
}
/** 上下限起了作用、用到汇率时各补一句；都没有 = 空 */
export function 快照限额话(s: 公式快照, 钱: (n: number) => string): string[] {
  const 限 = s.合计 > s.夹前合计 ? `最低提成 ${字(s.下限 ?? 0)} 元` : s.合计 < s.夹前合计 ? `最高提成 ${字(s.上限 ?? 0)} 元` : null;
  return [限 ? `各行相加 ${钱(s.夹前合计)}，按${限}算` : "", s.汇率 != null ? `最低、最高提成按赢单日汇率 1 ${s.币种} = ${s.汇率} 元折算` : ""].filter(Boolean);
}

/** 试算要填哪几个数：结算金额总要填（没有它不出提成），其余看公式引用了什么 */
export const 试算要填 = (f: 公式): 公式项id[] => {
  const 引 = 公式引用(f).项们;
  return [...公式系统项们.filter((x) => x === "结算金额" || 引.includes(x)), ...引.filter((x) => 项的费用Id(x) != null)];
};
const 可空 = (项: 公式项id) => 项 === "居间费" || 项的费用Id(项) != null;

/** 拿手填的数算一遍（都按人民币）。缺 = 还没填、又不能按 0 算的那几项的名字 */
export function 试算公式(f: 公式, 填: Readonly<Partial<Record<公式项id, number | null>>>, 费用们: readonly 公式费用项[]): { ok: true; 快照: 公式快照 } | { ok: false; 话: string } {
  const 要 = 试算要填(f), 值 = (项: 公式项id) => 填[项] ?? null;
  const 认不出 = 要.filter((x) => Number.isNaN(值(x)));
  if (认不出.length) return { ok: false, 话: `${认不出.map((x) => 公式项名(x, 费用们)).join("、")}的数认不出，重新填` };
  const 缺 = 要.filter((x) => !可空(x) && (x === "可开票金额" ? 值(x) == null : !((值(x) ?? 0) > 0))); // 可开票金额 0 是有效值（同真算）
  if (缺.length) return { ok: false, 话: `还缺${缺.map((x) => 公式项名(x, 费用们)).join("、")}，填上才算得出来` };
  const 钱 = (项: 公式项id) => ({ 值: 值(项), 币种: 默认币种 });
  const r = 算公式({ 版本: 1, ...f }, {
    币种: 默认币种, 结算金额: 值("结算金额"), 底价: 钱("底价"), 合同金额: 钱("合同金额"), 可开票金额: 钱("可开票金额"), 居间费: 钱("居间费"), 汇率: null,
    费用: new Map(费用们.filter((x) => x.enabled && !x.不可选).map((x) => [x.id, { 名: x.name, ...钱(费用项id(x.id)) }])),
  });
  return r.ok ? r : { ok: false, 话: r.话 };
}
