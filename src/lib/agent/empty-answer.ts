/**
 * X³ 查到 0 条时怎么说（T-0939）：
 *   - 数客户的问法答「0 位」并写口径，不说「未找到」；查具体某位的照旧用 run.ts 那句固定话（不透露存在与否）；
 *   - 人要的是写东西（邮件、手册……）：顺手查了个空不能把正文顶掉；
 *   - search_customers 没查的归属不给数：给 0 模型会照抄成「公海 0 位」。
 */
import { 要接着写 } from "./answer-cap";

const 体裁 = "邮件|信|手册|文案|话术|方案|短信|微信|消息|文章|稿|报告|总结|祝福|问候|通知|公告|邀请|介绍|脚本|提纲|大纲|计划书|朋友圈|开场白|标题|教程|指南|说明";
/** 「写了 / 写过 / 写的」「没写」「手写」是在问写没写，不是要写 */
const 写作 = new RegExp(`(?<![没未填手编])(?:写(?![的了过着])|起草(?![的了过])|草拟|拟(?!签)|润色|翻译(?!类)|改写)[^，,。；;！!？?\\n]{0,24}(?:${体裁}|[一几两三四五][封篇段份首句]|[一整]本)`);
const 在问 = /谁|哪|有没有|是否|多少|几[位个家]/;

/** 这句话是不是要写一样东西。按标点分开看：「先查一下我名下有多少位，然后写一份手册」后半句算 */
export const 要写东西 = (问: string | undefined): boolean =>
  !!问 && (要接着写(问) || 问.split(/[，,。；;！!？?\n]+/).some((s) => 写作.test(s) && !在问.test(s)));

const 数字 = "[\\d.一二两三四五六七八九十百千万几]";
/** 「3000」「1.5万」「三千五百」「二十」「几千」换成数；几 当 3，「万字」当 1 万。认不出 = NaN */
function 成数(原: string): number {
  if (/^[\d.]+$/.test(原)) return Number(原);
  let 总 = 0, 段 = 0, 位: number | null = null;
  for (const t of 原.match(/[\d.]+|./g) ?? []) {
    const 倍 = { 十: 10, 百: 100, 千: 1000 }[t];
    if (t === "万") { 总 += (段 + (位 ?? 0) || 1) * 10_000; 段 = 0; 位 = null; }
    else if (倍) { 段 += (位 ?? 1) * 倍; 位 = null; }
    else 位 = t === "几" ? 3 : /[\d.]/.test(t) ? Number(t) : "一二三四五六七八九".indexOf(t.replace("两", "二")) + 1;
  }
  return 总 + 段 + (位 ?? 0);
}
/** 明说要几章：「第 12 章」是在指某一章，不算；没说 = 0 */
const 要几章 = (文: string): number => Math.max(0, ...[...文.matchAll(new RegExp(`(?<!第|${数字})(${数字}+)[个大]*章(?!程)`, "g"))].map((m) => 成数(m[1])));
const 写大件 = /(?:写(?![的了过着])|起草|草拟|翻译|改写)[^，,。；;！!？?\n]{0,24}(?:手册|整本书|一本书|长文)(?!的|里|中|目录|提纲|大纲|封面|标题|简介|介绍|说明)/;

/**
 * 要长文（T-0939、T-0965）：明说 5 章以上；或 3000 字以上；或手册 / 整本书。
 * 说了短字数、「N 字以内 / 不超过 N 字」的不算；「每章 N 字」不是总字数，不看；「3 个节点」不是章节
 */
export const 要写长文 = (问: string | undefined): boolean => {
  if (!问 || !要写东西(问)) return false;
  const 文 = 问.replace(/[ \t\u3000]+/g, "").replace(/(\d)[,，](?=\d{3})/g, "$1");
  if (要几章(文) >= 5) return true;
  const 字数 = [...文.matchAll(new RegExp(`(${数字}+)[多余来]?个?字(?![段号体典])(以内|之内|以下|内|封顶)?`, "g"))].flatMap((m) => {
    const 前 = 文.slice(0, m.index);
    if (/每一?[章节段块篇][^，,。；;\n]{0,5}$/.test(前)) return [];
    return [m[2] || /(?:超过|(?<!不)少于|(?<!不)低于|不到|小于|最多|至多)$/.test(前) ? 0 : 成数(m[1])];
  });
  return 字数.length ? 字数.some((n) => n >= 3000) : 写大件.test(文);
};
/** 长文加给模型的话 */
export const 长文要求 = `
- 这次要的是长文，「短句短段」不限正文。查到的数一句带过（没查的公海、同事不提，不写成 0），接着直接写正文，从第一章（接着写就从断处）写起，每章写实
- 这次写四五千字，写完一整章就停，最后一行写「写到第 N 章，发「接着写」继续」（要的全部写完了就不写这句）；不许只给目录或要点等人认可，不许说写不了、太长`;
/**
 * 模型照上面那句自己停下了 = 还没写完，要补写满话，「接着写」才认得出接哪一答。「接着写」后面多几个字、换行也认（T-0965）。
 * 说了全部写完、或已经写到原来要的最后一章（原问里说了几章才比）的不算。没写那句、但断在半句的也算没写完
 */
/** 模型有时写到半句就停、还报正常结束：长文末行是正文（不是标题、表格、代码、网址），又没有收尾标点 */
const 断在半句 = (文: string): boolean => {
  const 末行 = 文.trim().split("\n").at(-1)!.replace(/[*_~`\s]+$/, "");
  return 末行.length > 12 && !/^(?:#|\||```|<)/.test(末行) && !/[。！？!?.…；;：:”"’'」』）)】\]》>|—-]$/.test(末行) && !/https?:\/\/\S+$/.test(末行);
};
export const 停在半路 = (文: string, 原问: string): boolean => {
  const m = /写到第([^\n]{1,12}?)[章节]([^章]{0,30}接着写[\s\S]{0,40})$/.exec(文.trim());
  if (!m) return 断在半句(文);
  if (/全(?:部|文|书|篇)[^，,。\n]{0,3}完|不用|无需|不必/.test(m[2])) return false;
  const 共 = 要几章(原问.replace(/\s+/g, ""));
  return !(共 && 成数(m[1].replace(/\s+/g, "")) >= 共);
};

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
