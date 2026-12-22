/**
 * X³ 答案末尾由程序补的说明（T-0827 / T-0828）。光把说明放进工具结果里不够：模型 14 次只说了 3 次。
 * 都在 runAgent 里拼进 text 并同时推给流，落库、手机、复制用的都是那份 text，不会只有页面上有。
 *
 * 别线那句：本轮有工具结果带「别线说明」就补，**每次都补**，不看有没有别线项目——随它变，这句话本身就成了答案
 * （pool-line-gate.ts 文件头）。所以这里只认「带没带」，不读说明里的数。
 */
import { 别线项目不算说明 } from "../enterprise/pool-line-gate";

export const 别线公海没算句 = "别的业务线在公海的项目没有算进来。";

/** 这个工具结果带没带别线说明。渠道列表的 data 是数组，说明只在 summary 里；搜跟进那句说的是跟进没搜，不是项目没算，不认 */
export function 带别线说明(工具: string, r: { summary: string; data: unknown }): boolean {
  if (工具 === "search_followups") return false;
  return typeof (r.data as { 别线说明?: unknown } | null | undefined)?.别线说明 === "string" || r.summary.includes(别线项目不算说明);
}

/** 答案里已经有一整句说了别的线的公海项目没算进来 */
export const 说过别线没算 = (text: string): boolean =>
  text.split(/[。！？!?；;\n]/).some((句) => /(别|其他|其它|另外)[^，,]{0,4}线/.test(句) && /公海/.test(句) && (/项目/.test(句) || !/客户/.test(句)) && /(没有?|未|不)(被)?(计|算|统计|包括|包含|含|列|纳入|在)/.test(句));

/** 答案头一句就是「看不到、答不了」 */
const 是拒答 = (text: string): boolean => /无法|没法|不能|没办法|答不了|回答不了|看不到|不可见/.test(text.trim().split(/[。！？!?\n]/)[0] ?? "");

const 接上 = (text: string, 句: string) => `${text}\n\n${句}`;
/** 公海页上认不出、没算进来的筛选（T-0828）：由程序说，不能当没有 */
export const 补筛选句 = (text: string, 没算: readonly string[] | undefined): string => (没算?.length ? 接上(text, `页面上的「${没算.join("」「")}」这个筛选没算进来。`) : text);
export const 补别线句 = (text: string, 要: boolean): string => (要 && !是拒答(text) && !说过别线没算(text) ? 接上(text, 别线公海没算句) : text);
