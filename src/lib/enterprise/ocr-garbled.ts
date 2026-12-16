/**
 * 图片识字出来的乱码判断（T-0488 第 5 条）：判不出内容的字不进要点，宁可写「图片没读出文字」，不编。
 * 只看字符构成，不调模型：真文字里「字 / 字母 / 数字」占绝大多数、并且有连成串的内容；
 * 乱码多是符号碎片、替换符、单字散落、同一个字符重复刷屏。
 */
export const 图没读出话 = "图片没读出文字";

const 有义字 = /[\p{Script=Han}\p{L}\p{N}]/gu;

/** 整张图只有金额 / 数字（「1,111.11」「111,111.11 元」）：多 1 的数字长得像竖线，先放行 */
const 金额数字 = /^[¥￥$€£]?(\d{1,3}([,，]\d{3})+|\d{2,})(\.\d+)?(元|万元|万|美元|%)?$/;

export function 像乱码(原: string | null | undefined): boolean {
  const 字 = (原 ?? "").replace(/\s+/g, "");
  if (!字) return true;
  const 全 = [...字];
  if (金额数字.test(字)) return false;
  if (全.filter((c) => c === "�").length >= 2) return true;
  const 义 = (字.match(有义字) ?? []).length;
  if (义 / 全.length < 0.5) return true;
  // 竖线 / 标点 / 长得像竖线的字母占一大半（「||||||」「。。。。。」「lllll」）；正常字（哈哈哈、0000）不算
  const 次 = new Map<string, number>();
  for (const c of 全) 次.set(c, (次.get(c) ?? 0) + 1);
  const 像线 = 全.filter((c) => /[lI1|丨ｌＩ.。,，_\-—~]/.test(c)).length;
  if (全.length >= 6 && 像线 / 全.length > 0.6 && Math.max(...次.values()) / 全.length > 0.4) return true;
  // 一行一行 / 一段一段都是 1 个字的碎片（识图把噪点认成散字）：段数多、平均段长 ≤ 1.3
  const 段们 = (原 ?? "").split(/\s+/).filter(Boolean);
  if (段们.length >= 6 && 段们.reduce((s, x) => s + [...x].length, 0) / 段们.length <= 1.3) return true;
  return false;
}

/** 识图结果过一遍：像乱码当没认出（null） */
export const 去乱码 = (字: string | null | undefined): string | null => {
  const t = (字 ?? "").trim();
  return t && !像乱码(t) ? t : null;
};
