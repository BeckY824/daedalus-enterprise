/**
 * 发票文字 → 字段（发票自动识别，E-1296 第 1 条）。纯函数，不碰库、不碰文件，浏览器 / 服务端都能引。
 *
 * 字段规则写成下面这张表（改版式、加规则只改表，不动函数）：每个字段一串正则，从上往下第一条命中的算数；
 * 文字先过 NFKC（全角冒号、￥、全角数字归一）再匹配。认不出的字段给 null，由财务手填，不猜。
 * 识别出来只是预填：金额、号码对不对由财务核对后自己点保存。
 */

/** 一块文字和它的位置（y 向下为正；OCR 的框、PDF 文字层的块都先转成这个） */
export type 文字块 = { text: string; x: number; y: number; h: number; /** 框宽；只有 OCR 的框给，PDF 文字层不给 */ w?: number };

export type 发票字段 = {
  发票号码: string | null;
  发票代码: string | null;
  /** 价税合计（小写），元，两位小数 */
  金额: number | null;
  /** ISO 币种代码（CNY / USD …）；认不出给 null */
  币种: string | null;
  /** YYYY-MM-DD */
  开票日期: string | null;
  购方名: string | null;
};

export const 空字段 = (): 发票字段 => ({ 发票号码: null, 发票代码: null, 金额: null, 币种: null, 开票日期: null, 购方名: null });

/** 文字块 → 一行一行的文字：y 相近的算一行，行内按 x 排，块之间隔一个空格 */
export function 成行(块们: 文字块[]): string[] {
  return 分行(块们).map((r) => r.map((b) => b.text.trim()).join(" "));
}

/** 同 成行，但留着每行里的块（认购方要用块的位置） */
export function 分行(块们: 文字块[]): 文字块[][] {
  const 好 = 块们.filter((b) => typeof b.text === "string" && b.text.trim() && Number.isFinite(b.x) && Number.isFinite(b.y));
  if (!好.length) return [];
  const 中高 = [...好.map((b) => (Number.isFinite(b.h) && b.h > 0 ? b.h : 10))].sort((a, b) => a - b)[Math.floor(好.length / 2)];
  const 排 = [...好].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const 行们: { cy: number; 块: 文字块[] }[] = [];
  for (const b of 排) {
    const cy = b.y + (b.h || 中高) / 2;
    const 末 = 行们.at(-1);
    if (末 && Math.abs(cy - 末.cy) <= 中高 * 0.6) {
      末.块.push(b);
      末.cy = (末.cy * (末.块.length - 1) + cy) / 末.块.length;
    } else 行们.push({ cy, 块: [b] });
  }
  return 行们.map((r) => r.块.sort((a, b) => a.x - b.x));
}

/** OCR 框（四个角点）→ 文字块。点可以是 [x,y] 或 {x,y}；认不出形状的丢掉 */
export function 框转块(项们: { poly?: unknown; text?: unknown }[]): 文字块[] {
  const 出: 文字块[] = [];
  for (const it of 项们) {
    if (typeof it.text !== "string" || !Array.isArray(it.poly)) continue;
    const 点们 = it.poly.map((p: unknown) => (Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]) } : { x: Number((p as { x?: unknown })?.x), y: Number((p as { y?: unknown })?.y) }));
    if (!点们.length || 点们.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    const xs = 点们.map((p) => p.x);
    const ys = 点们.map((p) => p.y);
    出.push({ text: it.text, x: Math.min(...xs), y: Math.min(...ys), h: Math.max(...ys) - Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) });
  }
  return 出;
}

// ---- 字段规则表 ----------------------------------------------------------------------------
const 币符 = "[¥$€£]";
const 负号 = "[-−–—]";
const 币码 = "USD|CNY|RMB|EUR|GBP|HKD|JPY";
/** 正规的数：106、106.00、1,106.00（千分位必须三位一组）。别的写法（106,00 / 1'000.00 / 1O6.00 / 1.000.00）认不全，值后面的检查会把它们挡掉 */
const 正数 = String.raw`(?<v>(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)`;
/** 数字部分：可选的负号（在币符前或后）、币码、数；值取命名组 v，负号落在 sg 组 */
const 数 = String.raw`(?:(?<sg1>${负号})\s*)?(?:\(\s*)?(?:${币符}\s*)?(?:(?:${币码})\s*)?(?:(?<sg2>${负号})\s*)?${正数}`;

type 文规则 = RegExp[];
/** 每条正则的值取命名组 v（没有 v 的取第 1 个捕获组） */
export const 字段规则: {
  发票号码: 文规则; 发票代码: 文规则; 金额: 文规则; 金额英: 文规则; 开票日期: 文规则; 购方名: 文规则;
} = {
  // 白名单：标签只认「发票号码 / 发票号」（前面紧邻不许是别的汉字：红冲、蓝字、数电、正数、原、对应…），值是完整 20 位或 8 位
  // 同一行、后面不再跟数字 / 连字符 / 下一行的续位。别的写法一律不取（不再有「No 12345678」和「全文唯一 20 位」兜底）
  发票号码: [
    /(?<![一-鿿][ \t]*)发\s*票\s*号(?:\s*码)?[ \t]*[:：]?[ \t]*(\d+)/g,
  ],
  // 数电票没有发票代码，认不出就空
  发票代码: [/(?<![一-鿿][ \t]*)发\s*票\s*代\s*码\s*[:：]?\s*(\d{12}|\d{10})(?!\d)/],
  // 价税合计（小写）：先认「价税合计 … (小写) ¥x」，再认「(小写) ¥x」；没有这类标签就给 null（不猜全页最大的 ¥：钱宁可空着让财务填）
  // 命中了但分不清（负数、数后面还跟数字 / 点 / 百分号、一行多个 ¥、值在下一行又不像金额）一律给 null，不再试别的规则
  金额: [
    new RegExp(String.raw`价\s*税\s*合\s*计[^\n]*?[(（]\s*小\s*写\s*[)）][ \t]*[:：]?[ \t]*(?:\n[ \t]*)?${数}`),
    new RegExp(String.raw`[(（]\s*小\s*写\s*[)）][ \t]*[:：]?[ \t]*(?:\n[ \t]*)?${数}`),
    new RegExp(String.raw`价\s*税\s*合\s*计(?<g>[^\n¥$€£]*)${币符}\s*(?<sg2>${负号})?\s*${正数}`),
  ],
  // 英文发票：先认 Grand Total / Total Amount / Amount Due / Invoice Total / Total Due 后面带两位小数的数（不认光写 Total 的明细行）；
  // Previous / Subtotal 开头的不算；几处总计不一致就给 null
  金额英: [
    new RegExp(String.raw`(?<lab>Grand\s+Total|Total\s+Amount(?:\s+Due)?|Total\s+Due|Amount\s+Due|Invoice\s+Total)\s*(?:\([A-Z]{3}\))?\s*[:：]?\s*(?<sg1>${负号})?\s*(?:(?:${币码}|${币符})\s*)?(?<sg2>${负号})?\s*(?<v>(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})`, "gi"),
  ],
  开票日期: [
    /开\s*票\s*日\s*期\s*[:：]?\s*(\d{4}\s*[年\-/.]\s*\d{1,2}\s*[月\-/.]\s*\d{1,2})/,
    /(?<!\d)(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2})\s*日/,
    // 英文发票：Invoice Date / Date: March 8, 2023 | 8 Mar 2023 | 2023-03-08（Due Date 不算）
    /(?<!Due\s)(?<![A-Za-z])Date\s*[:：]?\s*([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/i,
  ],
  // 购方名：「名称：值」；货物名称、项目名称、服务名称、收款单位名称不算。谁是购方看位置（认字段里的 认购方），不取第一个
  购方名: [
    /(?<![务物目位])名\s*称\s*[:：]\s*([^\n]+?)(?=\s+名\s*称\s*[:：]|\s+销(?:\s|$)|\s+[购买销售方信息](?=\s|$)|\s+销\s*售\s*方|\s+购\s*买\s*方|\s+开\s*票\s*日\s*期|\s+发\s*票\s*(?:号\s*码|代\s*码)|\s+统一社会信用代码|\s+纳税人识别号|\s+地\s*址|\s+开户行|\s+电\s*话|\s+(?:税\s*额|金\s*额|税\s*率|征\s*收\s*率|数\s*量|单\s*价|单\s*位|规\s*格\s*型\s*号|项\s*目\s*名\s*称|合\s*计)(?:\s|$)|\s*\n|$)/g,
  ],
};

const 英文号码 = /(?<![A-Za-z])Invoice[ \t]*(?:No\.?|Number|#)[ \t]*[:：]?[ \t]*(?=[A-Z0-9\-\/]*\d)([A-Z0-9][A-Z0-9\-\/]{2,29})(?![A-Z0-9])/gi;
const 像日期 = /^\d{1,4}[-\/.]\d{1,2}[-\/.]\d{1,4}$/;

/** 文里所有认得的发票号码（按出现顺序：先中文标签、再英文标签）。分不清的那一处不算，不影响别处 */
const 认号们 = (文: string, 只中文 = false): string[] => 认号处(文, 只中文).map((x) => x.值);
/** 同 认号们，带上标签在文里的位置 */
function 认号处(文: string, 只中文 = false): { 值: string; 位: number }[] {
  const 出: { 值: string; 位: number }[] = [];
  for (const m of 文.matchAll(new RegExp(字段规则.发票号码[0].source, "g"))) {
    const 值 = m[1];
    if (值.length !== 20 && 值.length !== 8) continue;
    const 后 = 文.slice(m.index + m[0].length);
    // 后面还跟数字 / 字母 / 连字符 / 隔空格的数 / 下一行开头的数：像是被拆开的长号，不取
    if (/^(?:[A-Za-z]|[ \t]*[-‐‑–—−][ \t]*\d|[ \t]+\d|[ \t]*\n[ \t]*\d)/.test(后)) continue;
    出.push({ 值, 位: m.index });
  }
  if (只中文) return 出;
  for (const m of 文.matchAll(英文号码)) {
    if (像日期.test(m[1])) continue;
    出.push({ 值: m[1], 位: m.index });
  }
  return 出;
}

/**
 * 要取的这个号前面，还有没有别的「发票号码」标签、它的值不是这个号（位数不对、缺了、认成字母、是另一个号）。
 * 有就说明取到的可能是另一张票的号（左右两票：左票只认出 19 位，右票的号在后面），整格留空（T-0396）。标签前面有没有汉字都算（标题碎字会排到标签前面）。
 * 不算可疑的：
 *   - 值就是这个号：连写、被空格拆成几段、在标签下一行，都算同一个；看到它就不再往后看（后面备注里的不影响）
 *   - 「红冲蓝字数电发票号码」这类紧贴着写明是别的票的
 *   - 中英文并排的标签（发票号码 Invoice No: …）；没有冒号、后面接着汉字的句子（请核对发票号码后…）
 */
function 前面有可疑号(文: string, 号: string, 止: number): boolean {
  for (const m of 文.matchAll(/发\s*票\s*号(?:\s*码)?[ \t]*([:：]?)[ \t]*/g)) {
    if (m.index >= 止) return false;
    const 后 = 文.slice(m.index + m[0].length);
    if (/^(?:\n[ \t]*)?(\d+(?:[ \t]+\d+)*)/.exec(后)?.[1].replace(/[ \t]/g, "") === 号) return false;
    // 只看标签前 12 个字：对整段往回找，长 PDF 文字会反复回溯卡住服务
    if (别的票字样.test(/[一-鿿]*$/.exec(文.slice(Math.max(0, m.index - 12), m.index))![0])) continue;
    if (/^\s*[/(]?\s*Invoice/i.test(后)) continue;
    if (m[1] || /^(?:$|\n|[^一-鿿\n]{0,3}[\dA-Za-z]|发\s*票\s*号)/.test(后)) return true;
  }
  return false;
}

/** 发票号码：先按行认，没有再按框的位置认；认出来的号前面有可疑的标签就留空（两条路都查，留空后不会被另一条捡回来） */
function 号码(文: string, 块们?: 文字块[]): string | null {
  const 首 = 认号处(文)[0];
  const 值 = 首?.值 ?? (块们?.length ? 位置认号(块们) : null);
  return 值 === null || 前面有可疑号(文, 值, 首?.位 ?? Infinity) ? null : 值;
}

/**
 * 号码左边（同一排的框拼起来看）有这些字样：说的是别的票（红冲、对应的原票…），不取。
 * 不收「数电」：它是正常票种名（标题就可能是「数电发票（普通发票）」），收了会把本票的号挡掉；「被红冲蓝字数电票号码」这类靠 被 / 红 / 蓝 已经挡住
 */
const 别的票字样 = /[原红蓝冲负被]|对应|正数|关联|作废|退货/;
/** 购销方和明细表头的字样：本票的号码在票头，一定在这些的上面；备注栏在这些的下面 */
const 票头以下 = /名\s*称\s*:|项\s*目\s*名\s*称|统一社会信用代码|纳税人识别号/;
/**
 * 数电票图片专用（T-0396 真票版式）：大标题被监制章压住会断成碎字，和右边的「发票号码：」排成一行，按行看标签前面有汉字，不取。
 * 这里改看框的位置，宁可留空也不填可能错的号，全满足才取：
 *   - 「价税合计」只有一处、在框的开头（两处 = 两张票，或备注里也写了）
 *   - 它上面每个带「发票号」的框都合格，有一个不合格就整张留空（不改填剩下的那个）；合格的都是同一个号
 *   - 合格 = 整框就是「发票号码：+ 20 位」；在购销方、明细表头的上面（「价税合计」没认出、界线落到备注时，靠这条挡住备注里的号）；
 *     左边隔开 2 个字高以上、没有别的票的字样；右边和正下方没有接着的数字
 */
function 位置认号(块们: 文字块[]): string | null {
  const 块 = 块们.map((b) => ({ 文: 归一(b.text).trim(), 左: b.x, 右: b.x + (b.w ?? NaN), 上: b.y, 下: b.y + b.h, 中: b.y + b.h / 2, 高: b.h }));
  const 合计们 = 块.flatMap((b) => [...b.文.matchAll(/价\s*税\s*合\s*计/g)].map((m) => ({ 上: b.上, 开头: m.index === 0 })));
  if (合计们.length !== 1 || !合计们[0].开头) return null;
  const 界 = 合计们[0].上;
  const 头下 = Math.min(...块.filter((b) => 票头以下.test(b.文)).map((b) => b.中));
  if (!Number.isFinite(头下)) return null;
  const 续 = /^[-‐‑–—−]?\s*[\dA-Za-z]/;
  const 合格号 = (b: (typeof 块)[number]): string | null => {
    const 号 = /^发\s*票\s*号\s*码\s*:\s*(\d{20})$/.exec(b.文)?.[1];
    if (!号 || !Number.isFinite(b.右) || b.下 >= 界 || b.中 >= 头下) return null;
    const 同排 = 块.filter((o) => o !== b && Math.abs(o.中 - b.中) < b.高 * 0.8);
    const 左们 = 同排.filter((o) => o.左 < b.左).sort((m, n) => m.左 - n.左);
    if (别的票字样.test(左们.map((o) => o.文).join("").replace(/\s/g, ""))) return null;
    if (左们.some((o) => !(b.左 - o.右 >= b.高 * 2))) return null;
    if (同排.some((o) => o.左 >= b.左 && 续.test(o.文))) return null;
    if (块.some((o) => o.中 > b.中 && o.上 < b.下 + b.高 && o.左 < b.右 && o.右 > b.左 && o !== b && 续.test(o.文))) return null;
    return 号;
  };
  const 号们 = new Set(块.filter((b) => b.上 < 界 && /发\s*票\s*号/.test(b.文)).map(合格号));
  return 号们.size === 1 ? [...号们][0] : null;
}

/** 一个文件里是不是出现了两个不同的发票号码（多半是两张票拼在一个 PDF 里）；只按认得的号码判 */
export function 像有两张票(行们: string[]): boolean {
  return new Set(认号们(归一(行们.join("\n")).slice(0, 20_000)).map((x) => x.toUpperCase())).size > 1;
}

/** 币种线索：词都带词边界（不在英文单词里面认）。¥ 单算（日元也用 ¥，有「日元 / JPY」字样的先认） */
export const 币种线索: { 码: string; 词: RegExp }[] = [
  { 码: "USD", 词: /(?<![A-Za-z])(?:USD|US\$)(?![A-Za-z])|美元|美金/ },
  { 码: "EUR", 词: /(?<![A-Za-z])EUR(?![A-Za-z])|€|欧元/ },
  { 码: "GBP", 词: /(?<![A-Za-z])GBP(?![A-Za-z])|£|英镑/ },
  { 码: "HKD", 词: /(?<![A-Za-z])(?:HKD|HK\$)(?![A-Za-z])|港币|港元/ },
  { 码: "JPY", 词: /(?<![A-Za-z])JPY(?![A-Za-z])|日元|日圆/ },
  { 码: "CNY", 词: /(?<![A-Za-z])(?:CNY|RMB)(?![A-Za-z])|人民币/ },
];
/** 表外币种（不在上面那几种里）：认到就给空，不硬套成别的币 */
const 表外币种 = /(?<![A-Za-z])(?:AUD|CAD|SGD|NZD|CHF|KRW|THB|MYR|INR|IDR|PHP|VND|TWD|AED|SAR|RUB|BRL|MXN|ZAR|SEK|NOK|DKK|PLN|TRY|A\$|C\$|S\$|NT\$)(?![A-Za-z])|澳元|加元|新加坡元|新元|韩元|泰铢|卢布|新台币/;
/** 没有币种字样但有「价税合计」这类中国税票字样的，按人民币（总控已定保留） */
const 税票字样 = /价\s*税\s*合\s*计|税\s*额|发\s*票\s*号\s*码/;
/** 全文找币种线索时跳过的行：购销方名称、备注、开户行账号这些里的字样不代表币种 */
const 不看币种的行 = /名\s*称|备\s*注|销\s*售\s*方|购\s*买\s*方|开户行|账\s*号/;

type 查币结果 = { 码: string } | "无" | "不清";
/** 一段文字里的币种：表外币种 → 不清；明确的币种字样有两种以上 → 不清；只有 ¥ → CNY（有日元字样的已先认成 JPY） */
function 查币(文: string): 查币结果 {
  if (表外币种.test(文)) return "不清";
  // ¥ 以外的币符（$ € £）前面没有字母（US$ / HK$ 是写明了的）又没写币种代码 / 币种名：不清，不落到「税票就按人民币」
  const 去符 = 文.replace(/(?<![A-Za-z])[$€£]/g, "");
  const 码们 = 币种线索.filter((x) => x.词.test(去符)).map((x) => x.码);
  if (去符 !== 文 && !码们.length) return "不清";
  if (码们.length > 1) return "不清";
  if (码们.length === 1) return { 码: 码们[0] };
  return /[¥]/.test(文) ? { 码: "CNY" } : "无";
}

const 归一 = (s: string) => s.normalize("NFKC").replace(/[ 　\t]+/g, " ").replace(/\r/g, "");
const 成文 = (行们: string[]) => 行们.map(归一).join("\n").slice(0, 20_000);
const 取数 = (s: string): number | null => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && n > 0 && n < 1e12 ? Math.round(n * 100) / 100 : null;
};
const 首中 = (文: string, 规则: RegExp[]): string | null => {
  for (const r of 规则) {
    const m = r.exec(文);
    if (m?.[1]) return m[1];
  }
  return null;
};

/** 值后面只许 空白 / 行尾 / 元 / 圆 / 右括号（万元、尾负号、CR、%、再跟数字 都不行） */
const 尾净 = /^[ \t]*(?:[元圆][ \t]*)?(?:\)[ \t]*)?(?:\n|$)/;
/** 命中行里有这些：金额是税额 / 不含税 / 税前数，不是价税合计 */
const 非合计行 = /税\s*额|不\s*含\s*税|excl|before\s*tax|(?<![A-Za-z])net(?![A-Za-z])/i;
/** 英文里不算总计的行 */
const 非总计行 = /past\s*due|previous|prev\.|sub[\s-]*total|balance\s*(?:b\/f|brought\s*forward)/i;
const 单独金额行 = /^[ \t]*(?:[¥$€£][ \t]*)?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?[ \t]*(?:[元圆][ \t]*)?$/;

/** 金额：只认正规写法、只看命中的这一处；分不清（负数、尾巴不干净、命中行是税额 / 不含税行、一行多个币符、值在下一行又连着另一个金额、英文总计不一致）一律 null */
function 金额(文: string): { 值: number | null; 行: string; 中文: boolean } | null {
  const 行始 = (i: number) => 文.lastIndexOf("\n", i - 1) + 1;
  const 行末 = (i: number) => (文.indexOf("\n", i) + 1 || 文.length + 1) - 1;
  const 行于 = (i: number) => 文.slice(行始(i), 行末(i));
  const 验 = (m: RegExpExecArray): number | null => {
    const g = m.groups ?? {};
    const 终 = m.index + m[0].length;
    const 后 = 文.slice(终);
    if (g.sg1 || g.sg2 || /负/.test(m[0]) || (g.g !== undefined && (/负/.test(g.g) || new RegExp(`${负号}\\s*$`).test(g.g)))) return null;
    if (!尾净.test(后)) return null;
    // 从标签所在行到值所在行：有税额 / 不含税 / excl 这类字样就不是合计
    if (非合计行.test(文.slice(行始(m.index), 行末(终 - 1)))) return null;
    if (m[0].includes("\n")) {
      if (!(new RegExp(币符).test(m[0].slice(m[0].lastIndexOf("\n") + 1)) || /\.\d{2}$/.test(g.v))) return null;
      // 值在下一行时，再下一行还是个金额：分不清哪个是价税合计
      const 下行始 = 行末(终 - 1) + 1;
      if (下行始 < 文.length && 单独金额行.test(文.slice(下行始, 行末(下行始)))) return null;
    }
    return 取数(g.v);
  };
  for (const r of 字段规则.金额) {
    const m = r.exec(文);
    if (!m) continue;
    const 行 = 行于(m.index + m[0].length - 1);
    if ((行.match(new RegExp(币符, "g")) ?? []).length > 1) return { 值: null, 行, 中文: true };
    return { 值: 验(m), 行, 中文: true };
  }
  const 值们 = new Set<number | null>();
  let 行 = "";
  for (const r of 字段规则.金额英) {
    for (const m of 文.matchAll(new RegExp(r.source, r.flags))) {
      if (非总计行.test(行于(m.index))) continue;
      值们.add(验(m as RegExpExecArray));
      行 ||= 行于(m.index + m[0].length - 1);
    }
  }
  if (!值们.size) return null;
  let 值 = 值们.size === 1 ? [...值们][0] : null;
  // 别处还有写着 Total 的行（含税合计等）且数不同：分不清
  if (值 !== null) {
    for (const l of 文.split("\n")) {
      if (!(/^\s*(?:Grand\s+|Invoice\s+)?Total(?![A-Za-z])/i.test(l) || /(?<![A-Za-z])Total(?![A-Za-z])[^\n]*(?<![A-Za-z])(?:incl|including|inc)(?![A-Za-z])/i.test(l)) || 非总计行.test(l)) continue;
      for (const n of l.matchAll(/(?<![\d,.])(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}(?![\d])/g)) if (取数(n[0]) !== 值) 值 = null;
    }
  }
  return { 值, 行, 中文: false };
}

// ---- 大写金额核对（T-0789）-------------------------------------------------------------------
const 大写数字: Record<string, number> = {};
["零〇", "壹壱一", "贰貳弍二", "叁參叄参三", "肆四", "伍五", "陆陸六", "柒七", "捌八", "玖九"].forEach((们, n) => { for (const c of 们) 大写数字[c] = n; });
const 位 = `[${Object.keys(大写数字).filter((c) => 大写数字[c]).join("")}]`;
const 零 = "[零〇]?";
const 段规则 = new RegExp(`^(?:(${位})[仟千])?${零}(?:(${位})[佰百])?${零}(?:(${位})?[拾十])?${零}(${位})?$`);
const 角分规则 = new RegExp(`^[零〇]?(?:(${位}|[零〇])角)?[零〇]?(?:(${位}|[零〇])分)?[整正]?$`);
const 大写字 = `[${Object.keys(大写数字).join("")}仟千佰百拾十万萬亿億圆圓元园角分整正]`;

/** 万以内的一段；「拾」前面没有数字只许在 开头（拾万圆）。读不准 null */
function 段数(s: string, 开头: boolean): number | null {
  const m = 段规则.exec(s);
  if (!s || !m || (/[拾十]/.test(s) && !m[3] && !(开头 && /^[拾十]/.test(s)))) return null;
  const n = (x: string | undefined) => (x ? 大写数字[x] : 0);
  return n(m[1]) * 1000 + n(m[2]) * 100 + (/[拾十]/.test(s) ? (m[3] ? n(m[3]) : 1) * 10 : 0) + n(m[4]);
}

/** 「贰万叁仟圆柒角捌分」→ 23000.78。整串都读得准才给数；缺字、认坏一个字、0 都给 null（不拿半截数去比） */
export function 大写成数(原: string): number | null {
  const s = 原.normalize("NFKC").replace(/\s/g, "").replace(/^人民币/, "").replace(/萬/g, "万").replace(/億/g, "亿").replace(/[圓元园]/g, "圆");
  const 圆 = s.indexOf("圆");
  const 整数 = 圆 < 0 ? "" : s.slice(0, 圆);
  const 零头 = s.slice(圆 + 1);
  if (圆 === 0 || (圆 < 0 && !/[角分]/.test(s))) return null;
  let 共 = 0;
  if (整数) {
    const m = /^(?:([^亿万]+)亿)?(?:([^亿万]+)万)?([^亿万]*)$/.exec(整数);
    if (!m) return null;
    const 段们 = [m[1], m[2], m[3] || undefined];
    const 头 = 段们.findIndex((x) => x !== undefined);
    for (const [i, x] of 段们.entries()) {
      const n = x === undefined ? 0 : 段数(x, i === 头);
      if (n === null) return null;
      共 += n * [1e8, 1e4, 1][i];
    }
  }
  const 尾 = 角分规则.exec(零头);
  if (!尾) return null;
  const 分 = Math.round(共 * 100) + (尾[1] ? 大写数字[尾[1]] : 0) * 10 + (尾[2] ? 大写数字[尾[2]] : 0);
  return 分 > 0 ? 分 / 100 : null;
}

const 大写串 = new RegExp(`^${大写字}(?:[ \\t]*${大写字})*`);
/** 一段文字开头的大写金额：后面紧跟着别的汉字（「小写」除外）= 中间有字认坏了，不算 */
function 开头大写(s: string): number | null {
  const 净 = s.replace(/^[^一-鿿〇¥$€£()\d\n]*/, "").replace(/^人[ \t]*民[ \t]*币[ \t]*:?[ \t]*/, "");
  const m = 大写串.exec(净);
  return m && !/^[ \t]*(?!小[ \t]*写)[一-鿿]/.test(净.slice(m[0].length)) ? 大写成数(m[0]) : null;
}

/** 票上的大写合计：先看「价税合计（大写）」标签后面，再看它上、下一行（框倾斜会拆开；整行就是大写金额才算，备注里的不会混进来）。读不到 null */
function 票上大写(文: string): number | null {
  const 起 = /价\s*税\s*合\s*计/.exec(文) ?? /[(]\s*大\s*写\s*[)]/.exec(文);
  if (!起) return null;
  const 行们 = 文.split("\n");
  const 第 = 文.slice(0, 起.index).split("\n").length - 1;
  const 本 = 行们[第].slice(起.index - (文.lastIndexOf("\n", 起.index - 1) + 1));
  const 后 = 本.replace(/^价\s*税\s*合\s*计/, "").replace(/^[ \t]*[(]?[ \t]*大[ \t]*写[ \t]*[)]?/, "");
  for (const s of [后, 行们[第 + 1], 行们[第 - 1]]) {
    const n = s === undefined ? null : 开头大写(s);
    if (n !== null) return n;
  }
  return null;
}

export const 没读到大写话 = "没读到大写金额，请核一眼";
/** 大写和小写对不对得上：小写没读出、英文总计（境外票）不核 = null */
function 核大写(文: string, 金: ReturnType<typeof 金额>): { 大写: number | null; 小写: number; 一致: boolean } | null {
  if (!金 || 金.值 === null || !金.中文) return null;
  const 大写 = 票上大写(文);
  return { 大写, 小写: 金.值, 一致: 大写 !== null && Math.round(大写 * 100) === Math.round(金.值 * 100) };
}

/** 给财务看的那一句：对不上（这时 认字段 的金额是空的）/ 没读到大写（照常预填）；对得上、境外票 = null。只写换算出的数，不回显票面文字 */
export function 金额核对提示(行们: string[]): string | null {
  const 文 = 成文(行们);
  const 核 = 核大写(文, 金额(文));
  if (!核 || 核.一致) return null;
  if (核.大写 !== null) return `大写是 ${核.大写.toFixed(2)}、小写是 ${核.小写.toFixed(2)}，请核对后手填`;
  const 币 = 认字段(行们).币种;
  return 币 !== null && 币 !== "CNY" ? null : 没读到大写话;
}

const 月名 = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
function 日期(s: string | null): string | null {
  if (!s) return null;
  let y: number, mo: number, d: number;
  const 英 = /^(?:([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})|(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4}))$/.exec(s.trim());
  if (英) {
    const 月 = 月名.indexOf((英[1] ?? 英[5]).slice(0, 3).toLowerCase()) + 1;
    if (!月) return null;
    [y, mo, d] = [Number(英[3] ?? 英[6]), 月, Number(英[2] ?? 英[4])];
  } else {
    const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(s);
    if (!m) return null;
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  }
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** 开票日期：「开票日期」标签后面没有日期时，不去取别处的日期（到期日、签订日…） */
function 开票日(文: string): string | null {
  const 一 = 字段规则.开票日期[0].exec(文);
  if (一) return 日期(一[1]);
  if (/开\s*票\s*日\s*期/.test(文)) return null;
  return 日期(首中(文, 字段规则.开票日期.slice(1)));
}

/** 部首补充区里会被字体写进 PDF 文字层的常见字（NFKC 管不到这一区） */
const 部首表: Record<string, string> = { "⻘": "青", "⻓": "长", "⻢": "马", "⻔": "门", "⻛": "风", "⻜": "飞", "⻅": "见", "⻉": "贝", "⻩": "黄", "⻬": "齐", "⻤": "鬼", "⻨": "麦", "⻙": "韦", "⻚": "页", "⻝": "食", "⻰": "龙", "⻳": "龟" };
function 洗名(原: string): string | null {
  // 文字层 / OCR 常把中文逐字拆开（「石 桥」）：两个汉字之间的空格去掉；康熙部首补充区的字（⻘ 等）换回常用字
  const v = 原.replace(/[⺀-⻿]/g, (c) => 部首表[c] ?? c).replace(/\s+/g, " ").replace(/(?<=[⺀-鿿（）]) (?=[⺀-鿿（）])/g, "").trim();
  if (!v || v.length < 2 || v.length > 80) return null;
  // 「名称：」后面直接是别的格子的标题（值被 OCR 拆到别处）：不猜
  if (/^(统一社会信用代码|纳税人识别号|地址|开户行|电话)/.test(v)) return null;
  // NFKC 把全角括号变成半角了；中文公司名按惯例写回全角
  return /[一-鿿]/.test(v) ? v.replace(/\(/g, "（").replace(/\)/g, "）") : v;
}

/** 一行里的一段文字和它的位置：x、y 是这段的左边和竖直中线，cw 是估的字宽（段里第 n 个字的 x ≈ x + n × cw） */
type 段 = { text: string; x: number; y: number; cw: number };

/** 「购买方（信息）」「销售方（信息）」这种单独成块的小标题 */
const 小标题 = /^(购\s*买\s*方|购\s*方|销\s*售\s*方|销\s*方)(?:\s*信\s*息)?$/;

/**
 * 购方名：谁是购方看位置，不取「第一个名称」：
 *   1. 名称标签紧挨（同一块里前面 / 左边相邻的块，8 个字内）有「购 / 买」→ 购方；有「销 / 售」→ 销方，不算
 *   2. 没有紧挨的：找同一列、在它上面最近的「购买方信息 / 销售方信息」小标题（倾斜时上下两行会错开，不能看「同一行」）
 *   3. 都没有：必须有两个以上名称，且最左的在页面左半边、跟下一个不在同一列 → 最左的是购方
 *   只有一个名称又没标 / 在右半边 / 两个叠在同一列 → 分不清，给 null
 * 「收款单位名称」「货物名称」「项目名称」不算名称。
 */
function 认购方(行们: { 段们: 段[] }[], 有位置: boolean): string | null {
  type 候 = { x: number; y: number; 值: string; 标: "购" | "销" | "无" };
  const 候们: 候[] = [];
  const 标题们: { x: number; y: number; 标: "购" | "销" }[] = [];
  const 单字们: { x: number; y: number; 字: string }[] = [];
  let 最左 = Infinity;
  let 最右 = -Infinity;
  const 字高们: number[] = [];
  for (const { 段们 } of 行们) {
    for (const s of 段们) {
      最左 = Math.min(最左, s.x);
      最右 = Math.max(最右, s.x + s.text.length * s.cw);
      字高们.push(s.cw / 0.8);
      const t = 小标题.exec(s.text.replace(/\s+/g, ""));
      const 单 = s.text.trim();
      if (有位置 && 单.length === 1 && /[购买销售方信息]/.test(单)) 单字们.push({ x: s.x, y: s.y, 字: 单 });
      if (t && 有位置) 标题们.push({ x: s.x, y: s.y, 标: /[购买]/.test(t[1]) ? "购" : "销" });
    }
    let 文 = "";
    const 起: number[] = [];
    for (const s of 段们) { if (文) 文 += " "; 起.push(文.length); 文 += s.text; }
    let 前末 = 0;
    for (const m of 文.matchAll(new RegExp(字段规则.购方名[0].source, "g"))) {
      let k = 0;
      while (k + 1 < 起.length && 起[k + 1] <= m.index) k++;
      const 本 = 段们[k];
      // 窗：本块里标签前面的字；标签就在块首时，再看左边紧挨着的那块（右边缘到标签不超过 4 个字宽）
      let 窗 = 文.slice(Math.max(前末, 起[k], m.index - 8), m.index);
      if (m.index === 起[k] && k > 0) {
        const 左 = 段们[k - 1];
        if (本.x - (左.x + 左.text.length * 左.cw) <= 本.cw * 4) 窗 = 左.text.slice(-8);
      }
      const 购 = /[购买]/.test(窗), 销 = /[销售]/.test(窗);
      候们.push({ x: 本.x + (m.index - 起[k]) * 本.cw, y: 本.y, 值: m[1], 标: 购 && !销 ? "购" : 销 && !购 ? "销" : "无" });
      前末 = m.index + m[0].length;
    }
  }
  if (!候们.length) return null;
  const 宽 = 最右 - 最左;
  const 字高 = [...字高们].sort((a, b) => a - b)[Math.floor(字高们.length / 2)] ?? 10;
  // 竖排标签（购 / 买 / 方 / 信 / 息 一字一块）：同一列、挨着的单字拼成一条竖标签，名称在它右边、高度落在它的范围内的算它的
  const 竖们: { x: number; y0: number; y1: number; 标: "购" | "销" }[] = [];
  const 列们: (typeof 单字们)[] = [];
  for (const c of [...单字们].sort((a, b) => a.x - b.x || a.y - b.y)) {
    const 列 = 列们.find((l) => Math.abs(l[0].x - c.x) <= 字高 * 1.2 && c.y - l[l.length - 1].y <= 字高 * 2.5 && c.y >= l[l.length - 1].y);
    if (列) 列.push(c); else 列们.push([c]);
  }
  for (const l of 列们) {
    const 串 = l.map((c) => c.字).join("");
    const 购 = /[购买]/.test(串), 销 = /[销售]/.test(串);
    if (购 !== 销) 竖们.push({ x: Math.min(...l.map((c) => c.x)), y0: l[0].y, y1: l[l.length - 1].y, 标: 购 ? "购" : "销" });
  }
  for (const c of 候们) {
    if (c.标 !== "无") continue;
    const 近 = 竖们.filter((v) => v.x <= c.x + 字高 * 0.5 && c.y >= v.y0 - 字高 && c.y <= v.y1 + 字高).sort((a, b) => b.x - a.x)[0];
    if (近) c.标 = 近.标;
  }
  // 没有紧挨的标记：按同一列、上面最近的小标题补上
  for (const c of 候们) {
    if (c.标 !== "无") continue;
    const 近 = 标题们
      .filter((t) => Math.abs(t.x - c.x) < Math.max(宽 * 0.12, 字高 * 3) && t.y <= c.y + 字高 * 0.5 && c.y - t.y < 字高 * 8)
      .sort((a, b) => b.y - a.y)[0];
    if (近) c.标 = 近.标;
  }
  const 排 = (a: 候, b: 候) => a.y - b.y || a.x - b.x;
  const 购们 = 候们.filter((c) => c.标 === "购").sort(排);
  if (购们.length) return 洗名(购们[0].值);
  const 余 = 候们.filter((c) => c.标 !== "销");
  if (!余.length) return null;
  const 中 = 最左 + 宽 / 2;
  if (候们.length < 2 || !(宽 > 0)) return null;
  const 左到右 = [...余].sort((a, b) => a.x - b.x);
  const 头 = 左到右[0];
  if (!头 || 头.x >= 中) return null;
  // 两个以上没标的：最左的要跟下一个不在同一列（差 1/4 页宽以上），否则是上下叠着的两个，分不清
  const 次 = 左到右[1];
  if (次 && 次.x - 头.x < 宽 / 4) return null;
  return 洗名(头.值);
}

/**
 * 一行一行的文字 → 字段。输入是不可信的（用户上传的文件认出来的），只用来匹配，不执行、不回显原文。
 * 块们 = 这些行是从哪些文字块拼的（认购方要用块的位置）；不给就按行内字符位置估
 */
export function 认字段(行们: string[], 块们?: 文字块[]): 发票字段 {
  const 行 = 行们.map(归一);
  const 文 = 成文(行们);
  const 出 = 空字段();
  if (!文.trim()) return 出;
  出.发票代码 = 首中(文, 字段规则.发票代码);
  // T-0458（E-1430 选 A）：只有一格「发票号码」；老式票（认到 10 / 12 位代码 + 8 位号码）把代码和号码连着填进这一格，数电票（20 位）不动
  const 号 = 号码(文, 块们);
  // 只拼中文标签认出的 8 位号码（英文 Invoice No 认出的不拼）
  出.发票号码 = 号 !== null && 出.发票代码 !== null && /^\d{8}$/.test(号) && 认号们(文, true)[0] === 号 ? 出.发票代码 + 号 : 号;
  const 金 = 金额(文);
  出.金额 = 金?.值 ?? null;
  出.开票日期 = 开票日(文);
  const 版 = 块们?.length
    ? 分行(块们).map((r) => ({ 段们: r.map((b) => ({ text: 归一(b.text.trim()), x: b.x, y: b.y + (b.h || 10) / 2, cw: Math.max(1, (b.h || 10) * 0.8) })) }))
    : 行.map((t, i) => ({ 段们: [{ text: t, x: 0, y: i * 20, cw: 6 }] }));
  出.购方名 = 认购方(版, !!块们?.length);
  // 币种：先看金额那一行，再看全文（跳过购销方名称 / 备注）；表外币种、两种以上的字样一律给空
  const 查行 = 金 && 金.值 !== null ? 查币(金.行) : "无";
  if (查行 === "不清") 出.币种 = null;
  else if (查行 !== "无") 出.币种 = 查行.码;
  else {
    const 全 = 查币(行.filter((l) => !不看币种的行.test(l)).join("\n"));
    出.币种 = 全 === "不清" ? null : 全 !== "无" ? 全.码 : 出.金额 !== null && 税票字样.test(文) ? "CNY" : null;
  }
  // 大写和小写对不上：不预填金额，由财务看票手填（提示见 金额核对提示）；放在认币种之后，币种照认
  const 核 = 核大写(文, 金);
  if (核 && 核.大写 !== null && !核.一致) 出.金额 = null;
  return 出;
}

/** 有没有认出至少一个关键字段（号码或金额）：文字层 / 识别结果值不值得用 */
export const 认出了 = (f: 发票字段): boolean => f.发票号码 !== null || f.金额 !== null;
