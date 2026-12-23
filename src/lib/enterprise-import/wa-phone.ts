/**
 * 企业版导入：WhatsApp 列里的号码就是手机号（E-1107 第 06 条），认得出的转成手机号、认不出的算用户名（T-0982）。
 * 有没有号和外贸记 WhatsApp 沟通同一处判（enterprise/phone-counts.ts）。纯函数
 */
import { 全角转半角 } from "../fullwidth";
import { 号算数, 只差加号 } from "../enterprise/phone-counts";
import { WA列 } from "../import/at-name";
import { 规整表头 } from "../import/fields";
import { 查电话, 号码粘着字母 } from "../phone";

export const 外贸缺号话 = "外贸客户要有手机号，这一行只有 WhatsApp 用户名";

const 链接 = /(?:https?:\/\/)?(?:www\.)?(?:wa\.me\/|(?:api|web)\.whatsapp\.com\/send\/?\?phone=)(?:\+|%2B)?([^\s,;、/?&]+)[^\s,;、]*/gi;

/** 是不是 WhatsApp 的列（表头规整后比） */
export const 是WA列 = (表头: string): boolean => WA列.test(规整表头(表头));

/** 一格拆成：号们 = 认出的手机号（写法和电话列一样）；认不出 = 剩下的那几段原文 */
export function 认WA格(v: string): { 号们: string[]; 认不出: string[] } {
  const 号们: string[] = [], 认不出: string[] = [];
  // 链接里的号一定带国家码；链接里是名字的当用户名
  const t = 全角转半角(v).replace(链接, (_, x: string) => (/^\d+$/.test(x) ? ` ; +${x} ; ` : ` ; @${x} ; `));
  for (const 原 of t.split(/[,;/、\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const s = 原.replace(/^(?:whatsapp|wa)(?:号码|号|number)?(?![a-z0-9_@.])\s*:?\s*/i, "").replace(/^00(?=[1-9])/, "+");
    const 纯 = s.replace(/[\s().-]/g, "");
    const p = 只差加号(纯) ? { ok: true as const, phone: `+${纯}` } : 号码粘着字母(s) ? null : 查电话(s, { 必填: false });
    if (p?.ok && 号算数(p.phone)) { if (!号们.includes(p.phone)) 号们.push(p.phone); }
    else if (s) 认不出.push(s);
  }
  return { 号们, 认不出 };
}
