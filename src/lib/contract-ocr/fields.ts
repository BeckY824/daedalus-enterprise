/**
 * 合同文字 → 建议值（合同自动识别，E-1606）。纯函数，不碰库、不碰文件。
 * 合同里金额很多：宁可「没认出」也不猜；总金额只认紧挨「合同总价 / 总金额 / 合计」的数。
 * 只给建议，每项带原文那一句、第几页。金额一律不判准不准：把握固定「要核对」，像总价的数不止一个就都列出来、不替人选；
 * 写入那一步要人逐项点确认（确认过的金额）。金额以外的字段才分高 / 低。
 */
import { 换部首 } from "@/lib/file-ocr/radicals";
import { 大写成数 } from "@/lib/file-ocr/daxie";
import type { 阶段触发们 } from "@/lib/project/finance-board/states";

export type 把握 = "高" | "低" | "没认出";
/** 说明 = 把握低的原因里要告诉人的那句（单位拿不准之类） */
export type 项<T> = { 值: T | null; 把握: 把握; 原文: string | null; 页: number | null; 说明?: string };
export type 起算事件 = (typeof 阶段触发们)[number];
export type 金额候选 = { 值: number; 币: string | null; 原文: string; 页: number };
/** 值 = 只有一个候选时预填它；几个数对不上时是 null（默认不选中）。类型上没有「高」 */
export type 金额项 = { 值: number | null; 把握: "要核对" | "没认出"; 原文: string | null; 页: number | null; 说明?: string; 候选: 金额候选[] };
/** 把握只说名称、比例、起算、天数；金额的把握在 金额.把握 里 */
export type 合同阶段 = { 名称: string; 比例: number | null; 金额: 金额项 | null; 起算: 起算事件; 天数: number | null; 日种: "自然日" | "工作日" | null; 把握: "高" | "低"; 原文: string; 页: number };
/** 另有币 = 文件里还出现过认出那个以外的币种（不管写在哪儿） */
export type 合同认到 = { 总金额: 金额项; 币种: 项<string>; 合同号: 项<string>; 阶段: 合同阶段[]; 另有币?: true };
export type 合同页 = { 页: number; 行们: string[] };

const 空项 = <T>(): 项<T> => ({ 值: null, 把握: "没认出", 原文: null, 页: null });
const 空金额 = (): 金额项 => ({ 值: null, 把握: "没认出", 原文: null, 页: null, 候选: [] });
export const 空认到 = (): 合同认到 => ({ 总金额: 空金额(), 币种: 空项(), 合同号: 空项(), 阶段: [] });

/** 写入那一步提交金额的样子。服务端用它认「没确认」：没有 已确认: true 一律回 null，不许写库 */
export type 人工确认金额 = { 值: number; 已确认: true };
export function 确认过的金额(x: unknown): number | null {
  const v = x as Partial<人工确认金额> | null | undefined;
  return v?.已确认 === true && typeof v.值 === "number" && Number.isFinite(v.值) && v.值 > 0 ? v.值 : null;
}

// ---------------------------------------------------------------- 把各页的行接成一篇（条款会跨行、跨页）

const 句末 = /[。;.!?]$/;
const 没说完 = /(作为|即|为|的|,|、|支付|付|:)$/;
const 新条款 = /^(\d{1,2}[.、)](?!\d)|\([一二三四五六七八九十\d]{1,2}\)|[一二三四五六七八九十]+、|第.{1,3}[条期笔次]|定金|订金|预付|首付|首款|进度款|发货款|到货款|验收款|尾款|余款|质保金|合同|附件|总|币|违约|逾期|增值税|单价|履约|交货|甲方|乙方|如|deposit|balance|retention|warranty|total|contract|payment|advance|final|penalty|currency|unit)/i;

/** 正文总字数上限：20 页合同到不了，挡的是故意造的文件 */
const 字数上限 = 200_000;

type 篇 = { 文: string; 页of: (位: number) => number };
function 接成篇(页们: 合同页[]): 篇 {
  let 文 = "";
  const 起点: { 位: number; 页: number }[] = [];
  let 上 = "";
  for (const p of 页们) {
    for (const 原 of p.行们) {
      // 连续空白收成一个、超长数字串换掉（匹配耗时按长度平方涨）；「120, 000」这种拆开的千分位接回去
      const 行 = 换部首(原).normalize("NFKC").replace(/\s+/g, " ").replace(/\d{41,}/g, "#").replace(/(?<=[\u4e00-\u9fff]) (?=[\u4e00-\u9fff])/g, "")
        .replace(/(?<!\d)(\d{1,3}) ?, ?(?=\d{3}(?![\d年]))/g, "$1,").replace(连着的空符号, "").trim();
      if (!行 || (空符行.test(行) && 空符行.test(上))) continue;
      if (文.length >= 字数上限) break;
      if (上) 文 += 句末.test(上) || (新条款.test(行) && (!没说完.test(上) || (/\d/.test(上) && /\d/.test(行)))) ? "\n" : /[\u4e00-\u9fff]$/.test(上) || /^[\u4e00-\u9fff]/.test(行) ? "" : " ";
      起点.push({ 位: 文.length, 页: p.页 });
      文 += 行;
      上 = 行;
    }
  }
  return { 文, 页of: (位) => {
    let 低 = 0, 高 = 起点.length;
    while (低 < 高) { const 中 = (低 + 高) >> 1; if (起点[中].位 > 位) 高 = 中; else 低 = 中 + 1; }
    return 起点[低 - 1]?.页 ?? 页们[0]?.页 ?? 1;
  } };
}

/** 这个位置所在的那一句（给人看的原文） */
function 那一句(文: string, 位: number, 长 = 0): string {
  const 断 = /[。;\n]/;
  let a = 位, b = 位 + 长;
  // 两头都有界：逗号连着的长文一个句号没有，也不会按平方变慢
  while (a > 0 && 位 - a < 160 && !断.test(文[a - 1])) a--;
  while (b < 文.length && b - 位 - 长 < 160 && !断.test(文[b])) b++;
  if (b - a > 120) a = Math.max(a, 位 - 40);
  return 文.slice(a, Math.min(b, a + 120)).trim();
}

// ---------------------------------------------------------------- 钱和币种

const 中文币: Record<string, string> = { 人民币: "CNY", 美元: "USD", 美金: "USD", 港币: "HKD", 港元: "HKD", 欧元: "EUR", 英镑: "GBP", 日元: "JPY", 新加坡元: "SGD", 新加元: "SGD", 澳元: "AUD", 加元: "CAD", 瑞士法郎: "CHF" };
const 代码 = "CNY|USD|EUR|GBP|JPY|HKD|AUD|CAD|SGD|CHF|NZD|KRW|RUB|AED|SAR|INR|THB|MYR|IDR|VND|BRL|MXN|TWD";
const 币词 = `US\\$|HK\\$|€|£|¥|\\$|(?<![A-Za-z])(?:RMB|${代码})(?![A-Za-z])|${Object.keys(中文币).join("|")}`;
/** 后面紧接着又一个币种符号的那个（中间没有数）：取字时先压掉，长串空符号不拖慢匹配 */
const 连着的空符号 = new RegExp(`(?:${币词})(?: ?:)? ?(?=(?:${币词}))`, "gi");
const 空符行 = new RegExp(`^(?:${币词})(?: ?:)?$`, "i");
/** 光一个 ¥ / $ 不算写明币种 */
const 成币 = (t: string | undefined): string | null => {
  if (!t || t === "¥" || t === "$") return null;
  const 号: Record<string, string> = { "US$": "USD", "HK$": "HKD", "€": "EUR", "£": "GBP", RMB: "CNY" };
  return 中文币[t] ?? 号[t.toUpperCase()] ?? t.toUpperCase();
};
// 空白只能有一种吃法：写成 \s*:?\s* 时一列空的币种符号会成倍回溯，卡住整个进程
const 钱串 = `(?<前>(?:(?:${币词})(?:\\s*:)?\\s*)*)(?<数>(?:\\d{1,3}(?:(?:[ \\n]?,[ \\n]?\\d{3}(?!\\d))|、\\d{3}(?=[、,.元圆]))+|\\d+)(?:\\.\\d+|[ \\n]?\\.[ \\n]?\\d{1,2}(?=[ ]?[元圆]))?)\\s*(?<位>百万|千万|仟|千(?![克米瓦伏])|万|亿|million|thousand)?\\s*(?<后>[元圆]整?(?:人民币)?|${币词})?`;
/** 数后面跟着这些就不是钱 */
const 不是钱 = /^\s*(?:[%\d年月日天台套件个只项批种吨米次]|kg|days?\b|working|pcs|sets?\b|units?\b|months?\b|years?\b|[.,]\d|\s*,\s*0\d)/i;
/** 数后面是认不出的字符又接着数：只读到了半个数（¥120:000、¥1□0,000） */
const 断尾 = /^ ?(?:[□■�?|_] ?[\d,]|[;:'"·`’•.、]{1,2} ?\d{3}|,[A-Za-z]|0[\d,])/;
/** 数和「元」之间夹着认不出的字（「120厂元」多半是「万」认错） */
const 夹字 = /^ ?[^\s\d元圆整万亿千仟百美港,.;:。()、\]%\/]元/;
const 位值: Record<string, number> = { 仟: 1e3, 千: 1e3, 万: 1e4, 百万: 1e6, 千万: 1e7, 亿: 1e8, million: 1e6, thousand: 1e3 };

// ---------------------------------------------------------------- 写在数外面的单位（标签括号里、表头）

/** 稳 = 写得清楚，可以照它换算给高 */
type 单位 = { 倍: number; 稳: boolean };
const 单位词 = "百万|千万|仟|千|万|亿";
/** 标签后那对括号里的内容 → 单位；不是在说单位回 null */
function 括号单位(内: string): 单位 | null {
  if (/大写|[壹贰叁肆伍陆柒捌玖]/.test(内)) return null;
  const 剩 = 内.replace(new RegExp(`单位|金额|价款|含增值税|不含税|含税|${币词}|[\\s:,/]`, "gi"), "");
  const 净 = new RegExp(`^(${单位词})?元?$`).exec(剩);
  if (净 && (净[1] || 剩 === "元")) return { 倍: 净[1] ? 位值[净[1]] : 1, 稳: true };
  const 混 = new RegExp(`(${单位词})\\s*(?:美?元|美金)|单位[^万千亿]*(${单位词})`).exec(内) ?? new RegExp(`^\\s*(${单位词})`).exec(剩);
  return 混 ? { 倍: 位值[混[1] ?? 混[2]], 稳: false } : null;
}
/** 表头写的「单位：万元」「金额(万元)」：管不管得到某个数说不准，用它换算一律给低 */
const 表头单位式 = new RegExp(`(?:单位\\s*:?\\s*(?:为\\s*)?|(?:金额|价款|总价|单价|价格|合计|小计)\\s*\\()\\s*(?:人民币|美元|港币|欧元)?\\s*(${单位词})\\s*(?:美?元)`);
const 表头单位 = (文: string): number => 位值[表头单位式.exec(文)?.[1] ?? ""] ?? 1;
/** 写了倍数、原数又不到这个数才乘：十万以上多半本来就是元（「万元」栏里按元填） */
const 换算上限 = 100_000;
const 换算 = (原: number, 倍: number): number => (倍 > 1 && 原 < 换算上限 ? Math.round(原 * 倍 * 100) / 100 : 原);

/** 带单位 = 数后面自己写了万 / 元等；成组 = 带千分位或两位小数；三位小数 = 分不清是小数点还是千分位；长 不含尾部空格 */
type 钱 = { 值: number; 币: string | null; 有单位: boolean; 带单位: boolean; 带倍数: boolean; 成组: boolean; 三位小数: boolean; 长: number };
function 成钱(m: RegExpExecArray | RegExpMatchArray, 后文: string): 钱 | null {
  const g = m.groups!;
  if (不是钱.test(后文) || (!g.位 && !g.后 && (断尾.test(后文) || 夹字.test(后文)))) return null;
  const 数 = g.数.replace(/[,、\s]/g, "");
  const 原 = Number(数);
  const 倍 = 位值[(g.位 ?? "").toLowerCase()] ?? 1;
  const 值 = 换算(原, 倍);
  if (!(值 > 0)) return null;
  const 前币 = (g.前.match(new RegExp(币词, "gi")) ?? []).map(成币).find(Boolean) ?? null;
  const 后币 = g.后 ? 成币(g.后.replace(/^[元圆]整?/, "") || undefined) : null;
  return {
    值, 币: 前币 ?? 后币, 有单位: !!(g.前 || g.位 || g.后), 带单位: !!(g.位 || /^[元圆]/.test(g.后 ?? "")), 带倍数: !!g.位,
    成组: /[,、]\s?\d{3}|\.\s?\d{2}$/.test(g.数), 三位小数: !g.位 && /\.\d{3}$/.test(数), 长: m[0].trimEnd().length,
  };
}
const 读钱 = (s: string): 钱 | null => {
  const m = new RegExp(`^${钱串}`, "i").exec(s);
  return m ? 成钱(m, s.slice(m[0].length)) : null;
};

const 大写串 = /^(?:人民币\s*)?[零〇壹贰叁肆伍陆柒捌玖拾佰仟万萬亿億圆元园角分整正]{2,}/;
function 读大写(s: string): { 值: number; 币: string | null; 长: number } | null {
  const m = 大写串.exec(s);
  const 值 = m ? 大写成数(m[0]) : null;
  return m && 值 !== null ? { 值, 币: m[0].startsWith("人民币") ? "CNY" : null, 长: m[0].length } : null;
}

/** 紧跟在数后面的「（万元）」 */
const 后括单位 = /^ ?[([] ?(?:单位 ?:? ?)?(?:人民币)? ?(百万|千万|仟|千|万|亿) ?(?:美?元|美金)? ?[)\]]/;

/** 一段话里写到「元」的大写金额（中间隔着什么字都算）；碰到别的款项就停 */
function 大写值们(窗: string): { 值: number; 币: string | null; 止: number }[] {
  const 段文 = 窗.split(/[。;]|定金|订金|预付|首付|首款|进度款|尾款|余款|质保金|保证金|违约/)[0];
  return [...段文.matchAll(/(?:人民币 ?)?[零〇壹贰叁肆伍陆柒捌玖拾佰仟万萬亿億圆元角分整正]{3,}/g)].flatMap((m) => {
    const 值 = /[壹贰叁肆伍陆柒捌玖]/.test(m[0]) && /[元圆]/.test(m[0]) ? 大写成数(m[0]) : null;
    return 值 === null ? [] : [{ 值, 币: m[0].startsWith("人民币") ? "CNY" : null, 止: m.index + m[0].length }];
  });
}

type 额提 = { 值: number; 币: string | null; 位: number; 长: number };
/** 去掉重复的数；只剩一个才预填，几个都列出来不替人选 */
function 成金额(篇: 篇, 提们: 额提[], 说明?: string): 金额项 {
  const 见 = new Map<number, 额提>();
  for (const x of 提们) if (!见.has(x.值)) 见.set(x.值, x);
  const 候选 = [...见.values()].map((x) => ({ 值: x.值, 币: x.币, 原文: 那一句(篇.文, x.位, x.长), 页: 篇.页of(x.位) }));
  if (!候选.length) return 空金额();
  if (候选.length > 1) return { 值: null, 把握: "要核对", 原文: null, 页: null, 说明: 说明 ?? "合同里有几个像总价的数，请对着原文挑一个", 候选 };
  return { 值: 候选[0].值, 把握: "要核对", 原文: 候选[0].原文, 页: 候选[0].页, ...(说明 ? { 说明 } : {}), 候选 };
}

// ---------------------------------------------------------------- 总金额

const 总标 = /价税总计|含税总价|含税金额|含税价|含税(?=为)|(?:优惠|折扣)后(?:合同)?(?:总价|总额|金额|合计|价)|成交价|合同价格|合同总造价|总造价|总计|共计|amount\s+due|合同总价款|合同总价|合同总金额|合同总额|合同价款总额|合同价款|合同金额|总金额|总价款|总价|总额|价税合计|合同价|合计金额|合计|(?:grand\s+)?total\s+(?:contract\s+)?(?:price|amount|value)|contract\s+(?:price|value|amount|total)|grand\s+total|\btotal\b/gi;
const 别的钱 = /(违约金|赔偿|罚款|单价|预付款?|定金|订金|首付款?|首款|尾款|余款|质保金|保证金|税额|税金|折扣(?!后)|优惠(?!后)|运费|首期|本期|每月|每台|每套|每年|penalty|deposit|unit)[^。;\n,]{0,4}$/i;
/** 标签和数之间只许出现这些 */
const 间 = /^(?:\s+|[:=]|为|是|计|共|即|\([^()\d]{0,24}\)|含税|不含税|含增值税|价款?|金额|大写|小写|is\b|of\b|shall\s+be\b|amounts?\s+to\b|in\s+words\b|人民币(?=\()|(?:CIF|FOB|CFR|CNF|EXW|DAP|DDP)\b[^:\d\n]{0,30})/i;

/** 跟在数后面：这是单价 / 每期的价，不是总价 */
const 单位价 = /^\s*\(?\s*(?:每(?:台|套|件|个|月|年|季|吨|米|天|次)|\/ ?(?:台|套|件|个|月|年|季|吨|天)|per\b)|^\s*\(\d+(?:\.\d+)?%\)\s*作为/i;
type 总候选 = 额提 & { 级: number; 不含税: boolean; 说明?: string };
function 总候选们(文: string, 表倍 = 1): 总候选[] {
  const 出: 总候选[] = [];
  for (const m of 文.matchAll(总标)) {
    const 前文 = 文.slice(Math.max(0, m.index - 10), m.index);
    // 「单价 总价」并排的表头不算「单价的…」
    if (别的钱.test(m[0].startsWith("总") ? 前文.replace(/单价(?:\([^()]{0,6}\))? ?$/, "") : 前文)) continue;
    let i = m.index + m[0].length;
    let 括: 单位 | null = null;
    let 括币: string | null = null;
    for (let g = 间.exec(文.slice(i)); g; g = 间.exec(文.slice(i))) {
      i += g[0].length;
      if (g[0][0] !== "(") continue;
      const 内 = g[0].slice(1, -1);
      括 = 括号单位(内) ?? 括;
      括币 ??= 成币(new RegExp(币词, "i").exec(内)?.[0]);
    }
    const 间话 = 文.slice(m.index, i);
    const 不含税 = /不含税|excl/i.test(前文.slice(-5) + 间话);
    const 级 = /合同|contract/i.test(m[0]) ? 3 : /合计|^total$/i.test(m[0]) ? 1 : 2;
    const 大 = 读大写(文.slice(i));
    let 钱位 = i;
    if (大) 钱位 = i + 大.长 + /^(?:\s|整|正|[,;(:=]|小写|即)*/.exec(文.slice(i + 大.长))![0].length;
    // 「总价」下面先写数量再写钱：跳过数量
    钱位 += /^(?:\d{1,3} ?[台套件个]?\s+(?=[¥$€£]|人民币|[A-Z]{3}|\d{1,3},\d{3}))?/.exec(文.slice(钱位))![0].length;
    let 小 = 读钱(文.slice(钱位));
    if (小 && !小.有单位 && 小.值 < 100 && !(括 && 括.倍 > 1) && 表倍 === 1) 小 = null;
    if (!小 && !大) continue;
    let 大值 = 大?.值 ?? null;
    let 大币 = 大?.币 ?? null;
    let 末 = 小 ? 钱位 + 小.长 : i + 大!.长;
    if (小 && !大) {
      // 小写在前、大写在后
      const 后 = /^[^。;\n]{0,8}?大写[):\s]*/.exec(文.slice(末));
      const d = 后 ? 读大写(文.slice(末 + 后[0].length)) : null;
      if (d) { 大值 = d.值; 大币 = d.币; 末 += 后![0].length + d.长; }
    }
    // 数自己没写单位：按标签括号里的、紧跟着的括号、再按表头的换算
    let 单位说明: string | undefined;
    let 小值 = 小?.值 ?? null;
    if (小 && !小.带单位) {
      const 后括 = 后括单位.exec(文.slice(钱位 + 小.长));
      if (括) {
        小值 = 换算(小.值, 括.倍);
        if (!括.稳) 单位说明 = "标签里的单位写法拿不准，请核对金额单位";
      } else if (后括) {
        小值 = 换算(小.值, 位值[后括[1]]);
      } else if (表倍 > 1 && 大值 !== 小.值) {
        const 换 = Math.round(小.值 * 表倍 * 100) / 100;
        if (大值 !== 换) 单位说明 = "文中另写了金额单位（如「单位：万元」），请核对这个数的单位";
        小值 = 大值 === 换 ? 换 : 换算(小.值, 表倍);
      }
    } else if (小 && !小.带倍数 && 括 && 括.倍 > 1) {
      单位说明 = "标签写的单位和数后面的「元」对不上，请核对";
    }
    if (小?.三位小数 && 小值 === 小.值) 小 = 小值 = null;
    if (!小 && !大) continue;
    if (小 && 单位价.test(文.slice(钱位 + 小.长, 钱位 + 小.长 + 24))) continue;
    const 对不上 = 小值 !== null && 大值 !== null && Math.abs(大值 - 小值) > 0.001;
    const 话 = 对不上 ? 大小写话 : 单位说明 ?? (小 ? undefined : "只认到大写金额，请对着原文核");
    const 加 = (值: number, 币: string | null, 止: number, 说明 = 话) => 出.push({ 值, 币, 位: m.index, 长: 止 - m.index, 级, 不含税, 说明 });
    const 币 = 小?.币 ?? 大币 ?? 括币;
    加(小值 ?? 大!.值, 币, 末);
    if (对不上) 加(大值!, 大币 ?? 币, 末);
    // 后面任何地方写的大写金额
    for (const d of 大写值们(文.slice(末, 末 + 80))) {
      const 异 = Math.abs(d.值 - (小值 ?? 大!.值)) > 0.001;
      加(d.值, d.币 ?? 币, 末 + d.止, 异 ? 大小写话 : 话);
    }
    // 表格：标签下面紧挨着几个钱（单价、总价两列），都列出来
    for (let k = 0, p = 末; 小 && k < 4; k++) {
      const 隔 = /^(?:[\s,、]+|(?=[¥$€£]|人民币))/.exec(文.slice(p));
      if (!隔) break;
      const 次 = 读钱(文.slice(p + 隔[0].length));
      if (!次 || !(次.有单位 || 次.成组)) break;
      p += 隔[0].length + 次.长;
      加(次.带单位 ? 次.值 : 换算(次.值, 括?.倍 ?? 表倍), 次.币 ?? 币, p);
    }
  }
  return 出;
}

const 大小写话 = "大写和小写金额对不上，请对着原文核";

/** 长得像币种、其实不是：「CAD 图纸」「增加元器件」 */
const 假币 = /CAD(?= ?(?:图|设计|软件|制图|文件|格式|drawings?\b|files?\b))|(?<=[增追附添叠])加元|加元(?=[器件素])/gi;

function 认总额和币(篇: 篇): { 总金额: 金额项; 币种: 项<string>; 另有币?: true } {
  const 们 = 总候选们(篇.文, 表头单位(篇.文)).sort((a, b) => Number(a.不含税) - Number(b.不含税) || b.级 - a.级 || a.位 - b.位);
  const 总金额 = 成金额(篇, 们, 们.find((x) => x.说明 === 大小写话)?.说明 ?? 们.find((x) => x.说明)?.说明);
  const 项of = <T>(值: T, 把: 把握, 位: number, 长: number): 项<T> => ({ 值, 把握: 把, 原文: 那一句(篇.文, 位, 长), 页: 篇.页of(位) });

  // 币种：总额旁边写的；没有再看有没有专门说币种的话。都没有就是没认出，不默认人民币
  const 说 = [...篇.文.matchAll(new RegExp(`(?:结算币种|计价币种|币种|货币|currency)\\s*(?:(?:为|是|is\\b|:)\\s*)?(?<a>${币词})|以\\s*(?<b>${币词})\\s*(?:结算|支付|计价)`, "gi"))]
    .map((m) => ({ 币: 成币(m.groups!.a ?? m.groups!.b), 位: m.index, 长: m[0].length }));
  const 币们 = [...们.filter((x) => x.币), ...说.filter((x) => x.币)] as { 币: string; 位: number; 长: number }[];
  const 币 = 币们[0];
  // 全文出现过的币种：光一个 $ 只当它和美元是一回事；¥ 和「元」只在认出的不是人民币、又写了「折合」时算
  const 另有 = !!币 && ([...篇.文.replace(假币, "").matchAll(new RegExp(币词, "gi"))].some(([t]) => (t === "$" ? 币.币 !== "USD" : (成币(t) ?? 币.币) !== 币.币))
    || (币.币 !== "CNY" && /折合[^。;\n]{0,12}?(?:¥|\d ?[万亿]?元)/.test(篇.文)));
  return { 总金额, 币种: 币 ? 项of(币.币, new Set(币们.map((x) => x.币)).size > 1 ? "低" : "高", 币.位, 币.长) : 空项<string>(), ...(另有 ? { 另有币: true as const } : {}) };
}

// ---------------------------------------------------------------- 合同号

function 认合同号(篇: 篇): 项<string> {
  const 们 = [...篇.文.matchAll(/(?:(?:合同|协议)\s*(?:编号|号码|号)|contract\s*(?:no\.?|number|#))\s*(?:[:#]\s*)?([A-Za-z0-9][A-Za-z0-9\-_/.]{2,39})/gi)]
    .map((m) => ({ 号: m[1].replace(/[.\-_/]+$/, ""), 位: m.index, 长: m[0].length }))
    .filter((x) => /\d/.test(x.号));
  if (!们.length) return 空项();
  return { 值: 们[0].号, 把握: new Set(们.map((x) => x.号)).size > 1 ? "低" : "高", 原文: 那一句(篇.文, 们[0].位, 们[0].长), 页: 篇.页of(们[0].位) };
}

// ---------------------------------------------------------------- 付款阶段

const 阶段名: [RegExp, string][] = [
  [/定金|订金|deposit|down\s*payment/i, "定金"], [/预付(?:款)?|advance\s*payment/i, "预付款"], [/首付(?:款)?|首款/, "首付款"],
  [/进度款/, "进度款"], [/发货款/, "发货款"], [/到货款/, "到货款"], [/验收款/, "验收款"], [/尾款|余款|balance|final\s*payment/i, "尾款"],
  [/质量?保证金|质保金|retention|warranty/i, "质保金"], [/第[一二三四五1-5](?:期|笔|次)(?:款)?/, ""],
];
function 找名(s: string): string | null {
  let 好: { 位: number; 名: string } | null = null;
  for (const [式, 名] of 阶段名) {
    const m = 式.exec(s);
    if (m && (!好 || m.index < 好.位)) 好 = { 位: m.index, 名: 名 || m[0] };
  }
  return 好?.名 ?? null;
}
const 事件式: [起算事件, RegExp][] = [
  ["签约", /合同(?:签订|签署|签字|生效)|签订(?:本)?合同|签约|签字盖章|sign(?:ing|ature|ed)|effective\s+date/i],
  ["发货", /发货(?!款)|发运|出货|装运|出厂前|shipment|shipping|b\/l|bill\s+of\s+lading|before\s+delivery/i],
  ["验收", /验收(?!款)|acceptance/i],
  ["开票", /发票|开票|invoice/i],
  ["指定日期", /\d{4}\s*[年\-/.]\s*\d{1,2}\s*[月\-/.]\s*\d{1,2}/],
];
function 找事件(s: string): { 起算: 起算事件; 稳: boolean } | null {
  if (/质保期(?:届?满|结束)|满.{0,4}(?:年|个月)|warranty\s+period/i.test(s)) return { 起算: "其他", 稳: false };
  const 中 = 事件式.map(([名, 式]) => ({ 名, 位: s.search(式) })).filter((x) => x.位 >= 0).sort((a, b) => a.位 - b.位);
  return 中.length ? { 起算: 中[0].名, 稳: 中.length === 1 } : null;
}
function 中文数(s: string): number | null {
  if (/^\d+$/.test(s)) return Number(s);
  const 个 = "零一二三四五六七八九";
  const m = /^([一二三四五六七八九]?)(十?)([一二三四五六七八九]?)$/.exec(s);
  if (!m || !s) return null;
  return m[2] ? (m[1] ? 个.indexOf(m[1]) : 1) * 10 + (m[3] ? 个.indexOf(m[3]) : 0) : m[1] && !m[3] ? 个.indexOf(m[1]) : null;
}
/** 「下一个工作日」「顺延一个工作日」里的「一」不是天数 */
const 天数式 = /(?<![月\d])(?!(?<=[下次]|顺延|推迟)一)(\d{1,3}|[一二三四五六七八九十]{1,3})\s*(?:个\s*)?((?:银行|法定)?工作日|日历天|自然日|日|天|(?:working\s+|business\s+|calendar\s+)?days?)/i;
/** 紧跟在天数后面的括号：「5日（工作日）内」「30天内（以工作日计）」「30 days (business days)」 */
const 后注工作日 = /^\s*内?\s*[(（]\s*(?:以\s*)?(?:(?:银行|法定)?工作日(?:计算?)?\s*[)），,]|(?:business|working)[\s-]*days?\s*[)）])/i;
/** 天数和是哪种天。哪种天只看紧挨着数字的写法，不猜整句的意思；整句（句）里还有说法打架的词，稳 = false，留给人核对 */
function 找天数(s: string, 句: string): { 天数: number; 日种: "自然日" | "工作日"; 稳: boolean } | null {
  const m = 天数式.exec(s);
  const 天数 = m ? 中文数(m[1]) : null;
  if (!m || 天数 === null) return null;
  const 工 = /工作日|working|business/i.test(m[2]) || /(?<![非下次一个])工作日\s*$/.test(s.slice(0, m.index)) || 后注工作日.test(s.slice(m.index + m[0].length));
  const 打架 = 工 ? /节假日|周末|顺延|自然日|日历[天日]|calendar|holiday|weekend/i : /工作日|假日|休息日|双休|周末|顺延|(?:working|business)[\s-]*day|holiday|weekend/i;
  return { 天数, 日种: 工 ? "工作日" : "自然日", 稳: !打架.test(句) };
}

/** 「于5个工作日内付清」这种没带钱的半句，说的是前一段 */
const 前段尾 = /(?:付清|付讫|支付完毕)\s*$/;

const 比例式 = /(\d+(?:\.\d+)?)\s*(?:%|percent)|百分之([零一二三四五六七八九十]{1,3}|百)/gi;
const 不是阶段 = /违约|逾期|赔偿|滞纳|罚|税率|增值税|税点|折扣|优惠|利率|利息|单价|汇率|履约保证金|投标保证金|penalt|liquidated|interest|\bvat\b|discount|unit\s+price/i;
const 罚则句 = /违约|逾期|延期|延误|赔偿|罚|penalt|liquidated|delay/i;
const 付话 = /支付|付款|付清|付至|应付|预付|首付|\bpa(?:y|id|yable|yment)\b/i;

type 片 = { s: string; 位: number };
function 切(文: string, 断: RegExp, 基 = 0): 片[] {
  const 出: 片[] = [];
  let 起 = 0;
  for (const m of 文.matchAll(断)) { 出.push({ s: 文.slice(起, m.index), 位: 基 + 起 }); 起 = m.index + m[0].length; }
  出.push({ s: 文.slice(起), 位: 基 + 起 });
  return 出.filter((x) => x.s.trim());
}

type 钱提 = { 比例: number | null; 金额: number | null; 起: number; 止: number; 钱?: 钱 };
/** 一小段里的比例；没有比例再看写了币种 / 单位的金额 */
function 钱提们(s: string, 表倍: number): 钱提[] {
  const 比 = [...s.matchAll(比例式)].map((m) => ({ 比例: m[1] ? Number(m[1]) : m[2] === "百" ? 100 : 中文数(m[2]), 金额: null, 起: m.index, 止: m.index + m[0].length }));
  if (比.length) return 比;
  for (const m of s.matchAll(new RegExp(钱串, "gi"))) {
    const 钱 = 成钱(m, s.slice(m.index + m[0].length));
    if (!钱?.有单位) continue;
    // 数自己没带单位：紧挨着的括号（「预付款（万元）：」「30（万元）」）优先，再按表头的
    const 括内 = /\(([^()]{0,24})\) ?:? ?$/.exec(s.slice(Math.max(0, m.index - 30), m.index))?.[1];
    const 近倍 = 括内 === undefined ? undefined : 括号单位(括内)?.倍;
    const 倍 = 钱.带单位 ? 1 : 近倍 ?? 位值[后括单位.exec(s.slice(m.index + 钱.长))?.[1] ?? ""] ?? 表倍;
    if (钱.三位小数 && 倍 === 1) continue;
    return [{ 比例: null, 金额: 换算(钱.值, 倍), 起: m.index, 止: m.index + m[0].length, 钱 }];
  }
  return [];
}

function 认阶段(篇: 篇, 总额们: number[]): 合同阶段[] {
  const 出: 合同阶段[] = [];
  const 定名: boolean[] = [];
  const 表倍 = 表头单位(篇.文);
  for (const 句 of 切(篇.文, /[。;\n]|(?<=[A-Za-z%)])\.(?=\s+[A-Z0-9])/g)) {
    const 片们 = 切(句.s, /,(?! ?\d{3}(?!\d))|\s+and\s+(?=\d)|(?<=[%款金])(?:和|及|与)/g, 句.位).map((p) => ({ ...p, 提: 钱提们(p.s, 表倍) }));
    let 前 = "";
    for (let i = 0; i < 片们.length; i++) {
      const p = 片们[i];
      // 前一段的尾巴不再带给后一段
      if (!p.提.length) { if (!(片们[i - 1]?.提.length && 前段尾.test(p.s) && !找名(p.s) && !找事件(p.s))) 前 += p.s + ","; continue; }
      // 「30%，即 90,000 元，签订后 5 日内」：中间那句只是把比例折成钱，隔过去看后面的
      const 隔 = p.提.some((t) => t.比例 !== null) && 片们[i + 1]?.提.every((t) => t.比例 === null) && /^\s*(?:即|合|计|折合)/.test(片们[i + 1].s) && 片们[i + 1].提.length ? 2 : 1;
      const 下 = 片们[i + 隔] && !片们[i + 隔].提.length && !(隔 === 2 && 片们.slice(i + 3).some((x) => x.提.length)) ? 片们[i + 隔].s : ""; // 隔过去后面还有另一笔款：说不准是谁的，留空
      for (const [k, 提] of p.提.entries()) {
        const 段文 = p.提.length > 1 ? p.s.slice(k ? p.提[k - 1].止 : 0, k === p.提.length - 1 ? undefined : 提.止) : p.s;
        const 名补 = /^\s*(?:作为|即|为|as\b)/i.test(下) ? 下 : "";
        const 名 = 找名(段文) ?? 找名(名补) ?? 找名(前);
        if (不是阶段.test(段文) || (!名 && 罚则句.test(句.s))) continue;
        if (!名 && (提.比例 === null || !付话.test(前 + 段文))) continue;
        // 「合同总价：X 元」那个数不是一个阶段
        if (提.比例 === null && 总候选们(段文).length && !名) continue;
        const 事 = 找事件(段文) ?? 找事件(前) ?? 找事件(下);
        let 金额: 金额项 | null = null;
        if (提.金额 !== null) {
          const 位 = p.位 + 提.起, 末 = p.位 + 提.起 + 提.钱!.长;
          const 大们 = 大写值们(篇.文.slice(末, 末 + 80).split("\n")[0]).map((d) => ({ 值: d.值, 币: d.币 ?? 提.钱!.币, 位, 长: 末 + d.止 - 位 }));
          金额 = 成金额(篇, [{ 值: 提.金额, 币: 提.钱!.币, 位, 长: 末 - 位 }, ...大们], 大们.some((d) => d.值 !== 提.金额) ? 大小写话 : undefined);
        }
        const 期 = 找天数(段文, 句.s) ?? 找天数(前, 句.s) ?? 找天数(下, 句.s);
        出.push({
          名称: 名 ?? `第${出.length + 1}笔`, 比例: 提.比例, 金额,
          // 只写金额的段没有单独的确认钮：天数写法两可时日种留空，带过去后要员工选了才能存
          起算: 事?.起算 ?? "其他", 天数: 期?.天数 ?? null, 日种: 期 && (期.稳 || 提.比例 !== null) ? 期.日种 : null,
          把握: 名 && 事?.稳 && 事.起算 !== "其他" && !(期 && !期.稳) ? "高" : "低",
          原文: 句.s.trim().slice(0, 120), 页: 篇.页of(p.位 + p.s.indexOf(段文) + Math.max(0, 段文.search(/\d|百分之/))),
        });
        定名.push(!!名);
      }
      前 = "";
    }
  }
  const 见过 = new Set<string>();
  const 们 = 出.filter((x) => { const k = [x.名称, x.比例, x.金额?.候选.map((c) => c.值), x.起算].join("|"); return 见过.has(k) ? false : (见过.add(k), true); }).slice(0, 8);
  if (!们.length) return 们;
  // 加起来对不上：整组都标低
  const 和 = (取: (x: 合同阶段) => number) => 们.reduce((s, x) => s + 取(x), 0);
  const 全比例 = 们.every((x) => x.比例 !== null), 全金额 = 们.every((x) => x.金额 !== null && x.金额.值 !== null);
  const 对得上 = 全比例 ? Math.abs(和((x) => x.比例!) - 100) < 0.01 : 全金额 ? !总额们.length || 总额们.some((v) => Math.abs(和((x) => x.金额!.值!) - v) < 0.01) : false;
  return 对得上 ? 们 : 们.map((x) => ({ ...x, 把握: "低" as const }));
}

export function 认合同(页们: 合同页[]): 合同认到 {
  const 篇 = 接成篇(页们);
  if (!篇.文) return 空认到();
  const 钱 = 认总额和币(篇);
  return { ...钱, 合同号: 认合同号(篇), 阶段: 认阶段(篇, 钱.总金额.候选.map((x) => x.值)) };
}
