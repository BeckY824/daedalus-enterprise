/** 试跑时整行写不进的：同一个原因一句，写明是哪几行（页面上「写不进 N」要看得到为什么） */
import type { 失败明细 } from "./apply";

const 列几行 = 20;
const 列几种 = 10;

export function 写不进提醒(明细: 失败明细[]): string[] {
  const 组 = new Map<string, string[]>();
  for (const x of 明细) 组.set(x.原因, [...(组.get(x.原因) ?? []), x.行号 ? `${x.出处 ? `${x.出处} ` : ""}第 ${x.行号} 行` : `${x.出处 ? `${x.出处} ` : ""}${x.外部ID}`]);
  const 句们 = [...组].slice(0, 列几种).map(([原因, 行]) => `写不进 ${行.length} 条（${行.slice(0, 列几行).join("、")}${行.length > 列几行 ? " 等" : ""}）：${原因}`);
  return 组.size > 列几种 ? [...句们, `还有 ${组.size - 列几种} 种原因没列，正式导入后在批次列表里展开看`] : 句们;
}
