/**
 * 沟通正文里手写的号码、微信号按纯教练打码（T-1209，E-1661 第（五）条）。纯函数，不读库；
 * 谁打、哪一行打见 name-mask.ts 的 走对象。只在读数出口用，存库仍是原文。
 */
import { 全角转半角 } from "@/lib/fullwidth";
import { 名字号打码 } from "@/lib/name-phone";
import { 公海打码号, 公海打码文字 } from "@/lib/pool-phone-mask";
import { 逐个微信号 } from "@/lib/biz-core/notice-mask";

/** 装人写的沟通正文、摘录的键 */
export const 正文键 = /^(?:content|participants|sourceText|lastNote|excerpt|内容)$/;

/** 只在正文里补的两类（不进公海、通知共用规则）：带称呼的不带区号座机、「加微 / 微信号码」后面的账号 */
const 称呼座机 = /((?:座机|固话|电话)(?:号码|号)?\s*[:：=是]?\s*)(?!20\d\d(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?!\d))(\d{3,4}[- ]?\d{4})(?![\dA-Za-z]|\s*[万元])/g;
const 称呼微信 = /((?:加微(?!信)|微信号码)\s*[:：=是]?\s*)([a-z0-9][-_a-z0-9]{4,})/gi;

const 账号打码 = (账号: string): string => (/[A-Za-z_]/.test(账号) ? 公海打码文字(账号) : /^\d{5,}$/.test(账号) ? 公海打码号(账号) : 账号);

/** 影子（全角转半角，一个字对一个字）上认、原文上换第 2 组 */
function 补打(s: string, 正则: RegExp, 换: (号: string) => string): string {
  let 出 = "";
  let 到 = 0;
  for (const m of 全角转半角(s).matchAll(正则)) {
    const i = m.index + m[1].length;
    出 += s.slice(到, i) + 换(s.slice(i, i + m[2].length));
    到 = i + m[2].length;
  }
  return 出 + s.slice(到);
}

/** 先微信号、再号码（同 公海文字打码，E-815）：整个账号先打，不让号码规则咬掉中间一段。纯数字账号 5 位以上才打 */
export const 正文号打码 = (s: string): string =>
  补打(名字号打码(逐个微信号(补打(s, 称呼微信, 账号打码), 账号打码)), 称呼座机, 公海打码号);
