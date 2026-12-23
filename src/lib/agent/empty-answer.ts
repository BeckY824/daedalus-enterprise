/**
 * X³ 查到 0 条时怎么说（T-0939）：
 *   - 数客户的问法答「0 位」并写口径，不说「未找到」；查具体某位的照旧用 run.ts 那句固定话（不透露存在与否）；
 *   - 人要的是写东西（邮件、手册……）：顺手查了个空不能把正文顶掉；
 *   - search_customers 没查的归属不给数：给 0 模型会照抄成「公海 0 位」。
 */
import { 要接着写 } from "./answer-cap";

const 体裁 = "邮件|信|手册|文案|话术|方案|短信|微信|消息|文章|稿|报告|总结|祝福|问候|通知|公告|邀请|介绍|脚本|提纲|大纲|计划书|朋友圈|开场白|标题|教程|指南|说明";
/** 「写了 / 写过 / 写的」「没写」「手写」是在问写没写，不是要写 */
const 写作 = new RegExp(`(?<![没未填手编])(?:写(?![的了过着])|起草(?![的了过])|草拟|拟(?!签)|润色|翻译(?!类)|改写)[^，,。；;！!？?\\n]{0,24}(?:${体裁}|[一几两三四五][封篇段份首句])`);
const 在问 = /谁|哪|有没有|是否|多少|几[位个家]/;

/** 这句话是不是要写一样东西。按标点分开看：「先查一下我名下有多少位，然后写一份手册」后半句算 */
export const 要写东西 = (问: string | undefined): boolean =>
  !!问 && (要接着写(问) || 问.split(/[，,。；;！!？?\n]+/).some((s) => 写作.test(s) && !在问.test(s)));

/** 要长文：上千字、分章节（T-0939） */
export const 要写长文 = (问: string | undefined): boolean => 要写东西(问) && /[一二两三四五六七八九十几百\d]\s*[万千]\s*多?字|\d{4,}\s*多?字|[一二两三四五六七八九十百\d]\s*[个]?(?:章|节(?!日|课))|长文/.test(问!);
/** 长文加给模型的话 */
export const 长文要求 = `
- 这次要的是长文，「短句短段」不限正文。查到的数一句带过（没查的公海、同事不提，不写成 0），接着直接写正文，从第一章（接着写就从断处）写起，每章写实
- 这次写四五千字，写完一整章就停，最后一行写「写到第 N 章，发「接着写」继续」；不许只给目录或要点等人认可，不许说写不了、太长`;
/** 模型照上面那句自己停下了 = 还没写完，要补写满话，「接着写」才认得出接哪一答 */
export const 停在半路 = (文: string): boolean => /写到第[^\n]{1,12}[章节][^\n]*接着写[^\n]{0,8}$/.test(文.trim());

const 句尾 = "(?=$|[了呢啊呀吗，,。；;！!？?\\s])";
/** 问的是客户有几位（不是某位客户有几个项目 / 几条跟进）。没点具体谁时 0 位照答 0（T-0939）；带了名字 / 渠道 / 负责人的不走这里，照旧说「未找到」 */
const 数法 = new RegExp(`(?:多少|几)(?:位|个|家|名)?[^，,。；;！!？?]{0,6}客户${句尾}|客户[^，,。；;！!？?]{0,8}(?:多少|几)(?:位|个|家|名)?${句尾}|客户(?:总数|数量|总量)`);
export const 数客户的问法 = (问: string | undefined): boolean => 数法.test((问 ?? "").replace(/\s+/g, ""));

export type 客户范围 = "mine" | "team" | "pool" | "page" | "all";
export const 范围说法: Record<客户范围, string> = { mine: "我负责的", team: "我看得到的（不含公海）", pool: "公海", page: "当前客户页", all: "我看得到的" };
/** 各归属几位：只列这次查了的；没查的写进「没查」，不给数。page 里是 0 的可能是页面条件本来就排掉了，也当没查 */
export function 归属分组(范围: 客户范围, 公海查了: boolean, 数: { 我: number; 别人: number; 公海: number }): { 分组: Record<string, number>; 没查?: string } {
  const 格: [string, number, boolean][] = [
    ["我负责的", 数.我, 范围 !== "pool" && (范围 !== "page" || 数.我 > 0)],
    ["同事或下属负责的", 数.别人, 范围 === "team" || 范围 === "all" || (范围 === "page" && 数.别人 > 0)],
    ["公海", 数.公海, 公海查了 && (范围 === "pool" || 范围 === "all" || (范围 === "page" && 数.公海 > 0))],
  ];
  const 没 = 格.filter((x) => !x[2]).map((x) => x[0]);
  return {
    分组: Object.fromEntries(格.filter((x) => x[2]).map(([名, n]) => [名, n])),
    ...(没.length ? { 没查: `${没.join("、")}：这次没查，不知道有几位。不要写成 0，也不要说没有；要用到就换 scope 再查` } : {}),
  };
}

const 范围头: Record<Exclude<客户范围, "mine">, [string, string]> = {
  team: ["您看得到的客户", "（不含公海）"], pool: ["您看得到的公海客户", ""], page: ["当前页面范围里的客户", ""], all: ["您看得到的客户", ""],
};
/** 不是「我负责的」那几种范围，数出 0 位时给人看的话；mine 用 customer-scope.ts 的 本人零位话 */
export function 范围零位话(范围: Exclude<客户范围, "mine">, 带条件: boolean, 注: string): string {
  const [头, 尾] = 范围头[范围];
  return `${头}${带条件 ? "里，符合这次条件的有" : "有"} 0 位${尾}${注}。`;
}

/** query_records 数「客户」表查到 0：条件只有状态 / 日期这类、没点具体谁的才答 0 位；带名字、号码、负责人的不给，照旧说「未找到」 */
export function 查表零位话(问: string | undefined, 规格: { 表: string; 条件: { 字段: string }[]; 关联?: unknown }, 起算话: string): { 本人零位?: string } {
  const 不点人 = !规格.关联 && 规格.条件.every((c) => /(?:时间|日期|状态|业务线)$/.test(c.字段));
  return 规格.表 === "客户" && 不点人 && 数客户的问法(问) ? { 本人零位: 范围零位话("team", 规格.条件.length > 0, 起算话) } : {};
}

/** 查了个空、但要写东西时加给模型的话 */
export const 空写作要求 = "\n- 这次要的是写东西：查到 0 条不影响写，照要求把正文写出来；不要编客户资料。提到没查到时只说「当前可访问范围内没查到」，不能说系统里没有、不存在";
const 断言没有 = /(?:系统|库|数据库|CRM)(?:里|中|里面)?(?:并)?(?:没有|不存在|查无)[^。！？\n]*(?:客户|联系人|记录|这个人|这位)|(?:客户|联系人|这个人|这位|记录)[^。！？\n]{0,6}(?:并)?不存在|不是权限/;
const 中性话 = "（当前可访问范围内没查到对应记录，下面按通用内容写。）";
/** 写作正文开头断言「系统里没有这位」的那几句去掉，换成中性的一句；去掉就没东西了 = null。只看开头三句，正文里讲业务的话不动 */
export function 空写作正文(文: string): string | null {
  const 句 = 文.match(/[^。！？\n]*[。！？\n]+|[^。！？\n]+$/g) ?? [];
  const 留 = 句.filter((s, i) => i >= 3 || !断言没有.test(s));
  if (留.length === 句.length) return 文;
  const 剩 = 留.join("").trim();
  return 剩 ? `${中性话}\n\n${剩}` : null;
}

/** 只认成功的记录查询；参数错误不算搜空，其他成功工具阻止把混合结果当成全空。 */
export function 查询命中数(name: string, data: unknown): number | null | undefined {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if ((name === "find_person" || name === "get_customer") && typeof d.找到 === "number") return d.找到;
  if (d.error) return undefined;
  if (name === "get_customer" && typeof d.id === "string") return 1;
  if (name === "search_customers" && typeof d.total === "number") return Array.isArray(d.这个名字在别的表里) && d.这个名字在别的表里.length ? 1 : d.total;
  if (name === "query_records" && typeof d.总数 === "number") return d.总数 + (typeof d.未归属联系人 === "number" ? d.未归属联系人 : 0);
  return null;
}
