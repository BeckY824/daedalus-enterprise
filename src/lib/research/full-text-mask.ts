// 背调存档 / 读出的全文号码脱敏（按号码形状换「尾号 xxxx」，拿不准的不改）。
// 不碰：工商注册号 / 统一社会信用代码 / 税号（字母数字混排或 15 位以上整串）、邮编、日期、毫秒时间戳。
// 已接受的误伤：单独出现的 11 位整数金额、10 位 400 / 800 订单号（和真号码形状一样）。
const 无邻 = "(?<![\\dA-Za-z])";
const 无后 = "(?![\\dA-Za-z])";
// 前面 8 个字以内出现电话类词，才换「没有任何分隔」的座机和美英本地写法
// 年份区间 / 年月日跟在 + 号后面（UTC +8 2024-01-01、+12 (2022-2023)）不是国际号
const 年段 = "(?:19|20)\\d{2}[\\s().\\/-]*(?:(?:19|20)\\d{2}|\\d{1,2})(?!\\d)";
const 电话词 = "(?<=(?:电话|座机|传真|联系电话|联系方式|联系人|手机|热线|\\b(?:Tel(?:ephone|efon)?|Phone|Fax|Mobile|Call)\\b)[^\\d\\n]{0,8})";
const 号码们: RegExp[] = [
  new RegExp(`${无邻}\\+\\d{1,3}\\.\\d{3}\\.\\d{3}\\.\\d{4}(?!\\d)`, "g"), // +1.415.555.0100 点分写法
  new RegExp(`${无邻}\\(?\\+(?!\\d{1,3}\\.\\d)(?!\\d{1,3}[\\s().-]*${年段})(?:1|7|\\d{2,3})[\\s().-]*\\d(?:[\\s().-]*\\d){6,13}(?!\\d)`, "g"), // 带 + 国际区号（UTC+8、+3.2、+31.2304 这类不算）
  new RegExp(`${无邻}(?<!\\d[\\s-])00(?=[1-9])\\d{1,3}[\\s().-]*\\d(?:[\\s().-]*\\d){6,13}(?!\\d)`, "g"), // 00 国际前缀
  new RegExp(`${无邻}(?<!\\d[\\s-])86[\\s-]+\\d{2,3}[\\s-]+\\d{4}[\\s-]?\\d{4}${无后}`, "g"), // 86 21 5888 1234
  new RegExp(`${无邻}(?:\\(\\+?86\\)[\\s-]?|\\+?86[\\s-]?)?1[3-9]\\d(?:[\\s-]?\\d{4}){2}${无后}`, "g"), // 手机 3-4-4（含 86 / +86）
  new RegExp(`${无邻}1[3-9]\\d{2}[\\s-]\\d{3}[\\s-]\\d{4}${无后}`, "g"), // 手机 4-3-4
  new RegExp(`(?<![\\dA-Za-z-])(?<!\\d[\\s-])(?:\\(0[1-9]\\d{1,2}\\)[\\s-]?|0[1-9]\\d{1,2}[-\\s])\\d{3,4}[-\\s]?\\d{4}(?:-\\d{1,4})?${无后}`, "g"), // 座机：区号 + 分隔 + 号码（号码中间可再分隔）
  new RegExp(`${无邻}[48]00[-\\s]?\\d{3}[-\\s]?\\d{4}${无后}`, "g"), // 400 / 800
  new RegExp(`${电话词}${无邻}0\\d{9,11}${无后}`, "gi"), // 无分隔座机，前有电话类词
  new RegExp(`${电话词}${无邻}\\(?\\d{3}\\)?[-.\\s]\\d{3}[-.\\s]\\d{4}(?!\\d)`, "gi"), // 美式本地 (415) 555-0100
  new RegExp(`${电话词}${无邻}0\\d{2,4}[\\s-]\\d{3,4}[\\s-]\\d{3,4}(?!\\d)`, "gi"), // 英式本地 020 7946 0958
];
const 尾 = (m: string) => `尾号 ${m.replace(/\D/g, "").slice(-4)}`;
// 全角括号只在「（0 开头的 2-3 位区号）」时换半角（Tel：（021）58881234）：别的全角括号文字不动
export const 全角数字 = (t: string) =>
  t
    .replace(/[０-９＋－]/g, (c) => (c === "＋" ? "+" : c === "－" ? "-" : String.fromCharCode(c.charCodeAt(0) - 0xfee0)))
    .replace(/（(0[1-9]\d{1,2})）/g, "($1)");
// IBAN（两个大写字母 + 两位校验 + 分组）整串先认出来跳过，里面的数字串不当号码
const IBAN = /(?<![A-Za-z\d])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![A-Za-z\d])/g;
function 换段(t: string, f: (m: string) => string): string {
  let r = t;
  for (const re of 号码们) r = r.replace(re, f);
  return r;
}
/** 按号码形状换：每个认出的号码交给 f（IBAN 整串跳过） */
export function 换号码(t: string, f: (m: string) => string): string {
  const 全 = 全角数字(t);
  let 末 = 0;
  let 出 = "";
  for (const m of 全.matchAll(IBAN)) {
    出 += 换段(全.slice(末, m.index), f) + m[0];
    末 = (m.index ?? 0) + m[0].length;
  }
  return 出 + 换段(全.slice(末), f);
}
export function 串换尾号(t: string): string {
  return 换号码(t, 尾);
}

const 电话词松 = /(?:电话|座机|传真|联系电话|联系方式|联系人|手机|热线|\b(?:Tel(?:ephone|efon)?|Phone|Fax|Mobile|Call|WhatsApp)\b)([^\d\n]{0,8})(\+?\d[\d\s().-]{5,}\d)/gi;
// 词和号码之间只有空格 / 冒号 / 点 / # / No. / 号码时，连写 8 位也收；夹了别的词才要 >= 9 位
const 纯间隔 = /^[\s:：.#]*(?:(?:No|号码)[\s:：.#]*)?$/i;
// 电话词松收进来的串：日期、年份区间、后跟冒号的时间、不足 8 位、(19|20)+6 位的 8 位日期都不收
const 日期头 = /^(?:19|20)\d{2}[\s./-]\d{1,2}[\s./-]\d{1,2}(?!\d)/;
const 年区间 = new RegExp(`^${年段}$`);
function 松可收(间: string, 串: string, 后: string): boolean {
  const s = 串.trim();
  const d = s.replace(/\D/g, "");
  // 整串连写的数字（12345678 units 这类金额 / 数量）要 >= 9 位；带分隔的 >= 8 位
  if (d.length < (/^\+?\d+$/.test(s) && !纯间隔.test(间) ? 9 : 8) || /^(?:19|20)\d{6}$/.test(d)) return false;
  if (日期头.test(s) || 年区间.test(s)) return false;
  if (/^\s*:/.test(后)) return false;
  return true;
}
/** 已知号码表：从这些文本里按规则 + 电话类词上下文认出的号码，取纯数字（>= 7 位）。extra 是直接给的号码（输入的号） */
export function 收号码(texts: string[], extra: string[] = []): string[] {
  const 集 = new Set<string>();
  const 加 = (m: string) => {
    const d = m.replace(/\D/g, "");
    if (d.length >= 7) 集.add(d);
  };
  for (const e of extra) if (typeof e === "string" && e) 加(全角数字(e));
  for (const t of texts) {
    if (typeof t !== "string" || !t) continue;
    换号码(t, (m) => (加(m), m));
    const 全 = 全角数字(t);
    for (const m of 全.matchAll(电话词松)) {
      const 止 = (m.index ?? 0) + m[0].length;
      if (松可收(m[1], m[2], 全.slice(止, 止 + 3))) 加(m[2]);
    }
  }
  return [...集];
}
/** 已知号码的数字序列（中间可夹空格 / 横线 / 点 / 括号）不论上下文都换尾号；先认 IBAN 跳过 */
export function 按已知换尾号(t: string, 号们: string[]): string {
  if (!号们.length) return t;
  const 全 = 全角数字(t);
  const res = 号们.map((d) => new RegExp(`(?<!\\d)(?:\\+?\\(?)${[...d].join("[\\s().-]?")}(?!\\d)`, "g"));
  const 段 = (x: string) => res.reduce((a, re) => a.replace(re, (m) => 尾(m)), x);
  let 末 = 0;
  let 出 = "";
  for (const m of 全.matchAll(IBAN)) {
    出 += 段(全.slice(末, m.index)) + m[0];
    末 = (m.index ?? 0) + m[0].length;
  }
  return 出 + 段(全.slice(末));
}

/** 递归：对象 / 数组里所有字符串值（不碰键）按号码形状换「尾号 xxxx」；给了已知号码表就再按表换一遍。非字符串原样；返回新对象 */
export function 全文号码换尾号<T>(v: T, 已知: string[] = []): T {
  if (typeof v === "string") return 按已知换尾号(串换尾号(v), 已知) as T;
  if (Array.isArray(v)) return v.map((x) => 全文号码换尾号(x, 已知)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, 全文号码换尾号(x, 已知)])) as T;
  return v;
}
