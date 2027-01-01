/** 一个号算不算「有手机号」：外贸记 WhatsApp 沟通（wa-need-phone.ts）、企业版导入的 WhatsApp 列（enterprise-import/wa-phone.ts）同一处判。纯函数 */
import { 是占位号 } from "@/lib/placeholder-phone";
import { 验号码 } from "@/lib/biz-core/contact-format";

const 座机 = /^(\+?86[- ]?)?\(?0\d{2,3}\)?[- ]?\d{7,8}([-转]\d{1,6})?$/;
/** 一个号算不算数：手机或座机格式对，又不是占位假号 */
export function 号算数(v: string | null | undefined): boolean {
  const s = String(v ?? "").trim();
  return !!s && !是占位号(s) && (验号码("手机号", s).ok || 座机.test(s));
}

/** 不算数，但补上 + 就是对的国外号：只是没写 + 和国家码 */
export const 只差加号 = (v: string | null | undefined): boolean => {
  const s = String(v ?? "").trim();
  return !!s && !s.startsWith("+") && !是占位号(s) && !号算数(s) && 验号码("手机号", `+${s}`).ok;
};
