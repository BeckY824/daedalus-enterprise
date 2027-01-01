/**
 * 导入写进客户备注的「第二个号」怎么拼、怎么认（T-1450）：两头用同一份常量。纯函数。
 * 只认系统写的句式：迁移导入的「另一个电话：…」「另一个 WhatsApp：…」；客户页导入把手机号那一格原样记成
 * 「手机号：甲/乙」（表头是认得出的手机号表头）。人随手写的别家号码（「他朋友电话 139…」）不算
 */
import { 格里的号, 号码粘着字母 } from "@/lib/phone";

export const 另一个电话头 = "另一个电话";
export const 另一个WA头 = "另一个 WhatsApp";
export const 手机号别名 = ["手机号", "手机", "电话", "联系电话", "联系方式", "手机号码", "电话号码", "mobile", "phone", "tel", "telephone", "联系人电话", "联系人手机", "联系人手机号"];

const 单号头 = [另一个电话头, 另一个WA头];
const 原格头 = 手机号别名.flatMap((a) => [a, `${a}*`]);
/** 库里先用这几段话筛出备注，再拆号：不把全部备注拉进内存 */
export const 备注号话 = [...单号头, ...原格头].map((h) => `${h}：`);

/** 这个表头记下的手机号原格，备注号 认得出（认不出的另记一行 另一个电话） */
export const 认得出的表头 = (头: string) => 原格头.includes(头.toLowerCase());

/** 「微信同号」「本人」说的还是这位客户，不算夹着字 */
const 去本人话 = (格: string) => 格.replace(/微信同号|同微信|微信|WhatsApp|本人|手机号?/gi, "");
/** 格里只有号码和分隔符；夹着字（「甲，他朋友 乙」「甲；前台 0755…」）的说不清是谁的号 */
const 纯号格 = (格: string) => !/[^\d０-９\s+＋\-()（）.－—–,，;；/／、|｜]/.test(去本人话(格));
/** 名单里也装着这位客户号码的列：手机号别名，加座机、备用电话、手机号2 这类；「介绍人电话」「前台电话」不算，
    「公司电话」「办公电话」多半是总机（同公司几位都填它），也不算 */
const 电话列 = /^(?:(?:备用|其他|其它|第二|另一个|固定)?(?:手机号码?|手机|电话号码?|电话|座机|固话|联系电话|联系方式))[2-9二三]?\*?$/;

/** 备注里「表头：…」这一行装的是不是这位的号（导入打码号时靠它找原来的真号，T-1509）；「电话原文」「电话（待核对）」也是 */
export const 是号行头 = (头: string): boolean => {
  const 名 = 头.trim().replace(/原文$|（待核对）$/, "");
  return 单号头.includes(名) || 认得出的表头(名) || 电话列.test(名);
};

/** 客户页导入：这一列要另记哪几行「另一个电话：…」（备注号 自己认得出的不重复记；主号不记） */
export function 另记的号(头: string, 写: string, 对上电话: boolean, 主号: string | undefined): string[] {
  const 名 = 头.trim().toLowerCase();
  if (!对上电话 && !认得出的表头(名) && !电话列.test(名)) return [];
  if (!纯号格(写)) return []; // 夹着字的说不清是谁的号，原话已在备注里
  const 号们 = 格里的号(写);
  if (认得出的表头(名) && 号们.length > 1) return [];
  return 号们.filter((x) => x !== 主号).map((x) => `${另一个电话头}：${x}`);
}

export function 备注号(remark: string | null | undefined): string[] {
  const 行 = (remark ?? "").split("\n").map((x) => x.trim());
  return 行.flatMap((x, i) => {
    const m = /^([^：]+)：(.*)$/.exec(x);
    if (!m) return [];
    if (单号头.includes(m[1])) return 格里的号(m[2]);
    if (!认得出的表头(m[1])) return [];
    // 格里换行分开的号：下面紧跟的纯号码行是同一格
    let 格 = m[2];
    for (let j = i + 1; j < 行.length && /^[+＋]?[\d\s\-()（）]+$/.test(行[j]); j++) 格 += `\n${行[j]}`;
    const 号们 = 格里的号(格);
    return 号们.length > 1 && 纯号格(格) ? 号们 : []; // 只有一个号的就是主号，已经在联系人上
  });
}

/** 迁移导入：一段里空格分开的几个号拆开，和客户页导入同一个 格里的号；号码以外还有字的交给 带字 记原文 */
export function 拆空格号(段们: string[], 带字: (原: string, 号: string) => void): string[] {
  return 段们.flatMap((x) => {
    const 号们 = 号码粘着字母(x) ? [] : 格里的号(x);
    if (号们.length < 2) return [x];
    if (/[^\d０-９\s+＋\-()（）.－—–]/.test(x)) 带字(x, 号们.join("、"));
    return 号们;
  });
}
