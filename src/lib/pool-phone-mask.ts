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
