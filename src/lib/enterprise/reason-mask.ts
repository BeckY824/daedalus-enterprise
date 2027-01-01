/**
 * 手填原因送 AI 之前遮掉（T-1041）：号码、邮箱、微信号这类字母夹数字的串、网址，全库客户名和简称、联系人名、同事名。
 * 只遮本客户不够：「重复线索」的原因常写到另一位客户。
 *
 * 取名单不逐条查：三张表按编号一页 每页名数 个地翻，每页拿来和这批原文比，只留命中的，内存里最多一页。
 * 查询次数 = 三张表各 ⌊行数 ÷ 每页名数⌋ + 1，和这批有几段原文无关（3 万客户、4 万联系人、几十位同事 = 7 + 9 + 1 = 17 次）。
 * 名单不缓存：缓存会漏掉刚建的客户。回收站里的、停用的同事也算。
 * 比的时候不看大小写、全半角、空格和标点；公司名去掉「有限公司」这类尾巴和省市开头也认。一个字的名字不遮。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 公司名键 } from "@/lib/enterprise-import/clean";

export const 每页名数 = 5000;
type 段 = { 起: number; 止: number; 换: string };
type 归好 = { 原: string; 串: string; 位: [number, number][] };

/** 去掉空格标点、统一大小写和全半角，并记住每个字在原文里的位置 */
function 归串(原: string): 归好 {
  let 串 = "", i = 0;
  const 位: [number, number][] = [];
  for (const 字 of 原) {
    for (const x of 字.normalize("NFKC").toLowerCase()) {
      if (/[\s\p{P}\p{S}]/u.test(x)) continue;
      串 += x;
      for (let k = 0; k < x.length; k++) 位.push([i, i + 字.length]);
    }
    i += 字.length;
  }
  return { 原, 串, 位 };
}

const 省市头 = /^(?:中国)?(?:[^省]{2,3}省|.{2,6}自治区)?(?:[^市]{2,5}市)?/u;
/** 名字整个就是这些词的客户不遮：遮了整句原因就读不懂、归不出类；名字里只是带这些词的照遮 */
const 通用词 = new Set(["客户", "重复", "测试", "项目", "公司", "建错", "联系方式"]);
/** 一个客户名要认的几种写法 */
function 客户写法们(名: string): string[] {
  const 全 = 归串(名).串;
  const 干 = 归串(公司名键(名)).串;
  const 无头 = 干.replace(省市头, "");
  return [...new Set([全, ...(干.length >= 3 ? [干] : []), ...(无头.length >= 3 ? [无头] : [])])].filter((w) => !通用词.has(w));
}

function 找(文: 归好, 名: string, 换: string, 出: 段[]): void {
  if (名.length < 2) return;
  const 纯英数 = /^[a-z0-9]+$/.test(名);
  for (let at = 文.串.indexOf(名); at >= 0; at = 文.串.indexOf(名, at + 1)) {
    const 起 = 文.位[at][0], 止 = 文.位[at + 名.length - 1][1];
    // 英文名要是整个词：叫 Li 的不能把 delivery 遮了
    if (纯英数 && (/[a-z0-9]/i.test(文.原[起 - 1] ?? "") || /[a-z0-9]/i.test(文.原[止] ?? ""))) continue;
    出.push({ 起, 止, 换 });
  }
}

const 号式们: [RegExp, string][] = [
  [/https?:\/\/[^\s，。；、）)]+/gi, "[网址]"],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[邮箱]"],
  [/\+?\d(?:[\s\-.·()]{0,3}\d){6,}/g, "[号码]"],
  [/(?<![\w-])(?=[\w-]*[a-z])(?=[\w-]*[\d_])[\w-]{6,}/gi, "[号码]"],
];
/** 全角转半角，一个字还是一个字，位置不变 */
const 半角 = (s: string): string => s.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

function 换掉(原: string, 段们: 段[]): string {
  let 出 = "", 到 = 0;
  for (const s of 段们.sort((a, b) => a.起 - b.起 || b.止 - a.止)) {
    if (s.起 >= 到) 出 += 原.slice(到, s.起) + s.换;
    到 = Math.max(到, s.止);
  }
  return 出 + 原.slice(到);
}

async function 翻页<T extends { id: string }>(查: (页: { take: number; skip?: number; cursor?: { id: string }; orderBy: { id: "asc" } }) => Promise<T[]>, 每页: number, 看: (r: T) => void): Promise<void> {
  for (let 末: string | null = null; ; ) {
    const 行: T[] = await 查({ take: 每页, orderBy: { id: "asc" }, ...(末 ? { cursor: { id: 末 }, skip: 1 } : {}) });
    行.forEach(看);
    if (行.length < 每页) return;
    末 = 行[行.length - 1].id;
  }
}

/** 几段原文一起遮，顺序和传进来的一样。查名单出错就抛：宁可这次不问 AI，也不带着名字送出去 */
export async function 遮原文们(文们: readonly string[], 每页 = 每页名数): Promise<string[]> {
  const 归 = 文们.map(归串);
  const 段们 = 文们.map((文) => {
    const 半 = 半角(文);
    return 号式们.flatMap(([式, 换]) => [...半.matchAll(式)].map((m): 段 => ({ 起: m.index, 止: m.index + m[0].length, 换 })));
  });
  const 认 = (写法们: string[], 换: string) => { for (const w of 写法们) 归.forEach((文, i) => 找(文, w, 换, 段们[i])); };
  await 看全部(() => 看已删(async () => {
    await 翻页((页) => prisma.customer.findMany({ ...页, select: { id: true, name: true, shortName: true } }), 每页, (r) => 认([...客户写法们(r.name), ...(r.shortName ? 客户写法们(r.shortName) : [])], "[客户]"));
    await 翻页((页) => prisma.contact.findMany({ ...页, select: { id: true, name: true } }), 每页, (r) => 认([归串(r.name).串], "[联系人]"));
    await 翻页((页) => prisma.user.findMany({ ...页, select: { id: true, name: true } }), 每页, (r) => 认([归串(r.name).串], "[同事]"));
  }));
  return 文们.map((文, i) => 换掉(文, 段们[i]));
}
