/**
 * 企业版导入：WhatsApp 列里的号码就是手机号（E-1107 第 06 条），认得出的转成手机号（T-0982）；粘贴 / 表格导入（import/plan.ts，T-1008）同一个函数。
 * 有没有号和外贸记 WhatsApp 沟通同一处判（enterprise/phone-counts.ts）。纯函数
 */
import { 全角转半角 } from "@/lib/fullwidth";
import { 号算数, 只差加号 } from "@/lib/biz-core/phone-counts";
import { WA列 } from "@/lib/import/at-name";
import { 规整表头 } from "@/lib/import/fields";
import { 拆出账号名 } from "@/lib/at-name";
import { 查电话, 号码粘着字母 } from "@/lib/phone";

/** WhatsApp 格里有 5 位以上数字、却认不出是哪个号 */
export const 号认不出话 = "WhatsApp 里的号码认不出，请改对再导";
/** 外贸这一行没有能用的手机号，为什么不导 */
export const 外贸缺号话 = { 用户名: "外贸客户要有手机号，这一行只有 WhatsApp 用户名", 认不出: `外贸客户要有手机号，这一行${号认不出话}` } as const;

const 参数前 = "(?:[^\\s;、]*?&)?phone=";
const 链接 = new RegExp(
  `(?:(?:https?:\\/\\/)?(?:www\\.)?(?:wa\\.me\\/|(?:api|web)\\.whatsapp\\.com\\/send\\/?\\?${参数前})|whatsapp:\\/\\/send\\/?\\?${参数前})(?:\\+|%2B)?([^\\s,;、/?&]+)[^\\s,;、]*`,
  "gi",
);
/** 前面已经有 7 位以上数字，空格后又起一个号（带 + 的、11 位国内手机号、11 位以上的整串）：两个号，拆开 */
const 又一个号 = /(?<=(?:\d[\s().-]*){7})(?:\s*\(?\s*(?=\+)|\s+(?=1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\d)|\d{11,}))/g;
/** 占位内容当空格（比之前去掉空白、标点，转小写） */
const 占位词 = /^(?:无|没有|暂无|未知|未填|未提供|不详|空|待补|同上|同左|na|none|null|nil|unknown|same|sameas(?:above|phone|mobile|wechat)|0+|(?:[和与跟]?(?:微信|手机|电话|whatsapp|wechat|wa)(?:号码|号)?)?(?:同号|相同|一样|一致)|同(?:微信|手机|电话|wechat)?(?:号码|号)?)$/;
/** 号旁边这几种叫法不算「别的字」 */
const 号的叫法 = /^(?:手机|电话|号码|号|联系方式|tel|telephone|phone|mobile|cell|whatsapp|wa)+$/i;
/** 一段里认出号以后剩下的字（「139…（周末回）」的「周末回」）；没有、是占位词或叫法回空串 */
function 号旁边的字(s: string): string {
  const 余 = s.replace(/[+\d]+/g, " ").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replace(/\s+/g, " ");
  const 纯 = 余.replace(/[^\p{L}]/gu, "").toLowerCase();
  return !纯 || 占位词.test(纯) || 号的叫法.test(纯) ? "" : 余;
}
const 位数 = (v: string) => v.replace(/\D/g, "").length;

/** 是不是 WhatsApp 的列（表头规整后比） */
export const 是WA列 = (表头: string): boolean => WA列.test(规整表头(表头));

/** 单独一段认成一个号；认不出回 null。写法和电话列一样（国内 11 位，国外带 +） */
function 认一个号(s: string): string | null {
  const 纯 = s.replace(/[\s().-]/g, "");
  // 没写 + 的裸数字满 11 位才当成「只差加号」：短的可能少了一位、没写国家码、是日期，补上 + 就成了别国的号
  if (/^\d{11,}$/.test(纯) && 只差加号(纯)) return `+${纯}`;
  if (号码粘着字母(s)) return null;
  const p = 查电话(s, { 必填: false });
  return p.ok && 号算数(p.phone) ? p.phone : null;
}

/**
 * 一格 WhatsApp 拆成四栏（输入 → 期望对照表：tests/ent-wa-phone.test.ts）：
 * - 号们 = 认出的手机号，去重
 * - 待核 = 认不出、但带 5 位以上数字的原文（调用方放备注待核对，不丢）
 * - 用户名 = WhatsApp 用户名，不能当联系方式
 * - 说明 = 别的文字（「周末才回」、写在号旁边的「Tom」），调用方放备注
 * 占位内容（-、无、N/A、同上、微信同号……）当空格，哪一栏都不进
 */
export function 认WA格(v: string): { 号们: string[]; 待核: string[]; 用户名: string[]; 说明: string[] } {
  const 出 = { 号们: [] as string[], 待核: [] as string[], 用户名: [] as string[], 说明: [] as string[] };
  // 链接里的号一定带国家码；链接里是名字的当用户名
  const t = 全角转半角(v)
    .replace(/^\s*'/, "")
    .replace(链接, (_, x: string) => (/^\d+$/.test(x) ? ` ; +${x} ; ` : ` ; @${x} ; `))
    .replace(/(?<![a-z0-9])n\s*\/\s*a(?![a-z0-9])/gi, " ");
  const 拆 = 拆出账号名(t);
  for (const x of 拆?.名们 ?? []) (位数(x) >= 5 ? 出.待核 : 出.用户名).push(x);
  for (const 原 of (拆 ? 拆.余 : t).replace(又一个号, " ; ").split(/[,;/、|\n]+/).map((x) => x.trim())) {
    const s = 原
      .replace(/^(?:whatsapp|wa)(?:号码|号|number)?(?![a-z0-9_@.])\s*:?\s*/i, "")
      .replace(/^00(?=[1-9])/, "+")
      .replace(/^(\+?\d[\d\s-]*)\.0+$/, "$1"); // Excel 把号存成数字的尾巴，先去掉再认
    if (!/[\p{L}\p{N}]/u.test(s) || 占位词.test(s.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase())) continue;
    const 号 = 认一个号(s);
    if (号 && !出.号们.includes(号)) 出.号们.push(号);
    // 认出一个以后还剩一串数字的（「139…或139…」）：原文也留着待核，不悄悄丢
    if (号 ? 位数(s) - 位数(号) >= 5 : 位数(s) >= 5) 出.待核.push(s);
    else if (号) 出.说明.push(...[号旁边的字(s)].filter(Boolean));
    else (/@/.test(s) || /[^\P{L}\p{Script=Han}]/u.test(s) ? 出.用户名 : 出.说明).push(s);
  }
  return 出;
}
