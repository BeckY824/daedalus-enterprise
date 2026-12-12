/**
 * 把一段文字里的钱数抹成「[金额]」（1213A 审后修）：复盘卡 / 战前速览送模型前，给「被遮金额」的人看的沟通原文先过一遍，
 * 不然沟通里写的报价、定金经模型原样回到界面。仓库里没有现成的文字抹金额函数（amount-mask.ts 只管结构化字段，脱敏 / 抹联系方式保留金额），所以放这里。
 * 只抹带货币单位 / 货币符号 / 金额关键词的数；日期、电话（别处已抹）、纯数字编号不动。
 */
const 数 = "\\d[\\d,]*(?:\\.\\d+)?";
const 中文数 = "[零〇一二三四五六七八九十百千两]+";
const 金额们: RegExp[] = [
  new RegExp(`(?:USD|RMB|CNY|EUR|GBP|usd|rmb|美元|美金|人民币)\\s*${数}\\s*(?:万|千|亿|k|K|w|W)?`, "g"),
  new RegExp(`[¥￥$＄€£]\\s*${数}\\s*(?:万|千|亿|k|K|w|W)?`, "g"),
  new RegExp(`(?:报价|价格|价钱|金额|预算|合同额|合同金额|定金|订金|首付|尾款|余款|回款|底价|折后价|总价|单价|费用|佣金|提成|居间费)\\s*[:：=为是约共]?\\s*${数}\\s*(?:万|千|亿|k|K|w|W|元|块)?`, "g"),
  new RegExp(`${数}\\s*(?:万元|万块|万|千元|千块|千|亿元|亿|元|块钱|块|美元|美金|美刀|刀|欧元|英镑|RMB|CNY|USD|EUR|GBP|rmb|usd|k|K|w|W)(?![A-Za-z一-鿿])`, "g"),
  new RegExp(`${中文数}\\s*(?:万元|万块|万|千元|千块|亿元|亿|元|块钱|块)`, "g"),
];

export function 抹金额(s: string): string;
export function 抹金额<T extends string | null | undefined>(s: T): T;
export function 抹金额(s: string | null | undefined): string | null | undefined {
  if (!s) return s;
  let 出 = s;
  for (const re of 金额们) 出 = 出.replace(re, "[金额]");
  return 出;
}
