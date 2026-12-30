/**
 * 客户列表「联系电话」列宽（L-新8 / UI-08）：号码不被省略号截掉，列宽按这一页最长的号码给。
 * 格子里实际占的：号码文字 + 文字与复制键间隙 2 + 复制键 20 + 格子左右留白（theme.ts Table.cellPaddingInline 14 × 2）；
 * 原先只留 16 + 22 + 6 + 2 = 46（余量 4：实测数字约 8.55 / 字，估算 8.7 本身还多留一点），比留白 + 键 + 间隙（28 + 20 + 2 = 50）还少 4，最长那行的号码在偏宽字体下被截（3703 真实默认字体、1280 / 1366 / 1440 三档个别行）。
 */
export const 电话格留白 = 14 * 2;
export const 电话复制键占 = 20 + 2;
/** 字体比估算宽一点点时的余量 */
export const 电话宽余量 = 4;
export const 电话最小宽 = 150;
export const 电话封顶宽 = 260;
/** 判断整张表放不放得下时用的写死的宽（T-0909）：16 位号码（带 + 和空格）放得下；不跟这一页的号码走，列序才不跳 */
export const 电话判断宽 = 200;

/** 数字、+、空格按 8.7，中文 / 全角 14 */
export function 号码文字估宽(号: string): number {
  return [...号].reduce((w, c) => w + (/[　-鿿＀-￯]/.test(c) ? 14 : 8.7), 0);
}

export function 电话列宽(号们: readonly (string | null | undefined)[]): number {
  const 最长 = Math.max(0, ...号们.map((p) => 号码文字估宽(p ?? "")));
  return Math.min(电话封顶宽, Math.max(电话最小宽, Math.ceil(最长) + 电话格留白 + 电话复制键占 + 电话宽余量));
}
