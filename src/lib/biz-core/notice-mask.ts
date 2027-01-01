/**
 * 通知文字里的号码（2026-11-18，审核 通知与定时任务 P1-2）：P-转-12「提醒里不带手机号」、P-教练-21「飞书只推标题和去哪看，不带……手机号」。
 *
 * notify() 写库之前、feishu-push 发出之前都过一遍 通知文字打码：凡是像手机号、电话的数字串一律打码。
 * 这一层只是兜底——各处通知自己的文案照样不放号码（撞号、挂靠、同号录入改成打码或不写），别只靠它。
 * 客户名本身就是号码的（正式库里有好几万家）也靠这里打掉；拼标题时能拿到客户的，用 通知里的客户名 换成客户编号。
 *
 * 和 utils.ts 的 文字里号码打码（留痕用）不同：通知正文里常有「2026-11-18 08:00」「1250000.00 元」这类日期、时间、金额，
 * 那边会把日期连着时间、带小数的金额当号码打掉；这里按数字段的样子分开认，只打号码样的：
 *   - 连写的：大陆手机、0 开头的座机、400 / 800、+ 开头 8 位以上、或者 9 位以上（海外号常不带 +）
 *   - 带空格 / 横线 / 括号分段的：合计 7 位以上，且不是日期（头一段 4 位、后面每段不超过 2 位）
 *   - 挨着字母、小数点的不认（项目 id、客户编号 NO.00012、卡点编号 BLK-20261118-001、金额小数）
 *   - 下划线、点号分段的也认（11-22 录音点评 PR6：转写、文件名里常见 138_1234_5678、138.1234.5678）：
 *     先按上面的老规则打一遍（不看点号、下划线，原来能打的照打：「1. 13812345678」「2026.11.22 13812345678」），
 *     再单独认整串只用点号 / 下划线分段的：每段至少 3 位（开头的 86 / +86 国家码除外），合起来是大陆手机 / 座机 / 400 号，
 *     或 3 段以上、合计 10 位以上、第一段不是 4 位年份（11-23 收紧：年份开头的单号 2026.1122.0001、3-3-3 的编号 123.456.789 不打）；
 *     版本号（10.0.19045.3803）、日期（2026.11.22）、金额小数、IP 地址（4 段、每段 ≤3 位）都不认（PR6 二审）
 */
import { 全角转半角 } from "@/lib/fullwidth";
import { maskPhone } from "@/lib/utils";
import { 名字号打码 } from "@/lib/name-phone";
import { 客户编号文字, 短号 } from "@/lib/customer-no";

const 连写号码 = /^(?:(?:\+?86)?1[3-9]\d{9}|0\d{9,11}|[48]00\d{7})$/;
// 前面挨着字母、数字、小数点、「字母-」（卡点编号 BLK-20261118-001 这类）的不认；后面挨着字母数字、小数的不认
const 候选 = /(?<![A-Za-z0-9.]|[A-Za-z]-)\+?\d[\d \-()（）]*\d(?![A-Za-z0-9]|\.\d)/g;
// 整串只用点号 / 下划线分段的数字（PR6）：前后不挨字母数字、点号、下划线
const 点号候选 = /(?<![A-Za-z0-9._]|[A-Za-z]-)\+?\d+(?:[._]\d+)+(?![A-Za-z0-9]|[._]\d)/g;

// 紧贴字母的大陆手机（wx138…、Tel138…，T-1099）：字母前头还挨着数字、点、横线、斜杠的是项目 id / 编号 / 网址，
// 单号常用前缀（NO、PO、SN……）、后面还接字母数字或 @（邮箱）的都不认
const 字母贴号 = /(?<=(?<![A-Za-z0-9._/\-])[A-Za-z]{1,12})(?<!(?<![A-Za-z])(?:[Nn][Oo]|[Pp][Oo]|[Ss][Oo]|[Ss][Nn]|[Ii][Dd]|[Dd][Dd]|[Hh][Tt]|[Bb][Hh]|[Ii][Nn][Vv]|[Oo][Rr][Dd]|[Rr][Ee][Ff]|[Bb][Ll][Kk]|[Ss][Kk][Uu]|[Pp][Ii]|[Cc][Ii]|[Qq][Tt]))(?:86)?1[3-9]\d{9}(?![A-Za-z0-9_@]|[.\-]\d)/g;

/**
 * 点号 / 下划线分段的像不像号码：每段 ≥3 位（开头国家码 86 除外）；合起来是连写号码（大陆手机 / 座机 / 400）就算；
 * 合起来不是连写号码的，要 3 段以上、合计 10 位以上（海外 3-3-4 这类），且第一段不是 4 位年份（19xx / 20xx）；IP 地址样子的不算。
 * 11-23 收紧：「订单 2026.1122.0001」（年份开头的单号）、「ID 123.456.789」（3-3-3 共 9 位的编号）原来被当号码打掉，现在不打
 */
function 像点号号码(串: string): boolean {
  let 段们 = 串.replace(/^\+/, "").split(/[._]/);
  if (段们.length > 2 && 段们[0] === "86") 段们 = 段们.slice(1);
  const 数字 = 段们.join("");
  if (数字.length < 7 || 数字.length > 16) return false;
  if (!段们.every((g) => g.length >= 3)) return false;
  if (段们.length === 4 && 段们.every((g) => g.length <= 3)) return false;
  if (连写号码.test(数字)) return true;
  return 段们.length >= 3 && 数字.length >= 10 && !/^(?:19|20)\d\d$/.test(段们[0]);
}

/**
 * 匹配用的影子文本（2026-12-03，三份审查「漏网写法」）：和原文一样长（一个字对一个字），只用来认号码，替换时按位置落回原文，
 * 所以**不会整段 NFKC**——没命中的字（中文标点、全角字母）原样不动，导出的原文不变。影子里换的只有：
 *   - 全角数字 ０-９ → 半角
 *   - 全角横线 －、各种破折号 — – ― ‐ ‑ ‒ − → 「-」
 *   - 全角点 ．、全角下划线 ＿ → 「.」「_」
 *   - 斜杠 / ／ 夹在数字之间 → 「-」（138/1234/5678、021/12345678 当横线分段）；先把斜杠写法的日期（2026/12/03、12/03/2026）整段挡成「▢」，
 *     不让它被当成号码，也不让它和挨着的号码连成一段
 * 全角括号区号（（021）12345678）候选里本来就认，不用换。
 */
// 日期（斜杠、半角横线写的年月日，月日 / 年月区间）整段挡成「▢」：前面不能紧挨「数字 + 横线 / 空格 / 斜杠」
// （138-1234-5678/12/03 的 5678/12/03 不是日期，号码末段不许被吃掉）；连着写的日期区间要多过几遍（前一个挡掉后，后一个才不挨数字）
const 月 = "(?:0?[1-9]|1[0-2])";
const 日 = "(?:0?[1-9]|[12]\\d|3[01])";
const 日期块 = new RegExp(
  "(?<!\\d)(?<!\\d[\\s\\-－—–―‐‑‒−/／])(?:" +
    "(?:19|20)\\d\\d[/／]\\d{1,2}[/／]\\d{1,2}|\\d{1,2}[/／]\\d{1,2}[/／](?:19|20)\\d\\d|(?:19|20)\\d\\d[-－]\\d{1,2}[-－]\\d{1,2}" +
    `|${月}[-－]${日}\\s*[/／—–―-]\\s*${月}[-－]${日}` +
    `|\\d{4}[-－]${月}\\s*[/／—–―-]\\s*\\d{4}[-－]${月}` +
    ")(?!\\d)",
  "g",
);
function 挡日期(s: string): string {
  for (let n = 0; n < 30; n++) {
    const 新 = s.replace(日期块, (m) => "▢".repeat(m.length));
    if (新 === s) break;
    s = 新;
  }
  return s;
}

export function 匹配用(s: string): string {
  return 挡日期(s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)))
    // 斜杠 / 横线 / 破折号夹在数字之间：左边那段数字 ≤4 位才当分段符（区号、3-4-4）；左边已经 ≥5 位的是「号码1/号码2」这种连写，当边界（▢），不让两个号码并成一段。
    // 斜杠两边不许有空格；横线、破折号两边可以有空格
    .replace(/(?<!\d)(\d+)(\s*)([/／－—–―‐‑‒−])(\s*)(?=\d)/g, (_m, 左: string, 前: string, 线: string, 后: string) => {
      const 斜杠 = 线 === "/" || 线 === "／";
      if (左.length <= 4 && !(斜杠 && (前 || 后))) return `${左}${前}-${后}`;
      return `${左}${前}▢${后}`;
    })
    .replace(/[－—–―‐‑‒−]/g, "-")
    .replace(/[．]/g, ".")
    .replace(/[＿]/g, "_");
}

/** 在影子上认、在原文上换：每个正则命中的那一段（影子里的位置）只替换原文里同一位置的那段，别处一个字不动。回 [新原文, 新影子]（下一道接着认） */
function 按影子换(原: string, 影: string, 正则: RegExp, 要换: (影段: string, 原段: string) => string | null): [string, string] {
  // 返回 null、或返回值就是影子段本身（没改）的，原样放回原段：没打的号码不许被改写（138/1234/5678 不打时不变成 138-1234-5678，全角不变半角）
  let 出原 = "";
  let 出影 = "";
  let 到 = 0;
  for (const m of 影.matchAll(正则)) {
    const i = m.index ?? 0;
    const 新 = 要换(m[0], 原.slice(i, i + m[0].length));
    if (新 === null || 新 === m[0]) continue;
    出原 += 原.slice(到, i) + 新;
    出影 += 影.slice(到, i) + 匹配用(新);
    到 = i + m[0].length;
  }
  return [出原 + 原.slice(到), 出影 + 影.slice(到)];
}

/**
 * 按两道认号码，认到的交给 换：先老规则（空格、横线、括号分段），再点号 / 下划线分段的。
 * 认的时候看影子文本（全角数字、全角横线 / 破折号、斜杠分隔都认，见 匹配用），换的时候只换命中的那一段（交给 换 的是**影子里的半角串**）；
 * 没命中的地方原样，不再把全角数字顺手改成半角。
 * 客户详情「历史变更」也用（customers/[id]/history-data.ts）：认到的串交给 号码脱敏器，电话设成「藏」的角色才打码
 */
export function 逐个号码(s: string, 换: (串: string, 原段: string) => string): string {
  const 旧预算 = 预算;
  预算 = 预算上限;
  try {
    const 影 = 匹配用(s);
    // 前两道已经交给 换 的串记下来：回调原样返回（历史变更不藏号码的角色、打码还原）时，兜底网不再把同一串交一遍
    const 已见 = new Set<string>();
    const 记换 = (m: string, 原: string): string => (已见.add(m), 换(m, 原));
    const [原1, 影1] = 按影子换(s, 影, 候选, (m, 原) => (像号码(m) ? 记换(m, 原) : 切开换(m, 原, 记换)));
    const [原2, 影2] = 按影子换(原1, 影1, 点号候选, (m, 原) => (像点号号码(m) ? 记换(m, 原) : null));
    const [原3, 影3] = 按影子换(原2, 影2, 字母贴号, 记换);
    return 兜底(原3, 影3, 换, 已见);
  } finally {
    预算 = 旧预算;
  }
}

/**
 * 最后一道兜底网（12-03 第五轮审查）：前面按切法认号码，切法选错、或者号码太长认不出时可能整段露着。打码完成后再扫一遍结果：
 * 去掉分隔符（空格、各种横线 / 斜杠、括号、+）后仍连续 ≥7 位的数字串，整段交给 换（通知文字是留前 3 后 4，不足 7 位全星）。
 * 不动的：日期 / 日期区间 / 短数连写（每段 ≤2 位或 19xx / 20xx 年份，或第一段 4 位、其余 ≤2 位）、每段都只有 1 位、金额（挨着货币符号 / 货币单位；带千分位、小数的本来就有逗号、小数点隔开）、
 * 本来就没有分隔的连续数字（前面的规则已经判过）、紧挨着前面打出来的星号的（139****4321 后面留的 4321 不连着后面的日期再打一遍）。线性扫一遍。
 */
const 兜底候选 = /(?<![A-Za-z0-9.*]|[A-Za-z]-)\+?\d[\d \-()（）]*\d(?![A-Za-z0-9*]|\.\d)/g;
const 货币前 = /[¥￥$€£]\s*$/;
const 货币后 = /^\s*(?:元|万|亿|圆|块|美元|美金|人民币|港币|港元|欧元|日元|英镑|USD|RMB|CNY|EUR|HKD|JPY|GBP)/i;
function 兜底(原: string, 影: string, 换: (串: string, 原段: string) => string, 已见: ReadonlySet<string>): string {
  if (影.length < 7) return 原;
  let 出 = "";
  let 到 = 0;
  for (const m of 影.matchAll(兜底候选)) {
    const i = m.index ?? 0;
    const 段 = m[0];
    if (!/[ \-()（）]/.test(段) || 已见.has(段)) continue;
    const 们 = 段.match(/\d+/g) ?? [];
    if (们.reduce((c, g) => c + g.length, 0) < 7) continue;
    if (们.every((g) => g.length <= 2 || /^(?:19|20)\d\d$/.test(g)) || 们.every((g) => g.length === 1)) continue;
    if (货币前.test(影.slice(Math.max(0, i - 4), i)) || 货币后.test(影.slice(i + 段.length, i + 段.length + 6))) continue;
    const 原段 = 原.slice(i, i + 段.length);
    const 新 = 换(段, 原段);
    if (新 === 段) continue;
    出 += 原.slice(到, i) + 新;
    到 = i + 段.length;
  }
  return 出 + 原.slice(到);
}

// 影子里由斜杠 / 破折号换来的「-」，原文那一位是这些字（半角 - 不算：分段写的号码里的横线不拿来切）
const 切点原字 = /[/／－—–―‐‑‒−]/;

const 切点上限 = 16;
const 数字上限 = 80;
const 日期词 = /^(?:(?:19|20)\d\d|\d{1,3})$/;
const 头尾上限 = 4;
// 单次 逐个号码 调用里所有 切号码段 共用的评估预算（找一个区间、比一次切法各算 1，长段另按长度加）：超了这一串不切，交给最后的兜底网
const 预算上限 = 20000;
let 预算 = 预算上限;
const 是数字 = (c: string | undefined): boolean => c !== undefined && c >= "0" && c <= "9";
const 是分隔 = (c: string | undefined): boolean => c === " " || c === "-";

/**
 * 候选整串不像号码（分段号码 + 斜杠 / 破折号 + 另一个号码 / 日期，合起来超过 16 位）时，按「原文是斜杠 / 破折号」的位置切开，每段再判（可再切）。
 * 试每个切点，取认出号码最多的切法（同样多取靠右的）；认不出的段原样留，不打；回各号码在串里的 [起, 止)（已去掉首尾的空格、括号）。一个号码都认不出回 null。
 * 按 (起, 止) 记忆；切点超过 切点上限、数字超过 数字上限的整串不切（12/34/56/… 这类长串）。
 * 第五轮（12-03 审查）：连着的空格 / 横线只算一个切点；头、尾剥日期各最多 4 个（离号码最近的）；扣分按数字段一次算好；整个调用有评估预算，超了回 null（最后一道兜底网接着打）
 */
function 切号码段(影: string, 原: string): [number, number][] | null {
  if (影.replace(/\D/g, "").length > 数字上限) return null;
  const n = 影.length;
  const 切点: number[] = [];
  for (let i = 0; i < n; ) {
    if (!是分隔(影[i])) { i++; continue; }
    let j = i;
    let 点 = -1;
    while (j < n && 是分隔(影[j])) {
      if (点 < 0 && 影[j] === "-" && 切点原字.test(原[j])) 点 = j;
      j++;
    }
    if (点 >= 0) 切点.push(点);
    i = j;
  }
  if (切点.length > 切点上限) return null;
  if (!切点.length && n < 3) return null;
  // 影里所有数字段（≤ 数字上限 个）；「不像日期 / 年份 / ≤2 位短数」的记 罚：打平时切法扣分（切进号码内部会留下 4321 这种段）
  const 数们: { x: number; y: number; 罚: boolean }[] = [];
  for (const m of 影.matchAll(/\d+/g)) {
    const x = m.index ?? 0;
    数们.push({ x, y: x + m[0].length, 罚: !(m[0].length <= 2 || /^(?:19|20)\d\d$/.test(m[0])) });
  }
  const 扣分 = (段: [number, number][]): number => {
    let c = 0;
    for (const d of 数们) if (d.罚 && !段.some(([x, y]) => d.x >= x && d.x < y)) c++;
    return c;
  };
  // 吞：日期夹号码（2026—（0571）8765－4321—2026、100－…－100）——第一段头上、最后一段尾上同时吞了年份 / ≤3 位短数、去掉后剩下的本身也像号码：
  // 这种切法是从号码中间切开的，不如两头剥掉日期、整个号码打。只看两头同时吞的（单边带区号 139-8765-4321、1-415-555-2671 的是正常号码）
  const 吞数 = (段: [number, number][]): number => {
    if (!段.length) return 0;
    const 头串 = 影.slice(段[0][0], 段[0][1]);
    const 尾串 = 影.slice(段[段.length - 1][0], 段[段.length - 1][1]);
    const 头们2: number[] = [];
    for (let r = 头串, o = 0; 头们2.length < 3; ) { const m = /^(\d{1,4})[ -]+(?=[\d(（+])/.exec(r); if (!m || !日期词.test(m[1])) break; o += m[0].length; 头们2.push(o); r = r.slice(m[0].length); }
    const 尾们2: number[] = [];
    for (let r = 尾串, o = 0; 尾们2.length < 3; ) { const m = /(?<=\d)[ -]+(\d{1,4})$/.exec(r); if (!m || !日期词.test(m[1])) break; o += m[0].length; 尾们2.push(o); r = r.slice(0, r.length - m[0].length); }
    for (const h of 头们2) for (const t of 尾们2) {
      const 起 = 段[0][0] + h, 止 = 段[段.length - 1][1] - t;
      if (止 > 起 && 像号码(影.slice(起, 止))) return 1;
    }
    return 0;
  };
  const 盖 = (段: [number, number][]): number => 段.reduce((c, [x, y]) => c + (y - x), 0); // 打平再平时少盖的赢（不把挨着的日期一起打掉）
  let 超 = false;
  // 切法比优：先看是不是日期夹号码被从中间切开（不是的赢），再看留下多少「不像日期的没认出数字段」（少的赢），再看认出几个（多的赢），再看少盖的，最后靠右（先到先得）
  const 优 = (合: [number, number][], 结: [number, number][]): boolean => {
    if (--预算 < 0) { 超 = true; return false; }
    const q = 吞数(合) - 吞数(结);
    if (q !== 0) return q < 0;
    const p = 扣分(合) - 扣分(结);
    if (p !== 0) return p < 0;
    if (合.length !== 结.length) return 合.length > 结.length;
    return 盖(合) < 盖(结);
  };
  const 记: Map<number, [number, number][] | null> = new Map();
  const 找 = (起: number, 止: number): [number, number][] | null => {
    const 键 = 起 * (n + 1) + 止;
    if (记.has(键)) return 记.get(键)!;
    预算 -= 1 + ((止 - 起) >> 6);
    if (预算 < 0) { 超 = true; return null; }
    let 结: [number, number][] | null = null;
    let a = 起;
    let b = 止;
    while (a < b && !/[\d+]/.test(影[a])) a++;
    while (b > a && !/\d/.test(影[b - 1])) b--;
    if (b > a) {
      if (像号码(影.slice(a, b))) 结 = [[a, b]];
      else {
        for (let k = 切点.length - 1; k >= 0; k--) {
          const i = 切点[k];
          if (i <= a || i >= b) continue;
          const 左 = 找(a, i);
          const 右 = 找(i + 1, b);
          const 合 = [...(左 ?? []), ...(右 ?? [])];
          if (合.length && (!结 || 优(合, 结))) 结 = 合;
          if (超) return null;
        }
      }
    }
    记.set(键, 结);
    return 结;
  };
  // 半角横线 / 空格把号码和头上、尾上的日期（年份、年月、年月日、年份区间）连写（139-8765-4321 2026-12-03）：只在整串两头剥日期，不当中间切点。
  // 一串连着的空格 / 横线只算一处；两头各只留离号码最近的 4 处（线性扫，不对每个位置跑正则）
  const 头们 = [0];
  {
    const 近: number[] = [];
    for (let i = 0; i < n; ) {
      let j = i;
      while (是数字(影[j])) j++;
      if (j === i || !日期词.test(影.slice(i, j))) break;
      let k = j;
      while (是分隔(影[k])) k++;
      if (k === j || k >= n) break;
      近.push(k);
      i = k;
    }
    头们.push(...(近.length > 2 * 头尾上限 ? [...近.slice(0, 头尾上限), ...近.slice(-头尾上限)] : 近));
  }
  const 尾们 = [n];
  {
    const 近: number[] = [];
    for (let i = n; i > 0; ) {
      let j = i;
      while (j > 0 && 是数字(影[j - 1])) j--;
      if (j === i || !日期词.test(影.slice(j, i))) break;
      let k = j;
      while (k > 0 && 是分隔(影[k - 1])) k--;
      if (k === j || k === 0) break;
      近.push(k);
      i = k;
    }
    尾们.push(...(近.length > 2 * 头尾上限 ? [...近.slice(0, 头尾上限), ...近.slice(-头尾上限)] : 近).reverse());
  }
  let 最: [number, number][] | null = null;
  for (const h of 头们) for (const t of 尾们) {
    if (t <= h) continue;
    const r = 找(h, t);
    if (超) return null;
    if (r && (!最 || 优(r, 最))) 最 = r;
    if (超) return null;
  }
  // 剥掉头尾以后还有 ≥2 个不像日期的数字段没认出来（400-123-4567 021-1234-5678 剥成「4567 021-…」，前一个号码露着）：这种切法不可信，不切，交给最后的兜底网整串打
  // 第六轮：剩 1 个没认出的数字段、又切成了 ≥2 段（021-1234-5678 （0571）8765－4321 2026 切成「1234-5678 （0571）8765」+「4321 2026」，露 8765）也不信
  return 最 && (扣分(最) >= 2 || (扣分(最) >= 1 && 最.length >= 2)) ? null : 最;
}

function 切开换(影: string, 原: string, 换: (串: string, 原段: string) => string): string | null {
  const 段们 = 切号码段(影, 原);
  if (!段们) return null;
  let 出 = "";
  let 到 = 0;
  for (const [a, b] of 段们) {
    const 影段 = 影.slice(a, b);
    const 原段 = 原.slice(a, b);
    const 新 = 换(影段, 原段);
    出 += 原.slice(到, a) + (新 === 影段 ? 原段 : 新);
    到 = b;
  }
  return 出 + 原.slice(到);
}

function 像号码(串: string): boolean {
  const 带加号 = 串.startsWith("+");
  const 段们 = 串.replace(/^\+/, "").split(/[ \-()（）]+/).filter(Boolean);
  const 数字 = 段们.join("");
  if (数字.length < 7 || 数字.length > 16) return false;
  if (段们.length === 1) return 连写号码.test(数字) || (带加号 && 数字.length >= 8) || 数字.length >= 9;
  // 分段的：日期（2026-11-18、2026-11-18 08）不是号码
  if (段们[0].length === 4 && 段们.slice(1).every((g) => g.length <= 2)) return false;
  // 年份区间（2025-2026、2025/2026、2025—2026 年度）：2–3 段、每段 4 位且都是 19xx / 20xx、后段不小于前段，不算号码
  if (段们.length <= 3 && 段们.every((g) => /^(?:19|20)\d\d$/.test(g)) && 段们.every((g, i) => i === 0 || g >= 段们[i - 1])) return false;
  // 每段都只有 1 位（「第 3 次 7 天」这种拼出来的）不算
  if (段们.every((g) => g.length === 1)) return false;
  return true;
}

/** 认到的号码串只留数字（大陆手机去掉 86 国家码） */
export const 号码数字 = (串: string): string => 串.replace(/\D/g, "").replace(/^86(?=1[3-9]\d{9}$)/, "");

function 打掉(串: string): string {
  return maskPhone(号码数字(串));
}

/**
 * 打码还原（11-22 录音点评 PR5 审查）：销售教练在确认框里看到的是打过码的草稿，存回去（稍后再发、发出）时库里要存原文。
 * 提交上来的字里，和原文打码后一模一样的那一串（139****5678）按原文换回原号码；同一个打码样子对应几个原号码的按出现顺序轮着用。
 * 教练自己改过、新写的号码照他写的存（对不上原文的不动）。原文们：原来的主题、要点、转写（教练可能从转写里抄）
 */
export function 打码还原(提交: string, 原文们: readonly (string | null | undefined)[]): string {
  if (!提交 || !提交.includes("*")) return 提交;
  const 表 = new Map<string, string[]>();
  for (const s of 原文们) {
    if (!s || !/\d|[０-９]/.test(s)) continue;
    逐个号码(s, (m, 原) => {
      const k = 打掉(m);
      const 们 = 表.get(k) ?? [];
      // 存原段（不是影子串）：138/1234/5678、全角数字照原样写回库
      if (!们.includes(原)) 们.push(原);
      表.set(k, 们);
      return k; // 和打码那一遍同一状态：兜底网看到的文本一致，键才对得上（r6 审查）
    });
  }
  if (!表.size) return 提交;
  const 键们 = [...表.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const 用过 = new Map<string, number>();
  return 提交.replace(new RegExp(键们.join("|"), "g"), (k) => {
    const 们 = 表.get(k)!;
    const i = 用过.get(k) ?? 0;
    用过.set(k, i + 1);
    return 们[i % 们.length];
  });
}

// 打码后的样子（maskPhone 出来的：11 位以上留头 3 尾 4，7–10 位留头 2 尾 2）
const 打码样子 = /(?<![\d*])(?:\d{3}\*{4}\d{4}|\d{2}\*{4}\d{2})(?![\d*])/g;

/** 存回去之前（录音点评跟进 11-22，3703 实操）：确认框开着时这条在别处重新整理过、原号码没了，打码段就换不回去——这时别把打码的样子存进库 */
export const 内容变了话 = "内容已在别处更新，请重新打开";

/**
 * 还原以后还剩打码段、原文里又找不到这个样子（原文本身就带星号的不算）：打码段对不上原号码，返回 true；调用方再看 版本变了，两样都是才拒存（412 + 内容变了话）。
 * 原文们同 打码还原：现在库里的主题、要点、转写
 */
/** 打开确认框时带上的 更新于 和库里的不一样（没带也算变了：老页面） */
export function 版本变了(版本: unknown, 库里: Date): boolean {
  return typeof 版本 !== "string" || 版本 !== 库里.toISOString();
}

export function 有对不上的码(还原后: unknown, 原文们: readonly (string | null | undefined)[]): boolean {
  if (typeof 还原后 !== "string" || !还原后.includes("*")) return false;
  const 码们 = 还原后.match(打码样子);
  if (!码们) return false;
  const 原 = 原文们.filter(Boolean).join("\n");
  return 码们.some((k) => !原.includes(k));
}

/** 标题、正文里像号码的数字串都打码；没有号码原样返回 */
export function 通知文字打码(s: string): string {
  if (!s || !/\d|[０-９]/.test(s)) return s;
  return 逐个号码(s, 打掉);
}

/** 整个名字就是一个号码（去掉空格、横线、括号、+ 以后只剩 7 位以上数字） */
export function 名字是号码(name: string | null | undefined): boolean {
  const t = 匹配用((name ?? "").trim());
  return /^[\d\s\-+()（）]+$/.test(t) && 像号码(t);
}

/**
 * 通知里怎么称呼这位客户：名字就是号码的、全称简称都空着的换成客户编号（没编号用短号），名字里夹着号码的打码，其余原样。
 * 要有客户编号就 select customerNo（全称空着兜简称就 select shortName）；没传 id 又没编号时写「一位客户」
 */
export function 通知里的客户名(c: { name: string | null | undefined; shortName?: string | null; customerNo?: number | null; id?: string | null }): string {
  // 企业版客户名称选填（11-19）：全称空着兜简称 → 客户编号（短号），不写成空白
  const name = (c.name ?? "").trim() || (c.shortName ?? "").trim();
  if (!name || 名字是号码(name)) {
    const 编号 = 客户编号文字(c.customerNo) ?? (c.id ? 短号(c.id) : "");
    return 编号 ? `客户 ${编号}` : "一位客户";
  }
  return 名字号打码(通知文字打码(name)); // 名字里的号按名字那一套再过一遍，和页面打得一样（T-1099）
}

/** 项目名空着时写客户叫法；有名字原样 */
export const 通知里的项目名 = (name: string | null | undefined, c: Parameters<typeof 通知里的客户名>[0] | null | undefined): string =>
  name?.trim() ? name : c ? 通知里的客户名(c) : "线索";

/** 下一步只剩标点、虚字的当没写（通知里不拼那一段）；有话原样 */
export const 下一步有话 = (t: string | null | undefined): string =>
  t && t.replace(/[\p{P}\p{S}\s的了吧啊呢吗哦嗯呀哈么呗啦]/gu, "") ? t : "";

/** 撞号台账的键写进通知：手机号打码，邮箱只留头一个字和域名，其余（微信、旺旺 ID、客户名）照文字打码 */
export function 撞的写法(keyType: string, keyValue: string): string {
  const v = (keyValue ?? "").trim();
  if (keyType === "手机号") return `手机号 ${打掉(v)}`;
  if (keyType === "邮箱") {
    const at = v.indexOf("@");
    return `邮箱 ${at > 0 ? `${v[0]}***${v.slice(at)}` : "***"}`;
  }
  if (keyType === "客户名" || keyType === "公司名") return `${keyType}「${名字是号码(v) ? "（号码）" : 通知文字打码(v)}」`;
  return `${keyType} ${通知文字打码(v)}`;
}

/**
 * 文件名里的号码打码（11-22 录音点评 PR2 审查；PR4 改成按数字段整段打）：安卓通话录音的文件名常把号码和日期拼在一起——
 * 「通话录音-13812345678-20261122.m4a」「通话录音 138 1234 5678 20261122093012.m4a」「+86 138-1234-5678_0922.m4a」。
 * 按 \+?数字[数字 空格 横线 括号]*数字 取一段（「+86 138 1234 5678 2026…」整个是一段），这一段合计 7 位以上数字就整段打码：
 * 只剩数字、「86 + 大陆手机」去掉 86，再 maskPhone（留头 3 尾 4）。号码和日期连在一段的，日期跟着一起打（文件名里不需要它们）；
 * 不到 7 位的段（0922、m4a 里的 4）原样。不再先过 通知文字打码：那边按「像不像号码」挑，分段写的号码连着日期会漏。
 * PR6：下划线、点号也算分段（通话录音_138_1234_5678.m4a、138.1234.5678.m4a）；单独一个日期（2026.11.22、2026_11_22）不打
 */
export function 文件名打码(name: string): string {
  if (!name || !/\d|[０-９]/.test(name)) return name;
  // 文件名里没有斜杠，但全角数字、全角横线 / 破折号照样认；没命中的字原样
  const 影 = 匹配用(name);
  return 按影子换(name, 影, /\+?\d[\d \-_.()（）]*\d/g, (段) => {
    if (/^\d{4}[-_.]\d{1,2}[-_.]\d{1,2}$/.test(段)) return null;
    const 数字 = 段.replace(/\D/g, "");
    return 数字.length >= 7 ? maskPhone(数字.replace(/^86(?=1[3-9]\d{9}$)/, "")) : null;
  })[0];
}

/**
 * 打码还原以后变长了（带分隔的号码 139-1234-5678 打码成 139****5678，还原回来多出几个字）超过上限：回一句给人看的话；没超回 null（PR5 审查）。
 * 提交的本身就超的不在这里管（照原来的「最多 N 字」）
 */
export function 还原超长话(提交: unknown, 还原后: unknown, 上限: number, 名: string): string | null {
  if (typeof 提交 !== "string" || typeof 还原后 !== "string") return null;
  const 长 = 还原后.trim().length;
  return 提交.trim().length <= 上限 && 长 > 上限 ? `${名}里的号码换回原号码后有 ${长} 字，超过 ${上限} 字，请删几个字再发` : null;
}

/**
 * 「微信：xxx」「加v：xxx」「V信 xxx」「vx xxx」「wxid_xxx」这类带前缀的账号（QQ、WhatsApp、Line、Skype 同理）：前缀留着、账号交给 换。
 * 账号 5 位以上，字母数字 - _ 组成；前缀和账号都不分大小写（Wechat / WX / ＶＸ），全角字母也认（在影子里转半角，原文其余字不动）。
 * 不并进 通知文字打码：通知文案不放账号，那一层只管号码；自由文本里夹账号的功能（提示词、导出）自己调这个，和 逐个号码 一起用
 */
export function 逐个微信号(s: string, 换: (账号: string) => string): string {
  if (!s) return s;
  const 影 = 全角转半角(匹配用(s));
  const 前缀 = "(?<![A-Za-z])(?:微信号?|威信|薇信|v\\s*信|vx|wx(?!id_)|we\\s*chat|weixin|wechat|加\\s*v|whatsapp|line|skype|qq)";
  const 正则 = new RegExp(`(${前缀}\\s*[:=是]?\\s*|(?<![a-z0-9_-])(?=wxid_))((?:wxid_)?[a-z0-9][-_a-z0-9]{4,})`, "gi");
  let 出 = "";
  let 到 = 0;
  for (const m of 影.matchAll(正则)) {
    const i = (m.index ?? 0) + m[1].length;
    出 += s.slice(到, i) + 换(s.slice(i, i + m[2].length));
    到 = i + m[2].length;
  }
  return 出 + s.slice(到);
}
