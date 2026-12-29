/**
 * 导入名单里手机号那格是占位假号（十一个 1、一串 0、顺序数字，T-1448；和搬家导入 clean.ts 的 丢占位 一样）：
 * 不写进去、不拿来认老客户；同一格另有真号就用真号。纯函数，不查库
 */
import { 是占位号 } from "../placeholder-phone";
import { 全角数字转半角 } from "../fullwidth";
import { 规整手机号 } from "../phone";

const 没写 = "占位号码（全同数字、一串 0 或顺序数字），没写进去、不拿来查重";
const 占位字 = "占位号码";

/** 这一行没有别的可认、进不来时怎么说；和占位号无关 = null */
export function 占位原因(问题: readonly { 字段: string; 说法: string }[]): string | null {
  const 混着 = 问题.some((q) => (q.字段 === "phone" || q.字段 === "whatsapp") && q.说法.includes(`里有${占位字}`));
  if (问题.some((q) => q.说法.includes(`是${没写}`))) return "电话是占位号码，请改成真实号码";
  return 混着 ? "号码里混着占位号码，请只留真实号码" : null;
}

/** 用空格隔开的「占位号 真号」规整出来连成一长串，按段再认一次；够一个整号的段才算，免得把分机、号码的一截认成占位 */
const 只数字 = (x: string): string => 全角数字转半角(x).replace(/\D/g, "");
const 分段 = (v: string): string[] => v.split(/[\s,，;；/／、]+/);
const 够长占位 = (x: string): boolean => 只数字(x).length >= 10 && 是占位号(x);
const 夹着占位 = (v: string): boolean => 分段(v).some(够长占位);

/** v = 这一格原文，n = 规整出来的号，真号 = 同格里第一个真号；不是占位号 = null */
export function 占位格(v: string, n: string, 真号: string | undefined): { 说法: string; 严重: "照收" | "留空" } | null {
  if (!是占位号(n) && !是占位号(v) && !夹着占位(v)) return null;
  return { 说法: `电话「${v}」${真号 || !是占位号(v) ? "里有" : "是"}${没写}${真号 ? `；按 ${真号} 导入` : ""}`, 严重: 真号 ? "照收" : "留空" };
}

/** 「占位号 / 带字母的微信号」拆出来的电话：占位的、和占位号连成一串的不要，同格另有真号用真号 */
export const 去占位 = (phone: string | undefined, 真号: string | undefined, v: string): string | undefined => (phone && (是占位号(phone) || !同格真号(v, [phone]).length) ? 真号 : phone);

/** 同格的真号：和占位号连成一串的（「占位号 +1 …」规整时会连起来）不算。没有占位号的格子原样给回 */
export function 同格真号(v: string, 号们: string[]): string[] {
  const 占位段 = 分段(v).filter(够长占位).map(只数字);
  if (占位段.length) return 号们.filter((x) => !占位段.some((d) => 只数字(x).includes(d)));
  return 是占位号(规整手机号(v)) ? 号们.filter((x) => 只数字(x).length <= 15) : 号们;
}

/**
 * WhatsApp 那一列：整格就是占位号的不写、不并进备注（全 = true）；和别的号、别的字混写的整格留空、原文并进备注，
 * 不替人挑一个——挑了，同格其余的字就丢了。没有占位号 = null
 */
export function 占位WA格(v: string): { 全: boolean; 说法: string; 严重: "留空" | "用默认" } | null {
  if (是占位号(v)) return { 全: true, 说法: `WhatsApp「${v}」是${没写}`, 严重: "留空" };
  return 夹着占位(v) ? { 全: false, 说法: `WhatsApp「${v}」里有${占位字}，这一格留空，原文并进备注`, 严重: "用默认" } : null;
}

/** 整格就是占位号（没有别的字）：丢了也没丢信息，不并进备注 */
export const 整格占位 = (v: string): boolean => 是占位号(v);
