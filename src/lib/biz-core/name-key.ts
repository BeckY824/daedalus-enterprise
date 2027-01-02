/** 名字键、号码键：导入、查重、查客户共用的纯函数（从企业版导入清洗搬下来，T-1798） */
import { 全角转半角 } from "@/lib/fullwidth";
import { 联系人号查重键 } from "./customer-v2";

/**
 * 导入查重用的号键（M-导入-24，M-导入-29 起普通导入共用）：联系人号查重键 的 phone 口径（去空格横杠括号、+86 / 0086 前缀不算），
 * 规整完得是 10 位以上的纯数字才算——11 位手机、带区号的座机、带国家码的 WhatsApp；光 7、8 位的本地座机号不拿来撞（别的城市可能同号）
 */
export function 归档号键(v: string | null | undefined): string {
  const k = 联系人号查重键("phone", v);
  return /^\d{10,}$/.test(k) ? k : "";
}

/** 名字比较用的键：去空白、全角转半角、小写 */
export function 名键(s: string): string {
  return 全角转半角(s)
    .replace(/[\s　]/g, "")
    .toLowerCase();
}

/** 疑似重名用的公司名键：再去掉括号、标点和「有限公司」这类尾巴。只用来提醒，不拿来合并 */
export function 公司名键(s: string): string {
  return 名键(s)
    .replace(/[(\[【][^)\]】]*[)\]】]/g, "")
    .replace(/[.,·、，。\-_'"“”‘’]/g, "")
    .replace(/(股份有限公司|有限责任公司|有限公司|集团公司|集团|公司|co\.?ltd|ltd|inc|llc|corp)$/i, "");
}
