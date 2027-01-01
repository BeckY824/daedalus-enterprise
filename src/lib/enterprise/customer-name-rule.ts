/**
 * 客户名称录入规范（T-0724，E-1516 / E-1540 第 7 题「分三档，明显是个人的不让存、看着像人名的提醒一次、其他放行」）。
 * 所有页面上的新建、改名、改简称共用这一个判法；合并、转让、领取、分配、老线索自动转项目都不判；
 * 导入、同步只记不拦（「名称待核」，enterprise-import/name-list.ts）。
 *   拦   = 整串就是称呼（某总 / 某先生，中间有空格也算）、Mr 类开头、和联系人姓名一模一样；后两样名字里带店铺 / 行业词的降为提醒；
 *   提醒 = 长串以称呼结尾、称呼后面只跟号码 / 地名 / 括号备注、两三个汉字常见姓开头、两三个首字母大写或全大写的英文词、
 *          带间隔点的外国人名、「姓名｜国家」。确认「这是单位名称」后能存；
 *   放行 = 带单位字样的、「名称待补」、其余全部。
 * 姓氏表、单位字样在 fullname-hint.ts（灰字、拆联系人名也用），不另抄。纯函数，不碰库。
 */
import { 单姓, 复姓, 单位多字, 单位英文 } from "./fullname-hint";
import { 像国内地名, 港澳台地名 } from "@/lib/biz-core/cn-place";
import { 国家候选, 认国家 } from "@/lib/customer-extra";

export type 名称因 = "称呼" | "英文称呼" | "和联系人同名" | "带称呼" | "称呼带备注" | "像人名" | "像英文人名" | "姓名带国家";
export type 名称判定 = { 档: "拦" | "提醒" | "放行"; 因: 名称因 | null; 话: string };

/** 什么都不知道时的占位写法（E-1035、E-1037）：放行，也不参与同名 */
export const 待补名 = "名称待补";

/** 全半角统一、去零宽字符和首尾空白 */
const 规整 = (v: string | null | undefined) => String(v ?? "").normalize("NFKC").replace(/[\u200b-\u200f\u2060\ufeff]/g, "").trim();
/** 比「一模一样」用：再去掉全部空白、不分大小写 */
const 比键 = (v: string | null | undefined) => 规整(v).replace(/\s+/g, "").toLowerCase();

/** 以「名称待补」开头的占位名（「名称待补 测试市」也算） */
export const 是待补名 = (名: string | null | undefined) => 规整(名).startsWith(待补名);

const 带长 = "厂长|店长|行长|局长|校长|院长|馆长|园长|所长|站长|董事长|部长|处长|科长|会长|社长|组长|队长|班长|村长|镇长|乡长|县长|区长|市长|司长|船长|秘书长";
const 称呼 = `总|姐|哥|先生|女士|小姐|太太|老师|经理|老板|主任|总监|书记|师傅|${带长}`;
const 姓 = `(?:${复姓.join("|")}|[${[...单姓].join("")}])`;
const 整串称呼 = new RegExp(`^(?:[老小]?${姓}[一-龥]{0,2}(?:${称呼})|${姓}工)$`);
const 称呼结尾 = new RegExp(`.(?:${称呼})$`);
/** 国名末尾的「哥」不是称呼 */
const 国名哥结尾 = /(?:墨西哥|摩洛哥|摩纳哥|多巴哥|多哥)$/;
const 是称呼 = (去空: string) => 整串称呼.test(去空) && !/(?:墨西哥|摩洛哥|摩纳哥|多巴哥)$/.test(去空);
const 以称呼结尾 = (s: string) => 称呼结尾.test(s) && !国名哥结尾.test(s);
const 英文称呼 = /^(?:mr|mrs|ms|miss|dr)[\s.]+[^\s.]/i;

/** 「巩厂长」不能因为带「厂」字算单位：先把这些职务去掉再找单位字样 */
const 含单位字的职务 = /厂长|店长|行长|局长|校长|院长|馆长|园长|所长|站长/g;
const 单位随处 = new RegExp(
  `${单位多字}|厂|店|局|委员会|政府|银行|个体户|个体工商户|影院|影城|剧场|乐园|游乐|公园|景区|展厅|展馆|博物馆|科技馆|体验馆|商场|商城|广场|酒店|宾馆|餐厅|饭店|传媒|文化|俱乐部|幼儿园|中学|小学|党校|部队|基地|机构` +
  `|\\b(?:${单位英文}|llp|pty|pte|sdn|bhd|pvt|sarl|srl|b\\.?v\\.?|(?:cinema|theatre|theater|park|mall|museum|school|hotel|resort|studio|system|solution|center|centre|club|hospital|bank)s?|universit(?:y|ies)|entertainments?|technolog(?:y|ies)|electronics?|media)\\b`,
  "i",
);
/** 这几个字单独出现多半是人名（「巩行」「佘园」），只在末尾、全名至少 4 个汉字才算单位 */
const 单位末字 = /[行馆园院社城所站部会]$/;

function 有单位字样(名: string): boolean {
  if (单位随处.test(名.replace(含单位字的职务, " "))) return true;
  return 单位末字.test(名) && (名.match(/[一-龥]/g)?.length ?? 0) >= 4;
}

/** 只在「Mr 类开头」「和联系人同名」两处用：名字带这些店铺 / 行业词，多半真是单位，从拦降为提醒。「建设」是常见人名，不收 */
const 行业词 = new RegExp(
  "工程(?!师)|影视|影业|影音|视听|娱乐|动漫|数码|广告|装饰|网络|网吧|台球|KTV|酒吧|健身|培训|美容|农场|牧场|基金|设备|家居|建材|服饰|食品|餐饮|旅游|物流|地产|物业|设计|光电|演艺|投资|控股|国际" +
  "|\\b(?:shop|store|mart|bar|pub|cafe|restaurant|bakery|salon|gym|fitness|arcade|games?|holdings?|ventures?|international|services?|consulting|agency|associates|brothers|designs?|productions?|pictures|films?|construction|engineering|import|export)\\b",
  "i",
);

const 国家们: ReadonlySet<string> = new Set(国家候选.flatMap((x) => x.国家));
const 单个地名 = (s: string) => 像国内地名(s) || !!港澳台地名(s) || 国家们.has(认国家(s) ?? "") || 国名哥结尾.test(s) && s.length <= 4 || /^[一-龥]{1,7}[省市县区镇乡村]$/.test(s);
/** 一个地名，或两个连写（「浙江杭州」） */
const 是地名 = (s: string) => 单个地名(s) || [...s].some((_, i) => i > 0 && 单个地名(s.slice(0, i)) && 单个地名(s.slice(i)));
/** 称呼后面剩下的：去掉括号备注、号码和号码前的「电话 / 微信」、标点后，没东西了或只剩地名 */
const 只是备注 = (s: string) => s.replace(/[(\[【][^)\]】]*[)\]】]?/g, " ").replace(/电话|手机|微信|\b(?:tel|vx|wx)\b/gi, " ").split(/[\d\s+\-—_,，、.。:：;；/|*#]+/).filter(Boolean).every(是地名);
/** 「某总 138…」「某总（某市）」：开头是称呼，后面没有别的内容 */
const 称呼带备注 = (去空: string) => [...去空].some((_, i) => i >= 2 && i <= 8 && 是称呼(去空.slice(0, i)) && 只是备注(去空.slice(i)));

const 像中文人名 = (s: string) => /^[一-龥]{2,4}$/.test(s) && ((s.length <= 3 && 单姓.has(s[0])) || (s.length >= 3 && 复姓.some((x) => s.startsWith(x))));
/** 全大写时末尾是公司尾缀、或带产品 / 国家缩写的，不是人名（ltd、co、inc、gmbh 等在单位字样里，先放行了） */
const 大写缩写 = /\b(?:AG|KG|SA|SRL|SPA|KFT|OY|AB|AS|BV|NV|SL|LTDA|EIRL|SAS|CIA|FZE|FZCO|DMCC|SRO|PT|JSC|OOO)$|\b(?:USA|UK|UAE|LED|VR|AR|TV|AV)\b/;
const 像大写人名 = (s: string) => /^[A-Z]{2,}(?:\s+[A-Z]{2,}){1,2}$/.test(s) && !大写缩写.test(s) && !行业词.test(s);
/** 「Zorv·Testman」「Z. Testman」「佐夫·测试曼」；英文点号也算间隔点，中文只认间隔号 */
const 带点人名 = (s: string) =>
  /^[一-龥]{1,8}(?:[·•・‧][一-龥]{1,10}){1,2}$/.test(s) ||
  /^(?:[A-Z][a-z]*|[A-Z]{2,})(?:[\s·•・‧.]+(?:[A-Z][a-z]*|[A-Z]{2,})){0,1}[\s·•・‧.]+(?:[A-Z][a-z]+|[A-Z]{2,})$/.test(s) && /[·•・‧.]/.test(s) && !大写缩写.test(s) && !行业词.test(s);
const 像英文人名 = (s: string) => /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}$/.test(s) || 像大写人名(s) || 带点人名(s);
const 段像个人 = (s: string) => 像中文人名(s) || 像英文人名(s) || 整串称呼.test(s) || 英文称呼.test(s) || 以称呼结尾(s);

const 放行: 名称判定 = { 档: "放行", 因: null, 话: "" };
const 称呼话 = (名: string) => `「${名}」是对个人的称呼，不能当客户名称。请改成单位名称；个体户请在名字后加「个体户」；不知道全称请写「城市＋招牌名」，什么都不知道写「名称待补」。`;
const 同联系人话 = "客户名称和联系人姓名一样。如果这是人名，请把客户名称改成单位名称（不知道就写「城市＋招牌名」或「名称待补」）；如果这是单位名称，请把联系人姓名改成真人姓名或留空。";
const 提醒话 = (名: string) => `「${名}」看着像人名或带了联系人称呼。客户名称请写单位。`;

/** 判一个客户名（或简称）。空名不归这里管（E-1033 另管）。联系人名们 = 人填的联系人姓名：新建比这次交上来的，改名比这位客户没删的 */
export function 判客户名({ 名, 联系人名们 = [] }: { 名: string | null | undefined; 联系人名们?: readonly (string | null | undefined)[] }): 名称判定 {
  const 原 = String(名 ?? "").trim();
  const n = 规整(名);
  if (!n || n.startsWith(待补名) || 有单位字样(n)) return 放行;
  const 去空 = n.replace(/\s+/g, "");
  if (是称呼(去空)) return { 档: "拦", 因: "称呼", 话: 称呼话(原) };
  const 带行业词 = 行业词.test(n);
  if (英文称呼.test(n)) return 带行业词 ? { 档: "提醒", 因: "英文称呼", 话: 提醒话(原) } : { 档: "拦", 因: "英文称呼", 话: 称呼话(原) };
  if (联系人名们.some((x) => 比键(x) === 比键(n))) return 带行业词 ? { 档: "提醒", 因: "和联系人同名", 话: 提醒话(原) } : { 档: "拦", 因: "和联系人同名", 话: 同联系人话 };
  const 因: 名称因 | null = 以称呼结尾(n) ? "带称呼" : 称呼带备注(去空) ? "称呼带备注" : 像中文人名(n) ? "像人名" : 像英文人名(n) ? "像英文人名"
    : n.includes("|") && n.split("|").some((s) => 段像个人(s.trim())) ? "姓名带国家" : null;
  return 因 ? { 档: "提醒", 因, 话: 提醒话(原) } : 放行;
}

/** 服务端拒绝的样子。名称确认 = 第二档：人点「这是单位名称，保存」后把这个名字放进 确认单位名 再交一次 */
export type 名称挡 = { ok: false; error: string; 名称确认?: string };
/** 确认过的名字：浏览器交的，一个或几个（名称和简称可能都要确认） */
export type 确认单位名 = string | string[] | null;

/** 这次交的确认是不是就这个名字（改了名字要重新确认）。形状不对的一律当没确认 */
export function 确认过(名: string, 确认: unknown): boolean {
  return (Array.isArray(确认) ? 确认 : [确认]).some((x) => typeof x === "string" && x.trim() === 名.trim());
}

/** 判 + 认确认：过了回 null。确认过不了第一档 */
export function 核客户名(名: string | null | undefined, 联系人名们: readonly (string | null | undefined)[], 确认?: unknown, 哪格 = ""): 名称挡 | null {
  const r = 判客户名({ 名, 联系人名们 });
  if (r.档 === "放行") return null;
  const 交的 = String(名 ?? "").trim();
  if (r.档 === "拦") return { ok: false, error: 哪格 + r.话 };
  return 确认过(交的, 确认) ? null : { ok: false, error: 哪格 + r.话, 名称确认: 交的 };
}
/** 简称判不过时话前面带上是哪格 */
export const 简称格 = "客户简称：";

/** 操作日志里记确认过的（单 2 的「名称待核」清单按它排除）；没有确认过的回空串 */
export const 确认日志标 = "（已确认是单位名称：";
export const 已确认单位名话 = (名们: readonly string[]) => (名们.length ? `${确认日志标}${名们.map((x) => `「${x}」`).join("、")}）` : "");

/** 上面那句反过来：从一条操作日志里取出确认过的名字 */
export function 日志里确认过的(summary: string): string[] {
  const i = summary.lastIndexOf(`${确认日志标}「`);
  if (i < 0) return [];
  const 段 = summary.slice(i + 确认日志标.length + 1);
  const 完 = 段.indexOf("」）");
  return 完 < 0 ? [] : 段.slice(0, 完).split("」、「");
}

/** 改名撞同名（和「不能新建」那句分开） */
export const 改名同名话 = "已有同名客户，不能改成这个名字。如果是同一家，请走重复客户处理；不是同一家，请写全称或加上城市。";
