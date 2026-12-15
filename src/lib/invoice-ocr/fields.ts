/**
 * 发票文字 → 字段（发票自动识别，E-1296 第 1 条）。纯函数，不碰库、不碰文件，浏览器 / 服务端都能引。
 *
 * 字段规则写成下面这张表（改版式、加规则只改表，不动函数）：每个字段一串正则，从上往下第一条命中的算数；
 * 文字先过 NFKC（全角冒号、￥、全角数字归一）再匹配。认不出的字段给 null，由财务手填，不猜。
 * 识别出来只是预填：金额、号码对不对由财务核对后自己点保存。
 */

/** 一块文字和它的位置（y 向下为正；OCR 的框、PDF 文字层的块都先转成这个） */
export type 文字块 = { text: string; x: number; y: number; h: number };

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
    出.push({ text: it.text, x: Math.min(...xs), y: Math.min(...ys), h: Math.max(...ys) - Math.min(...ys) });
  }
  return 出;
}

// ---- 字段规则表 ----------------------------------------------------------------------------
const 币符 = "[¥$€£]";
const 负号 = "[-−–—]";
const 币码 = "USD|CNY|RMB|EUR|GBP|HKD|JPY";
/** 数字部分：可选的负号（在币符前或后）、币码、数；值取命名组 v，负号落在 sg 组 */
const 数 = String.raw`(?:(?<sg1>${负号})\s*)?(?:${币符}\s*)?(?:(?:${币码})\s*)?(?:(?<sg2>${负号})\s*)?(?<v>\d[\d,]*(?:\.\d{1,2})?)`;

type 文规则 = RegExp[];
/** 每条正则的值取命名组 v（没有 v 的取第 1 个捕获组） */
export const 字段规则: {
  发票号码: 文规则; 发票代码: 文规则; 金额: 文规则; 金额英: 文规则; 开票日期: 文规则; 购方名: 文规则;
} = {
  // 数电票 20 位、纸质票 8 位；纸质票右上角常只印「No 12345678」。对应蓝字 / 红冲 / 原发票的号码不算本张
  发票号码: [
    /(?<!蓝字)(?<!红字)(?<!红冲)(?<!原)(?<!对应)发\s*票\s*号\s*码\s*[:：]?\s*(\d{20}|\d{8})(?!\d)/,
    /(?<![\d])No\.?\s*[:：]?\s*(\d{8})(?!\d)/i,
  ],
  // 数电票没有发票代码，认不出就空
  发票代码: [/发\s*票\s*代\s*码\s*[:：]?\s*(\d{12}|\d{10})(?!\d)/],
  // 价税合计（小写）：先认「价税合计 … (小写) ¥x」，再认「(小写) ¥x」；没有这类标签就给 null（不猜全页最大的 ¥：钱宁可空着让财务填）
  // 命中了但分不清（负数、数后面还跟数字 / 点 / 百分号、一行多个 ¥、值在下一行又不像金额）一律给 null，不再试别的规则
  金额: [
    new RegExp(String.raw`价\s*税\s*合\s*计[^\n]*?[(（]\s*小\s*写\s*[)）]\s*[:：]?\s*${数}`),
    new RegExp(String.raw`[(（]\s*小\s*写\s*[)）]\s*[:：]?\s*${数}`),
    new RegExp(String.raw`价\s*税\s*合\s*计(?<g>[^\n¥$€£]*)${币符}\s*(?<sg2>${负号})?\s*(?<v>\d[\d,]*(?:\.\d{1,2})?)`),
  ],
  // 英文发票：先认 Grand Total / Total Amount / Amount Due / Invoice Total / Total Due 后面带两位小数的数（不认光写 Total 的明细行）；
  // Previous / Subtotal 开头的不算；几处总计不一致就给 null
  金额英: [
    new RegExp(String.raw`(?<lab>Grand\s+Total|Total\s+Amount(?:\s+Due)?|Total\s+Due|Amount\s+Due|Invoice\s+Total)\s*(?:\([A-Z]{3}\))?\s*[:：]?\s*(?<sg1>${负号})?\s*(?:(?:${币码}|${币符})\s*)?(?<sg2>${负号})?\s*(?<v>\d[\d,]*\.\d{2})`, "gi"),
  ],
  开票日期: [
    /开\s*票\s*日\s*期\s*[:：]?\s*(\d{4}\s*[年\-/.]\s*\d{1,2}\s*[月\-/.]\s*\d{1,2})/,
    /(?<!\d)(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2})\s*日/,
    // 英文发票：Invoice Date / Date: March 8, 2023 | 8 Mar 2023 | 2023-03-08（Due Date 不算）
    /(?<!Due\s)(?<![A-Za-z])Date\s*[:：]?\s*([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/i,
  ],
  // 购方名：「名称：值」；货物名称、项目名称、服务名称、收款单位名称不算。谁是购方看位置（认字段里的 认购方），不取第一个
  购方名: [
    /(?<![务物目位])名\s*称\s*[:：]\s*([^\n]+?)(?=\s+名\s*称\s*[:：]|\s+销(?:\s|$)|\s+销\s*售\s*方|\s+购\s*买\s*方|\s+开\s*票\s*日\s*期|\s+发\s*票\s*(?:号\s*码|代\s*码)|\s+统一社会信用代码|\s+纳税人识别号|\s+地\s*址|\s+开户行|\s+电\s*话|\s+(?:税\s*额|金\s*额|税\s*率|征\s*收\s*率|数\s*量|单\s*价|单\s*位|规\s*格\s*型\s*号|项\s*目\s*名\s*称|合\s*计)(?:\s|$)|\s*\n|$)/g,
  ],
};

/** 发票号码里的「别的号」：这些行里的 20 位数不当发票号码（账号、订单、校验码、红冲 / 蓝字对应号） */
const 非号码行 = /账\s*号|订单|校验码|红冲|蓝字|红字/;
const 英文号码 = /Invoice\s*(?:No\.?|Number|#)\s*[:：]?\s*(?=[A-Z0-9\-\/]*\d)([A-Z0-9][A-Z0-9\-\/]{2,29})(?![A-Z0-9])/i;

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
  const 码们 = 币种线索.filter((x) => x.词.test(文)).map((x) => x.码);
  if (码们.length > 1) return "不清";
  if (码们.length === 1) return { 码: 码们[0] };
  return /[¥]/.test(文) ? { 码: "CNY" } : "无";
}

const 归一 = (s: string) => s.normalize("NFKC").replace(/[ 　\t]+/g, " ").replace(/\r/g, "");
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

/** 号码：先认带标签的（标签后 8 位再隔空格还有数字 → 空），再认英文，最后才是 20 位兜底（排除别的号的行，且全文只有一个） */
function 号码(文: string): string | null {
  for (const r of 字段规则.发票号码) {
    const m = r.exec(文);
    if (!m) continue;
    const 后 = 文.slice(m.index + m[0].length);
    if (m[1].length === 8 && /^[ \t]+\d/.test(后)) return null;
    return m[1];
  }
  const 英 = 英文号码.exec(文);
  if (英) return 英[1];
  const 候选 = new Set<string>();
  for (const 行 of 文.split("\n")) {
    if (非号码行.test(行)) continue;
    for (const m of 行.matchAll(/(?<!\d)(\d{20})(?!\d)/g)) 候选.add(m[1]);
  }
  return 候选.size === 1 ? [...候选][0] : null;
}

/** 一个文件里是不是出现了两个不同的发票号码（多半是两张票拼在一个 PDF 里） */
export function 像有两张票(行们: string[]): boolean {
  const 文 = 归一(行们.join("\n")).slice(0, 20_000);
  const 号们 = new Set<string>();
  for (const m of 文.matchAll(/(?<!蓝字)(?<!红字)(?<!红冲)(?<!原)(?<!对应)发\s*票\s*号\s*码\s*[:：]?\s*(\d{20}|\d{8})(?!\d)/g)) 号们.add(m[1]);
  for (const m of 文.matchAll(new RegExp(英文号码.source, "gi"))) 号们.add(m[1].toUpperCase());
  return 号们.size > 1;
}

/** 金额：命中规则就只看这一处；分不清（负数、数后还有数 / 点 / %、一行多个币符、值在下一行又不像金额、英文总计不一致）一律 null */
function 金额(文: string): { 值: number | null; 行: string; 中文: boolean } | null {
  const 行于 = (i: number) => 文.slice(文.lastIndexOf("\n", i - 1) + 1, (文.indexOf("\n", i) + 1 || 文.length + 1) - 1);
  const 验 = (m: RegExpExecArray): number | null => {
    const g = m.groups ?? {};
    const 后 = 文.slice(m.index + m[0].length);
    if (g.sg1 || g.sg2 || /负/.test(m[0]) || (g.g !== undefined && (/负/.test(g.g) || new RegExp(`${负号}\\s*$`).test(g.g)))) return null;
    if (/^(?:[\d.%]|[ \t]+\d)/.test(后)) return null;
    if (m[0].includes("\n") && !(new RegExp(币符).test(m[0].slice(m[0].lastIndexOf("\n") + 1)) || /\.\d{2}$/.test(g.v))) return null;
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
      if (/(?:previous|prev\.?|sub[\s-]*|balance\s*(?:b\/f|brought\s*forward)?)\s*$/i.test(文.slice(Math.max(0, m.index - 16), m.index))) continue;
      值们.add(验(m as RegExpExecArray));
      行 ||= 行于(m.index + m[0].length - 1);
    }
  }
  if (!值们.size) return null;
  return { 值: 值们.size === 1 ? [...值们][0] : null, 行, 中文: false };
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
  let 最左 = Infinity;
  let 最右 = -Infinity;
  const 字高们: number[] = [];
  for (const { 段们 } of 行们) {
    for (const s of 段们) {
      最左 = Math.min(最左, s.x);
      最右 = Math.max(最右, s.x + s.text.length * s.cw);
      字高们.push(s.cw / 0.8);
      const t = 小标题.exec(s.text.replace(/\s+/g, ""));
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
  const 文 = 行.join("\n").slice(0, 20_000);
  const 出 = 空字段();
  if (!文.trim()) return 出;
  出.发票号码 = 号码(文);
  出.发票代码 = 首中(文, 字段规则.发票代码);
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
  return 出;
}

/** 有没有认出至少一个关键字段（号码或金额）：文字层 / 识别结果值不值得用 */
export const 认出了 = (f: 发票字段): boolean => f.发票号码 !== null || f.金额 !== null;
