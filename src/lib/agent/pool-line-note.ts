/**
 * X³ 答案末尾由程序补的说明（T-0827 / T-0828）。光把说明放进工具结果里不够：模型 14 次只说了 3 次。
 * 都在 runAgent 里拼进 text 并同时推给流，落库、手机、复制用的都是那份 text，不会只有页面上有。
 *
 * 别线那句：本轮有工具结果带「别线说明」就补，**每次都补**，不看有没有别线项目——随它变，这句话本身就成了答案
 * （pool-line-gate.ts 文件头）。所以只认固定那句（别线项目不算说明），不认按名字列出来时带数的那种；
 * 只按名字问的（按名字列）有没有对上别线项目都不补：名字本来就会列，不是没算进来。
 * 出错、出卡、只读被拒、没答成由 runAgent 按程序状态判，不看答案的字；模型自己写的拒答才看 是拒答。
 */
import { 别线项目不算说明 } from "../enterprise/pool-line-gate";

export const 别线公海没算句 = "别的业务线在公海的项目没有算进来。";

/** 这个工具结果带没带别线说明。渠道列表的 data 是数组，说明只在 summary 里；搜跟进那句说的是跟进没搜，不是项目没算，不认 */
export function 带别线说明(工具: string, r: { summary: string; data: unknown; 按名字列?: boolean }): boolean {
  if (工具 === "search_followups" || r.按名字列) return false;
  return (r.data as { 别线说明?: unknown } | null | undefined)?.别线说明 === 别线项目不算说明 || r.summary.includes(别线项目不算说明);
}

/** 答案里已经有一整句说了别的线的公海项目没算进来。「别的线没有在公海放项目」说的是另一回事（而且是错的），不算说过 */
export const 说过别线没算 = (text: string): boolean =>
  text.split(/[。！？!?；;\n]/).some((句) => /(别|其他|其它|另外)[^，,]{0,4}线/.test(句) && /公海/.test(句) && (/项目/.test(句) || !/客户/.test(句)) && /(没有?|未|不)(被)?(计|算|统计|包括|包含|含|列|纳入|在(?!公海))/.test(句));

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
export const 补别线句 = (text: string, 要: boolean): string => (要 && !说过别线没算(text) ? 接上(text, 别线公海没算句) : text);
