/**
 * 名字（客户名、项目名、联系人名……）里夹着的手机号（T-1099，P-教练-05、P-教练-27、P-界面-54）。
 * 只认号码样的数字段，年份、编号 NO.、金额不动。纯函数，不读库；谁该打码见 lib/enterprise/name-mask.ts。
 */
import { maskPhone } from "./utils";

/** 和原串一样长的影子：全角数字、加号、括号、横线换半角，只用来认号码，替换按位置落回原串 */
const 影子 = (s: string) =>
  s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[－—–―‐‑‒−]/g, "-")
    .replace(/＋/g, "+")
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/[\u3000\u00a0]/g, " ");

// 大陆手机：前面可贴字母、汉字（wx138…、张总138…），可带 +86 / 0086 / 86，3-4-4 间可空格、横线、点、下划线
const 手机 = /(?<!\d)(?:(?:\+|00)?86[ \-]?)?1[3-9]\d(?:[ \-._]?\d{4}){2}(?!\d)/g;
// 其余数字段：+ 开头，或数字（中间隔空格、横线、点、下划线、括号）
const 段 = /(?:\+|(?<![\d.]))\(?\d+(?:(?:[ \-._]|[ \-]?[()][ \-]?)\d+)*(?!\d)/g;
const 编号词 = /(?:(?<![A-Za-z])NO[.:：]?|编号|单号|订单号?|合同号?|型号|金额|#|¥|￥|\$|USD|RMB)\s*[:：#]?\s*$|[A-Za-z]-?$/i;
const 量词 = /^\s*(?:元|万|亿|美元|美金|欧元|USD|RMB|件|个|台|套|吨|米|%)/i;
const 日期样 = /^(?:19|20)\d\d(?:0[1-9]|1[0-2])/;

/** 这一段像不像号码（大陆手机之外）：+ 国家码、0 开头座机、400 / 800、不带 + 的外贸号（10–15 位） */
function 像号(串: string, 前: string, 后: string): boolean {
  const 加号 = 串.startsWith("+");
  const 组 = 串.split(/\D+/).filter(Boolean);
  const 数 = 组.join("");
  if (加号) return 数.length >= 8 && 数.length <= 15;
  if (编号词.test(前) || 量词.test(后)) return false;
  if (/^0/.test(数)) return 数.length >= 10 && 数.length <= 17;
  if (/^[48]00\d{7}$/.test(数)) return true;
  if (数.length < 10 || 数.length > 15) return false;
  // 年份、日期开头的流水号、区间（20261224001、2025-2026-2027）
  if (日期样.test(数) || 组.some((g) => /^(?:19|20)\d\d$/.test(g))) return false;
  // 整千整万的是金额
  if (/0000$/.test(数)) return false;
  return true;
}

/** 名字里的号码逐个交给 换（拿到的是半角原样的那一段）；没有号码原样返回 */
export function 名字里逐个号码(name: string, 换: (号: string) => string): string {
  if (!name || !/[0-9０-９]{3}/.test(name)) return name;
  const 影 = 影子(name);
  const 位: [number, number][] = [];
  for (const m of 影.matchAll(手机)) 位.push([m.index, m.index + m[0].length]);
  for (const m of 影.matchAll(段)) {
    const [a, b] = [m.index, m.index + m[0].length];
    if (位.some(([x, y]) => a < y && b > x)) continue;
    if (像号(m[0], 影.slice(0, a), 影.slice(b))) 位.push([a, b]);
  }
  if (!位.length) return name;
  let 出 = "";
  let 到 = 0;
  for (const [a, b] of 位.sort((x, y) => x[0] - y[0])) {
    出 += name.slice(到, a) + 换(影.slice(a, b));
    到 = b;
  }
  return 出 + name.slice(到);
}

/** 只留数字（大陆手机去掉国家码），带 + 的外贸号留着 + */
export function 名字号规整(号: string): string {
  const 数 = 号.replace(/\D/g, "");
  const 大陆 = /^(?:00)?86(1[3-9]\d{9})$/.exec(数);
  return 大陆 ? 大陆[1] : (号.startsWith("+") ? "+" : "") + 数;
}

/** 打成电话列那个样子（138****5678） */
export const 名字号打码 = <T extends string | null | undefined>(name: T): T =>
  (name ? 名字里逐个号码(name, (号) => maskPhone(名字号规整(号))) : name) as T;

/**
 * 编辑框回填的是打过码的名字：提交里和原名打码样子对得上的那几段换回原号，改了别的字照改的存。
 * 原名里没号码、或提交里没有打码样子时原样返回提交。codes = 可能出现过的几种打码样子
 */
export function 名字打码还原(提交: string, 原: string | null | undefined, 样子们: readonly ((号: string) => string)[] = [maskPhone]): string {
  if (!原 || !提交.includes("*")) return 提交;
  let 出 = 提交;
  名字里逐个号码(原, (号) => {
    // 名字里逐个号码 给的是半角影子段；还原要原名里那一段原文
    for (const 样 of 样子们) {
      const 码 = 样(名字号规整(号));
      if (出.includes(码)) {
        出 = 出.replace(码, () => 原号段(原, 号));
        break;
      }
    }
    return 号;
  });
  return 出;
}

/** 名字里逐个号码 给的是半角影子段，这里取回原名里那一段原文 */
export function 原号段(原: string, 号: string): string {
  const i = 影子(原).indexOf(号);
  return i < 0 ? 号 : 原.slice(i, i + 号.length);
}
