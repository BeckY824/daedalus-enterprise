/**
 * 导入里的「@xxx」这种 WhatsApp 用户名（用户 12-23，Even）：没有手机号查不了重，不能当联系方式。
 * 那一格不写进去；同一格、同一行另有号码的照导，没有的列进「没进来」。纯函数，只给导入用
 */
import { 全角转半角 } from "../fullwidth";
import { 拆出账号名, 要手机号话 } from "../enterprise/at-name";

export { 拆出账号名, 要手机号话 };

/** 不是企业版、又不是外贸表（没有 WhatsApp 这个字段）：号写在那一列的，不拿它认人，叫人挪到电话列。企业版直接当电话（plan.ts，T-1008） */
export const 号在WA列话 = "号码写在 WhatsApp 列，请放到电话列再导";

/** 没对上字段的 WhatsApp 列（规整过的表头）；用户名列里不带 @ 的也算 */
export const WA列 = /^(?:whatsapp|wa)(?:号|号码|number|账号|帐号|id|用户名|username)?$/;
const 用户名列 = /^(?:whatsapp|wa)(?:用户名|username)$/;

/** 没对上字段的列：头 = 规整过的表头。不是 WhatsApp 列、格里没有用户名的回 null */
export function 拆没对上的列(头: string, v: string): { 名们: string[]; 余: string } | null {
  if (!v || !WA列.test(头)) return null;
  return 拆出账号名(v) ?? (用户名列.test(头) && /^(?=.*[a-z])[a-z0-9_.]{3,35}$/i.test(全角转半角(v).trim()) ? { 名们: [v], 余: "" } : null);
}
