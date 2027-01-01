/**
 * X³ 答案末尾由程序补的说明（T-0827 / T-0828）。光把说明放进工具结果里不够：模型 14 次只说了 3 次。
 * 都在 runAgent 里拼进 text 并同时推给流，落库、手机、复制用的都是那份 text，不会只有页面上有。
 *
 * 别线那句：本轮有工具结果带「别线说明」就补，**每次都补**，不看有没有别线项目——随它变，这句话本身就成了答案
 * （pool-line-gate.ts 文件头）。所以只认固定那句（别线项目不算说明），不认按名字列出来时带数的那种；
 * 只按名字问的（按名字列）有没有对上别线项目都不补：名字本来就会列，不是没算进来。
 * 出错、出卡、只读被拒、没答成由 runAgent 按程序状态判，不看答案的字；模型自己写的拒答才看 是拒答。
 */
import { 别线项目不算说明 } from "@/lib/biz-core/pool-line-gate";
import { 客户按名条件 } from "@/lib/biz-core/customer-title";

export const 别线公海没算句 = "别的业务线在公海的项目没有算进来。";
/**
 * T-1153 第 11 条：客户这一半、按名字没查到。同上都是固定话：只看问法和这个人限不限线，不看别线到底有没有。
 * 一次回答只补一句（别线句）。按名字没查到的那句优先：它已经包住了「没算进来」。
 */
export const 别线客户没算句 = "别的业务线在公海的客户没有算进来。";
export const 别线客户项目没算句 = "别的业务线在公海的客户和项目没有算进来。";
export const 别线没找到句 = "你看得到的范围里没有；别的业务线公海里的不在内。";
/** 放进工具结果里给模型的两格（别线客户说明 / 别线没找到） */
export const 别线客户不算说明 = "别业务线的公海客户不按条件查、不计数；不要猜有没有，也不要说成没有";
export const 别线没找到说明 = `按名字没查到时说「${别线没找到句.slice(0, -1)}」，不要说没有这个客户 / 项目`;
/** 工具结果上不给模型的一格：这次是按名字找的，找没找到 */
export type 按名 = { 词: string; 找到: boolean };
/** 这一行是不是靠名字对上的（名称 / 简称 / 编号；整串像号码的算按号码找）。有一行不是 = 关键词在当条件用（学校、备注……） */
export const 按名字对上 = (r: { name?: string | null; shortName?: string | null; customerNo?: number | null }, q: string): boolean =>
  /^[\d\s+\-()]{6,}$/.test(q) || q.trim().split(/\s+/).every((w) => [r.name, r.shortName].some((v) => v?.toLowerCase().includes(w.toLowerCase()))
    || 客户按名条件(w).OR.some((c) => "customerNo" in c && c.customerNo === r.customerNo)); // 编号同查库一个认法（NO.00012 / 12）
export type 别线记 = { 项目: boolean; 客户: boolean; 查无: Set<string>; 查到: Set<string> };
export const 新别线记 = (): 别线记 => ({ 项目: false, 客户: false, 查无: new Set(), 查到: new Set() });
export function 记别线(记: 别线记, 工具: string, r: { summary: string; data: unknown; 按名字列?: boolean; 按名?: 按名 }): void {
  if (带别线说明(工具, r)) 记.项目 = true;
  if ((r.data as { 别线客户说明?: unknown } | null | undefined)?.别线客户说明 === 别线客户不算说明) 记.客户 = true;
  if (!r.按名) return;
  const { 词, 找到 } = r.按名;
  (找到 ? 记.查到 : 记.查无).add(词);
  if (!找到) return;
  // 换个写法又找到了：后一次的词是前一次的一部分、且这次结果里有名字包含前一次的词。两家名字互相包含的拿不准，照样补提醒
  const 名们 = new Set<string>();
  收名字(r.data, 名们);
  for (const w of 记.查无) if (w.includes(词) && [...名们].some((n) => n.includes(w))) 记.查无.delete(w);
}
/** 这一轮末尾该补哪一句。拒 = 模型自己写的拒答（是拒答）：「没算进来」不接在拒答后面；没查到那句照接。写信 = 这次写的是要发出去的话：没查到那句不接，整段复制只有信（T-1233） */
export function 别线句(记: 别线记, 拒: boolean, 写信 = false): string | null {
  // 同一个词后来（或之前）找到过的不算没查到；换写法找到的在 记别线 里已经划掉
  const 缺 = [...记.查无].filter((w) => !记.查到.has(w));
  if (缺.length) return 写信 ? null : 记.查到.size ? `「${缺.join("」「")}」${别线没找到句}` : 别线没找到句;
  if (拒) return null;
  return 记.客户 ? (记.项目 ? 别线客户项目没算句 : 别线客户没算句) : 记.项目 ? 别线公海没算句 : null;
}

/** 这个工具结果带没带别线说明。渠道列表的 data 是数组，说明只在 summary 里；搜跟进那句说的是跟进没搜，不是项目没算，不认 */
export function 带别线说明(工具: string, r: { summary: string; data: unknown; 按名字列?: boolean }): boolean {
  if (工具 === "search_followups" || r.按名字列) return false;
  return (r.data as { 别线说明?: unknown } | null | undefined)?.别线说明 === 别线项目不算说明 || r.summary.includes(别线项目不算说明);
}

/** 答案里已经有一整句说了别的线的公海项目没算进来。「别的线没有在公海放项目」说的是另一回事（而且是错的），不算说过 */
export const 说过别线没算 = (text: string): boolean =>
  text.split(/[。！？!?；;\n]/).some((句) => /(别|其他|其它|另外)[^，,]{0,4}线/.test(句) && /公海/.test(句) && (/项目/.test(句) || !/客户/.test(句)) && /(没有?|未|不)(被)?(计|算|统计|包括|包含|含|列|纳入|在(?!公海))/.test(句));
const 说过别线客户没算 = (text: string): boolean =>
  text.split(/[。！？!?；;\n]/).some((句) => /(别|其他|其它|另外)[^，,]{0,4}线/.test(句) && /公海/.test(句) && (/客户/.test(句) || !/项目/.test(句)) && /(没有?|未|不)(被)?(计|算|统计|包括|包含|含|列|纳入|在(?!公海))/.test(句));

const 名字键 = /^(name|名称|姓名|label|项目名|所属项目|所属客户)$/;
/** 工具结果里出现过的名字（人、客户、项目、渠道、分组名）：答案里提到了 = 给了名单 */
export function 收名字(data: unknown, 出: Set<string>): void {
  if (Array.isArray(data)) return data.forEach((x) => 收名字(x, 出));
  if (!data || typeof data !== "object") return;
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === "string") { if (名字键.test(k) && v.trim().length > 1) 出.add(v.trim()); }
    else 收名字(v, 出);
  }
}

const 给了数 = /[\d０-９]|(?<![这那哪每某任])[一二两三四五六七八九十百千万亿]+\s*(个|位|单|笔|条|家|元|万|亿|名|项|次|天)/;
const 给了名单 = /、|^\s*([-*+•]|\|)/m;
const 答不了 = /无法|没法|不能|没办法|答不了|回答不了|看不到|不可见/;
/** 说看不到之前，已经有一小句答了「有 / 没有 / 没找到」。「没有权限 / 没有办法」「有没有……」「有些您看不到」不是在答 */
const 答了有没有 = /没找到|未找到|没查到|没搜到|(?<!有)没有(?![^，,。；;！!？?\n]*(权限|办法|资格|能力|工具|功能))|(^|[，,。；;：:！!\s]|(?<!其)[里中])有(?!没有|没|些|几|权限|同事|您|你|我)/;
const 先答了有没有 = (text: string): boolean => {
  const 前 = text.slice(0, Math.max(0, text.search(答不了)));
  return 答了有没有.test(前.slice(0, 前.search(/[，,。；;！!？?\n][^，,。；;！!？?\n]*$/) + 1));
};
/** 模型自己写的拒答：说了看不到、答不了，而且整段没给数字也没给名单。光头一句带「看不到」不算（「一共 5 单，另有同事的业绩看不到」是正常答案）；先答了有没有的也不算（「没找到，也可能没有权限看，无法区分」） */
export const 是拒答 = (text: string, 名们: ReadonlySet<string> = new Set()): boolean =>
  答不了.test(text) && !先答了有没有(text) && !给了数.test(text) && !给了名单.test(text) && ![...名们].some((n) => text.includes(n));

const 接上 = (text: string, 句: string) => `${text}\n\n${句}`;
/** 公海页上认不出、没算进来的筛选（T-0828）：由程序说，不能当没有 */
export const 补筛选句 = (text: string, 没算: readonly string[] | undefined): string => (没算?.length ? 接上(text, `页面上的「${没算.join("」「")}」这个筛选没算进来。`) : text);
export const 补别线句 = (text: string, 要: boolean | string | null): string => {
  const 句 = 要 === true ? 别线公海没算句 : 要;
  if (!句 || text.includes(句)) return text;
  const 说过 = 句 === 别线公海没算句 ? 说过别线没算(text)
    : 句 === 别线客户没算句 ? 说过别线客户没算(text)
    : 句 === 别线客户项目没算句 ? 说过别线客户没算(text) && 说过别线没算(text)
    : text.includes(别线没找到句.slice(0, -1));
  return 说过 ? text : 接上(text, 句);
};
