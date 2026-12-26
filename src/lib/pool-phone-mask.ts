import { 全角数字转半角 } from "@/lib/fullwidth";
import { 名字里逐个号码, 名字号规整 } from "./name-phone";
import { 含词 } from "@/lib/search-terms";

/**
 * 公海客户的联系方式打码（E-628 三，纯函数，浏览器和服务端共用）。
 *
 * 为什么：公海里 7 万多位客户的号码，不领取就能逐个点开看，等于无成本可取走的资产。所以公海客户的号码在服务端就打码，
 * 领回或分到自己名下（不在公海了）才看全；打码后仍能看出归属地、是手机还是座机。
 *
 * 规则（只管长什么样，谁该打码由 lib/enterprise/phone-mask.ts 的 公海脱敏 定）：
 *   - 手机：前 3 后 4，中间星（138****5678）；带 +86 的保留 +86 前缀；国外号 +区号开头：留前 3 个字符（+区号前几位）和后 4
 *   - 座机：只留区号，其余星（010-****、0571-****）；区号取 0 后面 2 位（01x / 02x）或 3 位
 *   - 认不出的号（400、短号、没区号的 8 位座机）：只留后 2 位
 *   - 微信、邮箱、WhatsApp 之外的账号类：只留前 2 位
 * 已经带 * 的原样返回（不叠打）。
 */

const 手机 = /^1[3-9]\d{9}$/;
const 星 = "****";

/** 去掉空格、横线、括号（含全角），留下 + 和数字 */
function 紧凑(s: string): string {
  return s.replace(/[\s\-().（）]/g, "");
}

/** 号码类（电话、手机、座机、WhatsApp、传真）按形状打码；种类给 landline / fax 时一律按座机认 */
export function 公海打码号(p: string, 种类?: string): string {
  const 原 = p.trim();
  if (!原 || 原.includes("*")) return p;
  let 串 = 紧凑(原);
  const 座机类 = 种类 === "landline" || 种类 === "fax";
  // 前缀：+86 / 0086 / 86（后面接 11 位手机或座机）
  let 前缀 = "";
  const 去86 = 串.replace(/^(\+86|0086)/, "");
  if (去86 !== 串) { 前缀 = "+86 "; 串 = 去86; }
  else if (/^86(1[3-9]\d{9})$/.test(串)) { 前缀 = "+86 "; 串 = 串.slice(2); }
  if (!座机类 && 手机.test(串)) return `${前缀}${串.slice(0, 3)}${星}${串.slice(-4)}`;
  // 座机：0 开头带区号（国内），或 +86 后面接区号（不带 0）
  const 数字 = 串.replace(/\D/g, "");
  if (!串.startsWith("+") && /^\d+$/.test(串)) {
    if (数字.startsWith("0") && 数字.length >= 10 && 数字.length <= 12 && (座机类 || !手机.test(数字.slice(1)))) {
      const 区号长 = "12".includes(数字[1]) ? 3 : 4;
      return `${前缀.trim() ? `${前缀}` : ""}${数字.slice(0, 区号长)}-${星}`;
    }
    if (前缀 && !手机.test(数字) && 数字.length >= 9 && 数字.length <= 11) {
      // +86 后面不带 0 的座机：补回 0 再取区号
      const 区号长 = "12".includes(数字[0]) ? 2 : 3;
      return `${前缀}0${数字.slice(0, 区号长)}-${星}`;
    }
  }
  // 国外号：+ 开头 8 位数字以上，留前 3 个字符和后 4 位
  if (串.startsWith("+") && 数字.length >= 8) return `${串.slice(0, 3)}${星}${串.slice(-4)}`;
  // 认不出：只留后 2 位
  return 原.length >= 4 ? `${星}${原.slice(-2)}` : 星;
}

/** 微信、邮箱、旺旺、Telegram 这类非电话的联系方式：只留前 2 位 */
export function 公海打码文字(p: string): string {
  const 原 = p.trim();
  if (!原 || 原.includes("*")) return p;
  return 原.length > 2 ? `${原.slice(0, 2)}${星}` : 星;
}

/** 联系方式子表的种类里哪些是号码（按 公海打码号 认形状），其余按 公海打码文字 */
export const 号码类种类 = new Set(["phone", "landline", "whatsapp", "fax"]);

export function 公海打码行(kind: string, value: string): string {
  return 号码类种类.has(kind) ? 公海打码号(value, kind) : 公海打码文字(value);
}

/** 表单把打码样子交回来时，认得出是不是这个原号打的公海码（lib/phone.ts 认回打码号用） */
export function 是公海码(交回: string, 原: string): boolean {
  return 公海打码号(原) === 交回 || 公海打码号(原, "landline") === 交回 || 公海打码文字(原) === 交回;
}

/**
 * 和「是不是号码型名字」同一套分隔。空白不用 \\s：下面这张表和 SQL 的 replace 是同一份，
 * 含 em space、thin space、BOM 这些 JS 的 \\s 会碰到、旧 SQL 只剥 12 种时会漏的。点号、斜杠、下划线也算分隔（「138.1234.5678」「138/1234/5678」「138_1234_5678」照样是号码），不剥 U+0085。
 */
export const 名空白字符 = [
  " ", "\t", "\n", "\r", "\f", "\v",
  "\u00a0", "\u1680",
  "\u2000", "\u2001", "\u2002", "\u2003", "\u2004", "\u2005", "\u2006", "\u2007", "\u2008", "\u2009", "\u200a",
  "\u2028", "\u2029", "\u202f", "\u205f", "\u3000", "\ufeff",
] as const;
export const 名标点字符 = ["-", "－", "—", "–", "+", "＋", "(", ")", "（", "）", ".", "/", "_"] as const;
export const 名分隔字符 = [...名空白字符, ...名标点字符] as const;
const 名空白集 = new Set<string>(名空白字符);
const 名分隔集 = new Set<string>(名分隔字符);

function 剥名分隔(s: string): string {
  let 出 = "";
  for (const ch of s) if (!名分隔集.has(ch)) 出 += ch;
  return 出;
}

/** 一段文字里有没有号码：全角转半角、去掉上面那套分隔后连着 7 位以上数字（年月日不算） */
export function 文字里有号码(s: string): boolean {
  const 去日期 = 全角数字转半角(s).replace(/(?<!\d)(?:19|20)\d{2}[-./年]\d{1,2}[-./月]\d{1,2}(?!\d)/g, "日");
  return /\d{7}/.test(剥名分隔(去日期));
}

/** 只跳过空白，再看是不是加号。横杠、括号不算「开头有加号」。 */
function 开头有加号(半: string): boolean {
  for (const ch of 半) {
    if (ch === "+" || ch === "＋") return true;
    if (!名空白集.has(ch)) return false;
  }
  return false;
}

/** 13 位且 86 开头：去掉开头 86 再比。仍是整号，不放成片段。 */
function 去开头86(数字: string): string {
  return 数字.length === 13 && 数字.startsWith("86") ? 数字.slice(2) : 数字;
}

/**
 * 名字整串是号码才打码（E-772）：去掉分隔、全角数字转半角后，剩下全是数字且至少 7 位，交给联系方式那套 `公海打码号`。
 * 手机仍是前 3 后 4；座机只留区号；认不出的（短号、没区号的 8 位）只留后 2 位。开头有加号的把加号加回去再交，和同号的联系方式格同一副样子。
 * 混了字母或汉字的原样返回。谁该打码由调用方拿「在不在公海」决定。
 */
export function 号码型名打码<T extends string | null | undefined>(name: T): T {
  if (!name) return name;
  const 半 = 全角数字转半角(name);
  const 数字 = 剥名分隔(半);
  if (!/^\d{7,}$/.test(数字)) return name;
  return 公海打码号(开头有加号(半) ? `+${数字}` : 数字) as T;
}

/**
 * 去分隔、全角转半角后整串是至少 7 位数字时返回这串数字，否则空串。
 * 13 位且 86 开头的再去掉开头 86（名字存成「+86 138…」时，输不带 86 的整号也对得上）。搜索「只认整号」用它。
 */
export function 名字数字串(name: string | null | undefined): string {
  if (!name) return "";
  const 数字 = 剥名分隔(全角数字转半角(name));
  return /^\d{7,}$/.test(数字) ? 去开头86(数字) : "";
}

/** 公海里的一个名字：号码型只认整号（数字串相等），正常名字照旧包含。 */
export function 公海名中词(文本: string | null | undefined, 词: string): boolean {
  if (!文本) return false;
  const 名号 = 名字数字串(文本);
  if (!名号) return 含词(文本, 词);
  const 词号 = 名字数字串(词);
  return !!词号 && 词号 === 名号;
}

/** 多个名字用「、」连着：每一段各自认号码型。 */
export function 公海分段名中(文本: string | null | undefined, 词: string): boolean {
  if (!文本) return false;
  return 文本.split("、").some((段) => 公海名中词(段, 词));
}

/**
 * 受限详情页头（客户在公海时才打）。这一页现在对公海客户直接不给，走不到；函数留着，标题照样能打。
 */
export function 受限页头名(name: string, 在公海: boolean): string {
  return 在公海 ? 号码型名打码(name) : name;
}

/** SQL 字面（只给下面这张固定分隔表，不拿用户输入） */
const sql字 = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * 和 `剥名分隔` 同一张 `名分隔字符`，写成 SQLite。列名只能是代码里写死的那几列。
 * 这里不去做开头 86：那一步在 `名整号SQL`，给整号相等用。
 * 嵌套只留一份。调用方不要把这一串再写进 CASE 或同一句里写三遍，否则 7 万行公海一次搜索要数秒。
 */
export function 名数字SQL(列: string): string {
  let s = 列;
  const 全角 = "０１２３４５６７８９";
  for (let i = 0; i < 10; i++) s = `replace(${s}, ${sql字(全角[i])}, '${i}')`;
  for (const 分隔 of 名分隔字符) s = `replace(${s}, ${sql字(分隔)}, '')`;
  return s;
}

/**
 * 整号相等，和 `名字数字串` 同一句。数字串只展开一份。
 * 词侧已经去掉「13 位且 86 开头」的前两位，名字侧用 IN (数字, 数字长 11 时的 86 接在前面)。
 * 对上即整串是数字，不必再套 `是号码名SQL`。`length(列) >= 7` 先挡短名字。
 * 12-11：对上的名字只含数字和分隔符，先用 GLOB「有数字、没有字母汉字」挡掉几乎所有正常名字，再算 48 层 replace（整表跑 replace 链 8.7 万行 ~700 ms，挡过以后 ~30 ms）；
 * 挡的是超集（对上的名字一定过得了这两道），结果不变。
 */
export function 名整号SQL(列: string, 数字: string): { sql: string; values: [string, string] } {
  const d = 名数字SQL(列);
  const 带86 = 数字.length === 11 ? `86${数字}` : 数字;
  return { sql: `(length(${列}) >= 7 AND ${列} GLOB '*[0-9０-９]*' AND ${列} NOT GLOB '*[A-Za-z一-鿿]*' AND ${d} IN (?, ?))`, values: [数字, 带86] };
}

/** 这一列去分隔后整串是至少 7 位数字。数字串只算一遍，判断包在子查询里。 */
export function 是号码名SQL(列: string): string {
  const d = 名数字SQL(列);
  return `(SELECT length(v) >= 7 AND v GLOB '[0-9]*' AND v NOT GLOB '*[^0-9]*' FROM (SELECT ${d} AS v))`;
}

/** 详情页要展示的那一份：在公海才打全称和简称，不在公海原样。不改传入的对象。 */
export function 详情展示名<T extends { name: string; shortName?: string | null }>(c: T, 在公海: boolean): T {
  if (!在公海) return c;
  return {
    ...c,
    name: 号码型名打码(c.name),
    shortName: c.shortName == null ? c.shortName : 号码型名打码(c.shortName),
  };
}

/** 抬头可能是「区域|主体」，或整段就是名字。每一段各自认号码型，正常段原样。 */
export function 抬头里的号码型名(s: string): string {
  return s.split("|").map((段) => 号码型名打码(段)).join("|");
}

/** 「…」里整段是号码型才换成打码样子，引号外的字不动。不在公海原样。 */
export function 引号里的号码型名<T extends string | null | undefined>(s: T, 在公海: boolean): T {
  if (!在公海 || !s) return s;
  return s.replace(/「([^」]*)」/g, (全, 内: string) => {
    const 码 = 号码型名打码(内);
    return 码 === 内 ? 全 : `「${码}」`;
  }) as T;
}

/** 公海里的客户名：整串是号码才打码，正常名字原样；不在公海原样返回。纯函数放这里（客户端打包用得到），phone-mask 再导出 */
export function 公海名打码<T extends string | null | undefined>(name: T, 在公海: boolean): T {
  if (!在公海 || !name) return name;
  const 整串 = 号码型名打码(name);
  // 名字里夹着的号也打公海码（T-1099，P-界面-54）
  return (整串 !== name ? 整串 : 名字里逐个号码(name, (号) => 公海打码号(名字号规整(号)))) as T;
}
