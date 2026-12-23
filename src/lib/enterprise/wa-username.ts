/**
 * WhatsApp 用户名（T-0918，用户 12-23 定）：对方主动加过来、只看得到「@xxx」、看不到号码的。算有效联系方式，和号码一样全公司唯一（P-全局-09）。
 * 和已退役的 whatsapp（那是号码，E-1107 并进手机）是两类，kind 用新的 wa_username。
 *
 * 格式按 WhatsApp 官方开发文档「Business-scoped user IDs」里的用户名规则：3–35 位；只有英文字母、数字、点、下划线；至少一个字母；
 * 点不在头尾、不连着；不以 www. 开头；不以域名样的后缀结尾；不分大小写。开头可带一个 @（全角也认），统一存成「@小写」。
 * 纯函数，不引别的业务模块（contact-format、phone、导入都用）
 */
import { 全角转半角 } from "../fullwidth";

export const WA用户名种类 = "wa_username";
export const WA用户名叫法 = "WhatsApp 用户名";

export const 像WA用户名提示 = `像 WhatsApp 用户名，请到联系方式里选「${WA用户名叫法}」`;
/** 没有类型可选的几处：不指去选不了的地方，说清怎么办 */
export const 像WA用户名话 = {
  线索: "像 WhatsApp 用户名，电话格只填号码：请写进备注，转成客户后在联系人的联系方式里选「WhatsApp 用户名」",
  客户表单: "像 WhatsApp 用户名，这一格只填手机号：请先空着，建好客户后在联系人的联系方式里选「WhatsApp 用户名」",
  未归属: "像 WhatsApp 用户名，这里没有这一类：请先写进备注，挂到客户后在联系方式里选「WhatsApp 用户名」",
  导入: "像 WhatsApp 用户名，导入不认这一类，原样放进了备注，请导完到联系人的联系方式里选「WhatsApp 用户名」补上",
  表格导入: "像 WhatsApp 用户名，导入不认这一类，原文并进备注；这一行要另有电话、邮箱或微信才导得进，导完再到联系人的联系方式里选「WhatsApp 用户名」补上",
} as const;

export const WA用户名格式话 = {
  纯数字: "用户名里要有字母；纯数字的是号码，请选「手机」填",
  格式: "格式不对：3–35 位英文字母、数字、点、下划线，点不能在头尾或连着，开头可以带 @",
} as const;

const 域名尾 = /\.(?:com|org|net|int|edu|gov|mil|arpa|html|htm|txt|xml)$/;

/** 值 = 存库的样子（@小写），键 = 查重键（不带 @，和 跨类键 同一个写法） */
export function 验WA用户名(原: string): { ok: true; 值: string; 键: string } | { ok: false; 因: "认不出" | "纯数字" | "格式" } {
  const s = 全角转半角(原).trim().replace(/^@\s*/, "").toLowerCase();
  if (!s || s.includes("*")) return { ok: false, 因: "认不出" };
  if (/^[+\d\s\-().]+$/.test(s) && /\d/.test(s)) return { ok: false, 因: "纯数字" };
  if (!/^[a-z0-9_.]{3,35}$/.test(s) || !/[a-z]/.test(s) || /^\.|\.$|\.\./.test(s) || s.startsWith("www.") || 域名尾.test(s)) return { ok: false, 因: "格式" };
  return { ok: true, 值: `@${s}`, 键: s };
}

/** 填在号码格里、@ 开头又带英文字母的：像 WhatsApp 用户名（「@138…」只有数字的是号码写错了，「@张三」是人名，都不算） */
export const 像WA用户名 = (v: string | null | undefined): boolean => /^\s*[@＠]/.test(v ?? "") && /[a-z]/i.test(全角转半角(v ?? ""));

/**
 * 导入的格子里连叫法一起写的（「WhatsApp 用户名：@demo」「WA 账号 @demo」）：去掉前面的叫法，回「@demo」；写明「用户名」的没带 @ 也认。
 * 不是这种写法的原样回（「WhatsApp：+44…」是号码，「wa@公司.com」是邮箱）
 */
export function 去WA前缀(v: string): string {
  const m = /^\s*(?:whatsapp|wa)(?:\s*(用户名|账号|帐号|号)\s*[:：]?\s*|\s*[:：]\s*|\s+)(\S.*)$/i.exec(v);
  if (!m) return v;
  if (/^[@＠]/.test(m[2])) return m[2];
  return m[1] === "用户名" && 验WA用户名(m[2]).ok ? `@${m[2]}` : v;
}

/** 导入：是「@xxx」（前面带着「WhatsApp 用户名：」这类叫法的先去掉）就写明是什么进备注、报一句怎么补，返回 true；不是返回 false */
export function 收WA用户名(原: string, 附加: string[], 报: (话: string) => void): boolean {
  const v = 去WA前缀(原);
  if (!像WA用户名(v)) return false;
  附加.push(`${WA用户名叫法}：${v.trim()}`);
  报(`「${v.trim()}」${像WA用户名话.导入}`);
  return true;
}
