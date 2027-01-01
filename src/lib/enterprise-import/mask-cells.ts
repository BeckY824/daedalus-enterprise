/**
 * 导入的号码格是打了码的样子（138****0022、wx****45，T-1509）。纯函数。一条规则：打码的不当号码、也不算原系统清空；
 * 这一行只要有打码的号，原来的真号（自己那格的、记在备注里的）一个不丢，真号已经在的打码行不留
 */
import { 全角转半角 } from "../fullwidth";
import type { 原始记录, 映射 } from "./types";
import { 进备注 } from "./mapping";
import { 另一个电话头, 是号行头 } from "@/lib/import/remark-phone";
import { 是WA列 } from "@/lib/import/wa-phone";

const 号格 = { phone: "手机号", landline: "座机", wechat: "微信", whatsapp: "WhatsApp", email: "邮箱" } as const;
const 是号格 = (k: unknown): k is keyof typeof 号格 => typeof k === "string" && Object.hasOwn(号格, k);
/** 号记在备注里的三种（项目、跟进没有号码格） */
const 有备注号 = new Set(["customer", "contact", "lead"]);
/** 两颗以上连着的星号：真号码、微信号、邮箱里都不会有 */
const 打了码 = (s: string | undefined): boolean => !!s && /[*＊]{2,}/.test(s);
/** 数字号码打的码（139****0022、0755-****4567、只遮尾巴的 0755-8123****）；「wx****45」「密码****」不是 */
const 打码号 = (s: string): boolean => /(?<![A-Za-z\d])\d{2,}[\s\-()]*\*{2,}[\s\-()]*\d{2,}|(?<![A-Za-z\d])\d[\d\s\-()]{4,}\*{3,}/.test(全角转半角(s));
/** 写在电话格里的打码微信、邮箱：留着会被当成微信写进去 */
const 是别的号 = (x: string): boolean => /^\s*(?:微信|weixin|wechat|wx|vx)/i.test(x) || (/[A-Za-z@]/.test(x) && !打码号(x));
/** 一格写了几个的，只去掉该去的那几个，别的照写 */
const 去掉段 = (v: string, 去: (x: string) => boolean): string => v.split(/[/、，,;；\n]/).map((x) => x.trim()).filter((x) => x && !(打了码(x) && 去(x))).join(" / ");
/** 电话、座机留原文：打码的后四位进备注还认得出人 */
const 留原文 = (去: string): boolean => 去 === "phone" || 去 === "landline";

const 没当号 = "打码的没当号码写";
/** 打码的那格 去打码格 已经说过一句，清洗时「看不出是个号码」这类不再说第二句 */
export const 打码说过 = (类别: string, 话: string): boolean => 类别 === "格式不对" && !话.includes(没当号) && /^(?:电话)?「[^」]*[*＊]{2,}/.test(话);

const 头记号 = "头：";
/**
 * 回换掉打码格的记录，和「实体|外部ID → 哪几格是打码的」（写入时这几格没认出号就跳过，不清原来的）。
 * 没对上字段的列打了码，记成「头：表头」，留真号 按同名行找原来的
 */
export function 去打码格(记录: readonly 原始记录[], 列: 映射["列"], 导过: { has(键: string): boolean }, 报: (r: 原始记录, 话: string) => void): { 记录: 原始记录[]; 格: Map<string, string[]> } {
  const 格 = new Map<string, string[]>();
  const 出 = 记录.map((r) => {
    const 键 = `${r.实体}|${r.外部ID}`;
    const 记: string[] = [], 换: Record<string, string> = {};
    for (const [头, 对] of Object.entries(列[r.实体] ?? {})) {
      const v = r.字段[头];
      if (!v || !对 || !打了码(v)) continue;
      const 没对上 = 对 === 进备注;
      const 去 = 没对上 && 是WA列(头) ? "whatsapp" : 对; // 没对上字段的 WhatsApp 列：企业版按手机号认
      if (!是号格(去)) {
        if (!有备注号.has(r.实体) || !(没对上 || 对 === "remark") || !打码号(v)) continue;
        记.push(`${头记号}${头}`);
        if (!没对上) continue; // 备注那一格本来就是原文照写，不用说
      } else {
        // WhatsApp 的号企业版并进手机：它打码时手机那格也别当成原系统清空
        记.push(去, ...(去 === "whatsapp" ? ["phone"] : []));
        if (!没对上) 换[头] = 去掉段(v, 留原文(去) ? 是别的号 : () => true);
      }
      const 留着 = 没对上 ? !是号格(去) || 打码号(v) : 打码号(换[头]);
      const 有真的 = 去掉段(v, () => true) !== "";
      const 尾 = 有真的 ? "，真的照写" : 导过.has(键) ? "；这一格原来有的不动" : 留着 ? "，原文在备注里" : "";
      报(r, `${是号格(去) ? 号格[去] : 头}「${v.trim()}」里有打了码的，${没当号}${尾}`);
    }
    if (!记.length) return r;
    格.set(键, [...(格.get(键) ?? []), ...记]);
    return { ...r, 字段: { ...r.字段, ...换 } };
  });
  return { 记录: 出, 格 };
}

/** 去掉分隔符和 86，两处写法不同的同一个号能对上 */
const 净 = (x: string): string => x.replace(/[^\d*]/g, "").replace(/^(?:00)?86(?=1[\d*]{10}$)/, "");
/** 一段字里的真号（7 位以上）和打码号 */
function 号们(s: string): { 真: string[]; 码: string[] } {
  const 真: string[] = [], 码: string[] = [];
  for (const 段 of 全角转半角(s).split(/[,;/、|\n]+/)) {
    // 有打码的那段按空格再分：「139****0022 13900000033」是两个号
    for (const x of (段.includes("**") ? 段.split(/\s+/) : [段]).flatMap((y) => y.match(/[+\d*][+\d*\s\-().]*/g) ?? [])) {
      const n = 净(x);
      if (n.includes("**")) 码.push(n);
      else if (n.length >= 7 && !n.includes("*")) 真.push(n);
    }
  }
  return { 真, 码 };
}
/** 打码号露出来的头尾和这个真号一样 */
const 对得上 = (码: string, 真: string): boolean => {
  const 前 = /^\d*/.exec(码)![0], 后 = /\d*$/.exec(码)![0];
  return 前.length + 后.length >= 4 && 真.length >= 前.length + 后.length && 真.startsWith(前) && 真.endsWith(后);
};
type 行 = { 文: string; 头: string | null; 真: string[]; 码: string[] };
/** 备注拆成行；装号的行连同下面紧跟的纯号码行（一格里换行写的几个号）算一行 */
function 拆行(备注: string, 是头: (h: string) => boolean): 行[] {
  const 出: { 文: string; 头: string | null }[] = [];
  for (const x of 备注.split("\n")) {
    const 上 = 出.at(-1);
    if (上?.头 && /^\s*[+＋]?[\d*＊][\d*＊\s\-()（）]*$/.test(x)) { 上.文 += `\n${x}`; continue; }
    const h = /^([^：]+)：/.exec(x)?.[1].trim();
    出.push({ 文: x, 头: h && 是头(h) ? h : null });
  }
  return 出.map((x) => ({ ...x, ...(x.头 ? 号们(x.文.slice(x.文.indexOf("：") + 1)) : { 真: [], 码: [] }) }));
}
const 同行 = (a: string, b: string): boolean => a.split("\n").sort().join("\n") === b.split("\n").sort().join("\n");

/**
 * 这一行有打码的号：原备注里装号的行是真号、新备注里没有的留着；新备注里只有打码号、头尾和已有真号对得上的行去掉（对不上的是另一个号，留着）。
 * 先和上次写的备注比：合起来一样就是原系统没改，人在备注里加的字、改的号不算冲突
 */
export function 留真号<T extends Record<string, unknown>>(v: T, w: { 实体: string; 打码格?: readonly string[] }, 现值: Record<string, unknown>, 上次: Record<string, unknown>): T {
  if (!w.打码格?.length || !有备注号.has(w.实体)) return v;
  const 串 = (x: unknown) => (typeof x === "string" ? x : "");
  const 表头 = new Set(w.打码格.filter((x) => x.startsWith(头记号)).map((x) => x.slice(头记号.length).trim()));
  const 是头 = (h: string) => 是号行头(h) || 是WA列(h) || 表头.has(h);
  const 新 = 拆行(串(v.remark), 是头);
  const 主 = [现值.phone, 上次.phone].map((x) => 净(串(x))).filter(Boolean);
  // 主号要换成这一行别的真号：原来的主号也记一行（客户的号在联系人身上，换不掉）
  const 旧主 = w.实体 !== "customer" && w.打码格.includes("phone") && 串(v.phone) && 净(串(v.phone)) !== 净(串(现值.phone)) && 净(串(v.phone)) !== 净(串(上次.phone)) ? 串(现值.phone) : "";
  const 合 = (原备注: string): string => {
    const 有 = new Set([净(串(v.phone)), ...新.flatMap((x) => x.真)]);
    const 原 = 拆行([原备注, 旧主 && `${另一个电话头}：${旧主}`].filter(Boolean).join("\n"), 是头);
    const 留 = 原.filter((x) => x.真.some((n) => !有.has(n)) && (x.真.forEach((n) => 有.add(n)), true));
    const 原真 = [...主, ...原.flatMap((x) => x.真)];
    const 多余 = (x: 行) => x.码.length > 0 && !x.真.length && x.码.every((m) => 原真.some((n) => 对得上(m, n)));
    return [...新.filter((x) => !多余(x)), ...留].map((x) => x.文).filter((x) => x.trim()).join("\n");
  };
  const 上 = 串(上次.remark), 比上次 = 合(上);
  return { ...v, remark: (同行(比上次, 上) ? 上 : 合(串(现值.remark))) || null };
}
