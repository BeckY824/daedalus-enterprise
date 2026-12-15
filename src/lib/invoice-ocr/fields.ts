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
  return 行们.map((r) => r.块.sort((a, b) => a.x - b.x).map((b) => b.text.trim()).join(" "));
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
const 数 = String.raw`(?:(?:USD|CNY|RMB|EUR|GBP|HKD|JPY)\s*)?(\d[\d,]*(?:\.\d{1,2})?)`;

type 文规则 = RegExp[];
/** 每条正则第 1 个捕获组 = 值 */
export const 字段规则: {
  发票号码: 文规则; 发票代码: 文规则; 金额: 文规则; 开票日期: 文规则; 购方名: 文规则;
} = {
  // 数电票 20 位、纸质票 8 位；纸质票右上角常只印「No 12345678」
  发票号码: [
    /发\s*票\s*号\s*码\s*[:：]?\s*(\d{20}|\d{8})(?!\d)/,
    /(?<![\d])No\.?\s*[:：]?\s*(\d{8})(?!\d)/i,
    /(?<!\d)(\d{20})(?!\d)/,
    // 英文发票：Invoice No. / Invoice Number / Invoice #
    /Invoice\s*(?:No\.?|Number|#)\s*[:：]?\s*([A-Z0-9][A-Z0-9\-\/]{2,29})(?![A-Z0-9])/i,
  ],
  // 数电票没有发票代码，认不出就空
  发票代码: [/发\s*票\s*代\s*码\s*[:：]?\s*(\d{12}|\d{10})(?!\d)/],
  // 价税合计（小写）：先认「价税合计 … (小写) ¥x」，再认「(小写) ¥x」；没有这类标签就给 null（不猜全页最大的 ¥：钱宁可空着让财务填）
  金额: [
    new RegExp(String.raw`价\s*税\s*合\s*计[^\n]*?[(（]\s*小\s*写\s*[)）]\s*[:：]?\s*[¥$€£]?\s*${数}`),
    new RegExp(String.raw`[(（]\s*小\s*写\s*[)）]\s*[:：]?\s*[¥$€£]?\s*${数}`),
    new RegExp(String.raw`价\s*税\s*合\s*计[^\n¥$€£]*[¥$€£]\s*${数}`),
    // 英文发票：Total Amount / Grand Total / Amount Due 后面带两位小数的数（不认光写 Total 的明细行）
    /(?:Grand\s+Total|Total\s+Amount(?:\s+Due)?|Amount\s+Due|Invoice\s+Total)\s*(?:\([A-Z]{3}\))?\s*[:：]?\s*(?:USD|CNY|RMB|EUR|GBP|HKD|JPY|[$€£¥])?\s*(\d[\d,]*\.\d{2})(?!\d)/i,
  ],
  开票日期: [
    /开\s*票\s*日\s*期\s*[:：]?\s*(\d{4}\s*[年\-/.]\s*\d{1,2}\s*[月\-/.]\s*\d{1,2})/,
    /(?<!\d)(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2})\s*日/,
    // 英文发票：Invoice Date / Date: March 8, 2023 | 8 Mar 2023 | 2023-03-08（Due Date 不算）
    /(?<!Due\s)(?<![A-Za-z])Date\s*[:：]?\s*([A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/i,
  ],
  // 第一个「名称」是购买方（版式左 / 上为购方、右 / 下为销方）；货物名称、项目名称、服务名称不算
  购方名: [
    /(?<![务物目])名\s*称\s*[:：]\s*([^\n]+?)(?=\s+名\s*称\s*[:：]|\s+销(?:\s|$)|\s+销\s*售\s*方|\s+购\s*买\s*方|\s+开\s*票\s*日\s*期|\s+发\s*票\s*(?:号\s*码|代\s*码)|\s+统一社会信用代码|\s+纳税人识别号|\s+地\s*址|\s+开户行|\s+电\s*话|\s*\n|$)/,
  ],
};

/** 币种线索：从上往下第一条命中的算；¥ 排最后（日元也用 ¥，有「日元 / JPY」字样的先认） */
export const 币种线索: { 码: string; 词: RegExp }[] = [
  { 码: "USD", 词: /USD|US\$|美元|美金/ },
  { 码: "EUR", 词: /EUR|€|欧元/ },
  { 码: "GBP", 词: /GBP|£|英镑/ },
  { 码: "HKD", 词: /HKD|HK\$|港币|港元/ },
  { 码: "JPY", 词: /JPY|日元|日圆/ },
  { 码: "CNY", 词: /CNY|RMB|人民币|[¥]/ },
];
/** 没有币种字样但有「价税合计」这类中国税票字样的，按人民币 */
const 税票字样 = /价\s*税\s*合\s*计|税\s*额|发\s*票\s*号\s*码/;

const 归一 = (s: string) => s.normalize("NFKC").replace(/[ 　\t]+/g, " ").replace(/\r/g, "");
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

/** 部首补充区里会被字体写进 PDF 文字层的常见字（NFKC 管不到这一区） */
const 部首表: Record<string, string> = { "⻘": "青", "⻓": "长", "⻢": "马", "⻔": "门", "⻛": "风", "⻜": "飞", "⻅": "见", "⻉": "贝", "⻩": "黄", "⻬": "齐", "⻤": "鬼", "⻨": "麦", "⻙": "韦", "⻚": "页", "⻝": "食", "⻰": "龙", "⻳": "龟" };
function 购方(文: string): string | null {
  // 文字层 / OCR 常把中文逐字拆开（「石 桥」）：两个汉字之间的空格去掉；康熙部首补充区的字（⻘ 等）换回常用字
  const v = 首中(文, 字段规则.购方名)?.replace(/[\u2e80-\u2eff]/g, (c) => 部首表[c] ?? c).replace(/\s+/g, " ").replace(/(?<=[\u2e80-\u9fff（）]) (?=[\u2e80-\u9fff（）])/g, "").trim();
  if (!v || v.length < 2 || v.length > 80) return null;
  // 「名称：」后面直接是别的格子的标题（值被 OCR 拆到别处）：不猜
  if (/^(统一社会信用代码|纳税人识别号|地址|开户行|电话)/.test(v)) return null;
  // NFKC 把全角括号变成半角了；中文公司名按惯例写回全角
  return /[\u4e00-\u9fff]/.test(v) ? v.replace(/\(/g, "（").replace(/\)/g, "）") : v;
}

/** 一行一行的文字 → 字段。输入是不可信的（用户上传的文件认出来的），只用来匹配，不执行、不回显原文 */
export function 认字段(行们: string[]): 发票字段 {
  const 文 = 归一(行们.join("\n")).slice(0, 20_000);
  const 出 = 空字段();
  if (!文.trim()) return 出;
  出.发票号码 = 首中(文, 字段规则.发票号码);
  出.发票代码 = 首中(文, 字段规则.发票代码);
  const 金 = 首中(文, 字段规则.金额);
  出.金额 = 金 !== null ? 取数(金) : null;
  出.开票日期 = 日期(首中(文, 字段规则.开票日期));
  出.购方名 = 购方(文);
  出.币种 = 币种线索.find((x) => x.词.test(文))?.码 ?? (出.金额 !== null && 税票字样.test(文) ? "CNY" : null);
  return 出;
}

/** 有没有认出至少一个关键字段（号码或金额）：文字层 / 识别结果值不值得用 */
export const 认出了 = (f: 发票字段): boolean => f.发票号码 !== null || f.金额 !== null;
