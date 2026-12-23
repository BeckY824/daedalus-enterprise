/**
 * 导入里的「@xxx」这种 WhatsApp 用户名（用户 12-23，Even）：没有手机号查不了重，不能当联系方式。
 * 那一格不写进去；同一格、同一行另有号码的照导，没有的列进「没进来」。纯函数，只给导入用
 */
import { 全角转半角 } from "../fullwidth";

export const 要手机号话 = "WhatsApp 用户名不能当联系方式，请先向客户要到手机号再填";

/** 没对上字段的 WhatsApp 列（规整过的表头）；用户名列里不带 @ 的也算 */
const WA列 = /^(?:whatsapp|wa)(?:号|号码|number|账号|帐号|id|用户名|username)?$/;
const 用户名列 = /^(?:whatsapp|wa)(?:用户名|username)$/;

const 格里名 = /(?:(?<![a-z])(?:whatsapp|wa)(?![a-z0-9_@.+-])\s*(?:(?:用户名|账号|帐号|号|id|昵称)?[\s:=是(]*@\s*|用户名[\s:=是]*(?![a-z0-9_.+-]*@))|(?<=^\s*|[,;/、\n(]\s*|\d\s+)@\s*)(?=[0-9_.-]*[a-z])([a-z0-9_.-]+)/gi;

/** 名们 = 格里的用户名；余 = 去掉它们剩下的（几段用「 / 」连），照原来的规矩往下认。一个都没有回 null */
export function 拆出账号名(v: string): { 名们: string[]; 余: string } | null {
  const 半 = 全角转半角(v).trim();
  const 名们: string[] = [];
  const 剩 = 半.replace(格里名, (_m, x: string) => { 名们.push(`@${x}`); return "/"; });
  if (!名们.length) return /^@.*\p{L}/u.test(半) ? { 名们: [v.trim()], 余: "" } : null;
  return { 名们, 余: 剩.split(/[,;/、\n]+/).map((x) => x.replace(/^[\s)]+|[\s(]+$/g, "")).filter(Boolean).join(" / ") };
}

/** 没对上字段的列：头 = 规整过的表头。不是 WhatsApp 列、格里没有用户名的回 null */
export function 拆没对上的列(头: string, v: string): { 名们: string[]; 余: string } | null {
  if (!v || !WA列.test(头)) return null;
  return 拆出账号名(v) ?? (用户名列.test(头) && /^(?=.*[a-z])[a-z0-9_.]{3,35}$/i.test(全角转半角(v).trim()) ? { 名们: [v], 余: "" } : null);
}
