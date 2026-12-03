import { 全角数字转半角 } from "@/lib/fullwidth";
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

/** 去掉空格、横线、括号，留下 + 和数字 */
function 紧凑(s: string): string {
  return s.replace(/[\s\-().]/g, "");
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

/** 和「是不是号码型名字」同一套分隔：空白、横杠、括号、加号（含全角）。不剥点号、下划线。 */
const 名分隔 = /[\s\-+＋()（）－—–]/g;

/**
 * 名字整串是号码才打码（E-772）：去掉分隔、全角数字转半角后，剩下全是数字且至少 7 位，交给联系方式那套 `公海打码号`。
 * 手机仍是前 3 后 4；座机只留区号；认不出的（短号、没区号的 8 位）只留后 2 位。开头有加号的把加号加回去再交，和同号的联系方式格同一副样子。
 * 混了字母或汉字的原样返回。谁该打码由调用方拿「在不在公海」决定。
 */
export function 号码型名打码<T extends string | null | undefined>(name: T): T {
  if (!name) return name;
  const 半 = 全角数字转半角(name);
  const 数字 = 半.replace(名分隔, "");
  if (!/^\d{7,}$/.test(数字)) return name;
  const 有加号 = /^\s*[+＋]/.test(半);
  return 公海打码号(有加号 ? `+${数字}` : 数字) as T;
}

/** 去分隔、全角转半角后整串是至少 7 位数字时返回这串数字，否则空串。搜索「只认整号」用它，不走电话号键的 +86 归一。 */
export function 名字数字串(name: string | null | undefined): string {
  if (!name) return "";
  const 数字 = 全角数字转半角(name).replace(名分隔, "");
  return /^\d{7,}$/.test(数字) ? 数字 : "";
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
 * 和 `名字数字串` 同一套替换，写成 SQLite。罕见的 Unicode 空白 JS 的 \\s 会剥、这里不剥。
 * 列名只能是代码里写死的那几列。
 */
export function 名数字SQL(列: string): string {
  let s = 列;
  const 全角 = "０１２３４５６７８９";
  for (let i = 0; i < 10; i++) s = `replace(${s}, ${sql字(全角[i])}, '${i}')`;
  for (const 分隔 of [" ", "\t", "\n", "\r", "\f", "\v", "\u00a0", "\u3000", "-", "－", "—", "–", "+", "＋", "(", ")", "（", "）"]) {
    s = `replace(${s}, ${sql字(分隔)}, '')`;
  }
  return s;
}

/** 这一列去分隔后整串是至少 7 位数字 */
export function 是号码名SQL(列: string): string {
  const d = 名数字SQL(列);
  return `(length(${d}) >= 7 AND ${d} GLOB '[0-9]*' AND ${d} NOT GLOB '*[^0-9]*')`;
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
