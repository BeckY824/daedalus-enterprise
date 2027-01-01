/**
 * 号码格里填了「@xxx」这种账号名（用户 12-23，Even）：只有账号名、没有手机号查不了重，不能当联系方式，一律拦下叫人去要手机号。
 * 各入口（线索、客户表单、联系人、未归属联系人、X³ 建档、批量导入、粘贴导入）同一句话。纯函数，不引别的业务模块
 */
import { 全角转半角 } from "@/lib/fullwidth";

export const 要手机号话 = "WhatsApp 用户名不能当联系方式，请先向客户要到手机号再填";

const 域名尾 = /\.(?:com|cn|net|org|io|co|info|biz|edu|gov)$/i;

/** 「@ 开头带字的」「WA：@xxx」「WhatsApp 用户名：xxx」「WhatsApp：xxx」，或字母开头、中间带点的（微信号里没有点）。「@138…」只有数字的是号码写错了，不算 */
export function 像账号名(v: string | null | undefined): boolean {
  const s = 全角转半角(v ?? "").trim();
  if (/^@/.test(s)) return /\p{L}/u.test(s);
  if (/^(?:whatsapp|wa)(?!@)\s*(?:用户名|账号|帐号|号|id)?\s*:?\s*@.*\p{L}/iu.test(s)) return true;
  if (/^(?:whatsapp|wa)\s*(?:用户名\s*:?|(?:账号|帐号|号|id)?\s*:)\s*(?=[0-9_.-]*[a-z])[a-z0-9_.-]+$/i.test(s)) return true;
  return /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/i.test(s) && s.replace(/\D/g, "").length < 7 && !域名尾.test(s);
}

const 位数 = (v: string) => 全角转半角(v).replace(/\D/g, "").length;
/** 导入的 WhatsApp 值：含字母、数字不足 5 位的是用户名，不是号码 */
export const 是用户名值 = (v: string): boolean => /[a-z]/i.test(全角转半角(v)) && 位数(v) < 5;

const 接 = "[\\s:=是]*";
const 格里账号名 = new RegExp(
  `(?:(?<![a-z])(?:whatsapp|wa)(?![a-z0-9_@.+-])\\s*(?:(?:用户名|账号|帐号|号|id|昵称)?[\\s:=是(]*@\\s*|用户名${接}(?![a-z0-9_.+-]*@))` +
    `|(?<=^\\s*|[,;/、\\n(]\\s*|\\d\\s+)@\\s*)(?=[0-9_.-]*[a-z])([a-z0-9_.-]+)`,
  "gi",
);

/** 拿得准的号：11 位国内手机号，或带 + 的国际号（中间可以有空格、短横）。别的数字串可能是用户名自带的，不认 */
const 准号 = "(?:(?<!\\d)1[3-9]\\d[ -]?\\d{4}[ -]?\\d{4}|\\+\\d(?:[ -]?\\d){7,14})(?!\\d)";
/** 「〈号〉@demo」；@ 后面像邮箱域名的（「〈号〉@qq.com」）不动 */
const 号在前 = new RegExp(`(?<![a-z0-9_.+-])(${准号}\\s*\\)?\\s*)(?=@(?![a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,}(?![a-z0-9_]))\\s*[0-9_.-]*[a-z])`, "gi");
/** 「@demo〈号〉」；号后面还跟着字母、数字、@ 的整串当用户名 */
const 号在后 = new RegExp(`(?<![a-z0-9_.+-])(@\\s*(?=[0-9_.-]*[a-z])[a-z0-9_.-]*?)[_.-]?(${准号})(?![a-z0-9_@])`, "gi");
const 有准号 = new RegExp(准号);
const 分段 = (s: string) => s.split(/[,;/、\n]+/).map((x) => x.replace(/^[\s)]+|[\s(]+$/g, "").replace(/^\(([^()]*)\)?$/, "$1").trim()).filter(Boolean);

/**
 * 导入的格子里和别的号写在一起的账号名（「WA：@demo / 139…」「139…（@demo）」，前后顺序都行）：拆出来，手机号不丢。
 * 名们 = 带 @ 的账号名；余 = 剩下的（几段用「 / 」连），调用方照原来的规矩往下认。一个都没有回 null。
 * 和用户名连着写的号（「139…@demo」「@demo139…」）先隔开再拆，只认拿得准的号。
 * 数字满 7 位的（「@139…微信同号」）里头是号码，不算账号名，不丢
 */
export function 拆出账号名(v: string): { 名们: string[]; 余: string } | null {
  const 名们: string[] = [];
  const 剩 = 全角转半角(v).replace(号在前, "$1 / ").replace(号在后, "$1 / $2").replace(格里账号名, (m, x: string) => { if (/^\d{7}/.test(x)) return m; 名们.push(`@${x}`); return "/"; });
  if (!名们.length) {
    // 「WhatsApp：demo_x / 139…」：用户名没带 @、单独成一段的
    const 是名 = (x: string) => /^wa|^whatsapp/i.test(x) && 像账号名(x) && 位数(x) < 7, 段 = 分段(剩), 余段 = 段.filter((x) => !是名(x));
    if (余段.length < 段.length && 余段.some((x) => 有准号.test(x))) return { 名们: 段.filter(是名), 余: 余段.join(" / ") };
  }
  if (!名们.length) return 像账号名(v) && 位数(v) < 7 ? { 名们: [v.trim()], 余: "" } : null;
  return { 名们, 余: 分段(剩).join(" / ") };
}

/** X³ 建档：手机、座机、传真里给的是账号名，或者类型直接写成「WhatsApp 账号 / 用户名」的，不收；值是号码的不算（kind = 认出的种类，没认出 null） */
export const 建档不收 = (kind: string | null, 类: unknown, value: string): boolean =>
  !!value && (kind ? ["phone", "landline", "fax"].includes(kind) && 像账号名(value) : !/^\+?[\d\s().-]{7,}$/.test(全角转半角(value).trim()) && /^(?:whatsapp|wa).*(?:用户名|账号|username)/i.test(String(类 ?? "").trim()));
