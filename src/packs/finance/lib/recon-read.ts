/**
 * 读财务交回来的核对表（T-0576）：只读文件、不查库。整张能不能收、是哪一版、每一格认成什么，都在这里；和系统现值比对在 recon-import.ts。
 *   - 两版都收：版本 1（没有「状态（改成）」两列）、版本 2。说明页写的版本和表头对不上、更高的版本、手加过列的，整张拒，不猜。
 *   - 返回的话里只有页名、行号、列名，不带格子里的字（里面可能有客户名）。
 */
import { 认币种 } from "@/lib/currency";
import { 行数上限 } from "@/lib/import/parse";
import { 读xlsx各表, 读不出来 } from "@/lib/import/xlsx";
import { 合同类型们 } from "@/lib/project-core/contracts";
import { 规整手填 } from "@/packs/finance/lib/payment-fx";
import { 规整发票号码 } from "@/lib/project-core/proof-rules";
import {
  作废字, 各版表头, type 表版本, 底价头们, 校验头, 核对列们, 核对表版本, 编号头, 规整文字, 规整数字, 规整日期, 页名, 确认写法, 已确认字,
  type 格值, type 核对列, type 数据页,
} from "@/packs/finance/lib/recon-sheet";

export const 数据页们: readonly 数据页[] = ["主表", "回款", "发票", "合同"];
export type 读到的行 = { 行号: number; 值: Record<string, string> };
export type 读到的表 = { ok: true; 版本: 表版本; 含底价: boolean; 页们: Record<数据页, 读到的行[]>; 提示: string[] };
type 拒收 = { ok: false; error: string };
const 拒 = (error: string): 拒收 => ({ ok: false, error });
const 用导出的 = "请用系统导出的核对表，不要加列、删列、改表头";

/** 表头和哪一版一样（主表可以整组没有底价三列）；都对不上 = 空 */
function 合哪版(页: 数据页, 头: readonly string[]): { 版: 表版本[]; 含底价: boolean } {
  const 同 = (a: readonly string[]) => a.length === 头.length && a.every((h, i) => h === 头[i]);
  const 版 = ([1, 2, 3] as const).filter((v) => 同(各版表头(v, 页)));
  if (版.length || 页 !== "主表") return { 版, 含底价: 版.length > 0 };
  return { 版: ([1, 2, 3] as const).filter((v) => 同(各版表头(v, 页).filter((h) => !底价头们.includes(h)))), 含底价: false };
}

export function 读核对表(bytes: Uint8Array): 读到的表 | 拒收 {
  let 各表: ReturnType<typeof 读xlsx各表>;
  try { 各表 = 读xlsx各表(bytes); } catch (e) {
    if (e instanceof 读不出来) return 拒(e.message);
    throw e;
  }
  const 找 = (名: string) => 各表.filter((t) => t.名.trim() === 名);
  const 说明 = 找(页名.说明)[0];
  const 写的 = 说明?.rows.find((r) => r[0]?.trim() === "表格版本")?.[1]?.trim();
  if (写的 !== undefined && !["1", "2", "3"].includes(写的)) {
    return 拒(Number(写的) > 核对表版本 ? "这张表的版本比系统新，请重新导出一份再填" : `说明页的表格版本认不出来，${用导出的}`);
  }
  let 可能: 表版本[] = 写的 ? [Number(写的) as 表版本] : [1, 2, 3];
  let 含底价 = false;
  const 提示: string[] = [];
  const 页们 = {} as Record<数据页, 读到的行[]>;
  for (const 页 of 数据页们) {
    const 们 = 找(页名[页]);
    if (们.length !== 1) return 拒(`${们.length ? "有两张" : "没有"}「${页名[页]}」这一页，${用导出的}`);
    const [头行, ...行] = 们[0].rows;
    const 头 = 头行.map((h) => h.trim());
    while (头.length && !头.at(-1)) 头.pop();
    const 合 = 合哪版(页, 头);
    可能 = 可能.filter((v) => 合.版.includes(v));
    if (!可能.length) return 拒(`「${页名[页]}」的表头和表格版本对不上，${用导出的}`);
    if (页 === "主表") 含底价 = 合.含底价;
    if (行.length >= 行数上限) return 拒(`「${页名[页]}」到了 ${行数上限.toLocaleString("en-US")} 行，一次读不完，请联系系统管理员`);
    const 见过 = new Set<string>();
    页们[页] = [];
    for (const [i, r] of 行.entries()) {
      const 行号 = 们[0].行号[i + 1];
      const 值 = Object.fromEntries(头.map((h, j) => [h, r[j] ?? ""]));
      const 号 = 规整文字(值[编号头]);
      if (号 && 见过.has(号)) return 拒(`「${页名[页]}」第 ${行号} 行的系统编号和前面重复，请删掉重复的行再导`);
      见过.add(号);
      if (r.slice(头.length).some((x) => x?.trim())) 提示.push(`「${页名[页]}」第 ${行号} 行表格右边另外写了字，没有读`);
      页们[页].push({ 行号, 值 });
    }
  }
  const 别的 = 各表.length - 数据页们.length - (说明 ? 1 : 0);
  if (别的 > 0) 提示.push(`另有 ${别的} 页不是核对表里的，没有读`);
  // 发票、合同页分得出 1 和 2 以上，回款明细分得出 2 和 3：上面逐页取交集，走到这里只剩一个
  return { ok: true, 版本: 可能[0], 含底价, 页们, 提示 };
}

// ---------------------------------------------------------------- 一格

export type 认格 = { ok: true; 值: string | number } | { ok: false; 因: string };
const 不行 = (因: string): 认格 => ({ ok: false, 因 });
const 清空字 = new Set(["无", "清空", "空", "没有", "-", "--", "—", "——", "/", "n/a", "null"]);
export const 清空话 = "「改成」不能清空：要清空请写在备注里，由财务在页面上清";

/** 白底格、系统现值 → 比对用的样子（和行校验同一套规整）；币种不分大小写 */
export function 规整格(c: 核对列, v: 格值 | undefined): string {
  if (c.日期) return 规整日期(v ?? null);
  return c.型 === "文字" ? 规整文字(v ?? null) : 规整数字(v ?? null);
}

function 认数(s: string): number | null {
  const x = 规整数字(s);
  return x.startsWith("文:") || x === "" || !Number.isFinite(Number(x)) ? null : Number(x);
}

/** 财务填的一格（已确定非空）→ 值。只认格式；正负、能不能写归写函数和比对那边 */
export function 认改成格(头: string, c: 核对列, 原文: string): 认格 {
  const s = 规整文字(原文);
  if (清空字.has(s.toLowerCase())) return 不行(清空话);
  if (c.日期) {
    const d = 规整日期(s);
    const t = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`) : null;
    if (!t || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) return 不行("日期认不出来，请写成 年-月-日");
    return { ok: true, 值: d };
  }
  if (c.型 === "金额") {
    const n = 认数(s);
    if (n === null) return 不行("金额只能写数字，不要带货币符号、单位或算式");
    if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 * Math.max(1, Math.abs(n) / 1e6)) return 不行("金额最多两位小数");
    if (Math.abs(n) > 1e12) return 不行("金额太大了，看看是不是多打了几个 0");
    return { ok: true, 值: Math.round(n * 100) / 100 };
  }
  if (头 === "汇率") {
    const r = 规整手填(认数(s), "核对表导入");
    return "error" in r ? 不行(r.error) : { ok: true, 值: r.rate };
  }
  if (头.endsWith("币种")) {
    const 码 = 认币种(s.normalize("NFKC"));
    return 码 ? { ok: true, 值: 码 } : 不行("币种认不出来，请写代码，比如 CNY、USD");
  }
  if (头 === "合同类型") return (合同类型们 as readonly string[]).includes(s) ? { ok: true, 值: s } : 不行(`合同类型只能是${合同类型们.join("或")}`);
  if (头 === "状态") return s === 作废字 ? { ok: true, 值: s } : 不行("状态只能改成「作废」，系统里不能把作废的改回来");
  if (头 === "财务确认") {
    const k = s.replace(/\(/g, "（").replace(/\)/g, "）").replace(/,/g, "，");
    return Object.hasOwn(确认写法, k) ? { ok: true, 值: k } : 不行(`财务确认只认：${Object.keys(确认写法).join(" / ")}`);
  }
  if (头 === "结算确认状态") return s === 已确认字 ? { ok: true, 值: s } : 不行("结算确认状态只能改成「已确认」，撤销确认要系统管理员在页面上做");
  // 发票号码、合同号：长数字被 Excel 存成科学计数，后几位已经丢了，不能写进去
  if (/^\d(\.\d+)?e\+\d+$/i.test(s)) return 不行("号码被 Excel 改成了科学计数，请把这一格设成文本再填");
  return { ok: true, 值: 头 === "发票号码" ? 规整发票号码(s) || s : s };
}

/** 一页里能填的列：改成列 → 它对着的白底列 */
export const 可填列们 = (页: 数据页): { 头: string; 改头: string; 列: 核对列 }[] =>
  核对列们[页].flatMap((c, i, 们) => (c.填写 && 们[i - 1] && c.头 === `${们[i - 1].头}（改成）` ? [{ 头: 们[i - 1].头, 改头: c.头, 列: c }] : []));
export { 校验头 };
