import { 全角转半角 } from "./fullwidth";

/**
 * 金额框里的算式（1218A T-0507，E-1149「手填或算式都行」）：认 + - * / × ÷ 括号、千分位、百分号、「万 / 千 / k / w / 亿」、开头的「=」。
 * 小解析器，递归下降，**不用 eval / Function**；纯函数，浏览器和服务端共用（服务端存之前用同一个再算一遍，不信浏览器传来的结果）。
 *
 * 什么算算式（是算式）：开头有「=」，或带 + * / × ÷ ( ) %，或「-」不在最前面。纯数字、「5万」「¥1,000」「$5000」「-500」这类旧写法**不是**算式，
 * 照旧走 认金额（逐字不变）。
 * 百分号 = 除以 100（「=200000*6%」= 12000）；算到最后四舍五入两位；中间可以出现负数，最后不能是负的。
 * 出错一律给一句人话（除以 0、没写完、括号对不上、负数、超过上限、不认得的字、太长 / 太深），不存。
 */
export const 算式最长 = 200;
const 最深 = 20;

export type 算式结果 = { 类: "值"; 值: number; 原式: string } | { 类: "错"; 话: string };

/** 全角转半角后，× ÷ 换成 * /，全角空格当空格；整串留着空格（相邻两个数要报错，不能拼成一个数） */
function 规整(原文: string): string {
  return 全角转半角(原文).replace(/　/g, " ").replace(/[×✕]/g, "*").replace(/÷/g, "/").trim();
}

/** 是不是算式（见文件头）。空串、旧写法 = false */
export function 是算式(原文: string): boolean {
  const s = 规整(原文 ?? "");
  if (!s) return false;
  if (s.startsWith("=")) return true;
  return /[+*/()%]/.test(s) || s.indexOf("-", 1) > 0;
}

const 倍数: Record<string, number> = { k: 1000, 千: 1000, 万: 10000, w: 10000, 亿: 100000000 };

type 记 = { 种: "数"; 值: number } | { 种: "符"; 符: string };

function 切(s: string): 记[] | string {
  const 记们: 记[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === " ") { i++; continue; }
    if ("+-*/()".includes(c)) { 记们.push({ 种: "符", 符: c }); i++; continue; }
    if (c === "%") { 记们.push({ 种: "符", 符: "%" }); i++; continue; }
    const m = /^(\d[\d,]*\.?\d*|\.\d+)/.exec(s.slice(i));
    if (m) {
      const 数字 = m[1].replace(/,/g, "");
      if (!/^(\d+\.?\d*|\.\d+)$/.test(数字)) return "算式里的数写得不对";
      let n = Number(数字);
      i += m[1].length;
      const 单 = /^[kKwW千万亿]/.exec(s.slice(i));
      if (单) { n *= 倍数[单[0].toLowerCase()]; i++; }
      记们.push({ 种: "数", 值: n });
      continue;
    }
    return "算式里只能写数字和 + - × ÷ ( ) %";
  }
  return 记们;
}

class 算错 extends Error {}

function 算(记们: 记[]): number {
  let 位 = 0;
  const 没写完 = () => new 算错("算式没写完，请检查运算符和括号");
  const 看 = () => 记们[位];
  const 吃符 = (符: string) => { const t = 看(); if (t?.种 === "符" && t.符 === 符) { 位++; return true; } return false; };
  const 表达式 = (深: number): number => {
    if (深 > 最深) throw new 算错("算式太复杂（括号套得太深）");
    let v = 项(深);
    for (;;) {
      if (吃符("+")) v += 项(深);
      else if (吃符("-")) v -= 项(深);
      else return v;
    }
  };
  const 项 = (深: number): number => {
    let v = 一元(深);
    for (;;) {
      if (吃符("*")) v *= 一元(深);
      else if (吃符("/")) {
        const d = 一元(深);
        if (d === 0) throw new 算错("算式里除以了 0");
        v /= d;
      } else return v;
    }
  };
  const 一元 = (深: number): number => {
    if (吃符("-")) return -一元(深);
    if (吃符("+")) return 一元(深);
    return 原子(深);
  };
  const 原子 = (深: number): number => {
    const t = 看();
    if (!t) throw 没写完();
    if (t.种 === "数") {
      位++;
      let v = t.值;
      while (吃符("%")) v /= 100;
      return v;
    }
    if (t.符 === "(") {
      位++;
      const v = 表达式(深 + 1);
      if (!吃符(")")) throw 没写完();
      let r = v;
      while (吃符("%")) r /= 100;
      return r;
    }
    throw 没写完();
  };
  const v = 表达式(0);
  if (位 < 记们.length) {
    const t = 记们[位];
    throw t.种 === "符" && t.符 === ")" ? new 算错("算式括号对不上，请检查") : new 算错("算式写得不对：两个数之间要写运算符");
  }
  return v;
}

/** 算一条算式：成功给 值（两位小数、四舍五入、不小于 0、不超过上限）和 原式（去掉开头「=」和首尾空格）；出错给人话。不管是不是 是算式，都按算式算 */
export function 算算式(原文: string, 上限?: number): 算式结果 {
  const 原 = String(原文 ?? "").trim();
  if (原.length > 算式最长) return { 类: "错", 话: `算式太长（最多 ${算式最长} 个字）` };
  const s = 规整(原);
  const 体 = s.startsWith("=") ? s.slice(1).trim() : s;
  const 原式 = (原.replace(/^[=＝]\s*/, "")).trim();
  if (!体) return { 类: "错", 话: "算式没写完，请检查运算符和括号" };
  const 记们 = 切(体);
  if (typeof 记们 === "string") return { 类: "错", 话: 记们 };
  try {
    const v = 算(记们);
    if (!Number.isFinite(v)) return { 类: "错", 话: "算式算不出结果，请检查" };
    // 先四舍五入到两位（加一点点补偿：1.005 这类二进制小数不被悄悄舍掉），再按舍入后的值判正负：
    // 0.3-0.1-0.2 的 -2.7e-17、-0.001 舍入后是 0，不是负数；-0 当 0
    const 值 = Math.round(v * 100 + 1e-7) / 100 + 0;
    if (值 < 0) return { 类: "错", 话: `算出来是负数（${值}），金额不能是负的` };
    if (上限 !== undefined && 值 > 上限) return { 类: "错", 话: `算出来超过上限 ${上限.toLocaleString("en-US")}` };
    return { 类: "值", 值, 原式 };
  } catch (e) {
    if (e instanceof 算错) return { 类: "错", 话: e.message };
    throw e;
  }
}

/**
 * 服务端核对：页面说「这个数是按这条算式算出来的」，服务端自己再算一遍，对不上就拒（不信浏览器传来的结果）。
 * 返回 { 原式 } = 对上了（原式写进操作日志）；{ 话 } = 拒的那一句。没传算式（undefined / null）= 不核，返回 { 原式: null }
 */
export function 核对算式(算式: unknown, 数: unknown, 名: string, 上限?: number): { 原式: string | null } | { 话: string } {
  if (算式 === undefined || 算式 === null) return { 原式: null };
  if (typeof 算式 !== "string") return { 话: `${名}的算式格式不对，请刷新页面重填` };
  if (typeof 数 !== "number" || !Number.isFinite(数)) return { 话: `${名}的算式没有对应的数，请刷新页面重填` };
  const r = 算算式(算式, 上限);
  if (r.类 === "错") return { 话: `${名}的算式有问题：${r.话}` };
  if (Math.abs(r.值 - 数) > 1e-9) return { 话: `${名}的算式「${r.原式}」算出来是 ${r.值}，和填的 ${数} 对不上，请刷新页面重填` };
  return { 原式: r.原式 };
}
