/** 短句AI看意思的开关键和挂到词表上的读法（纯函数，T-1798） */
import { 规则, 开关值开着 } from "@/lib/biz-core/rules-table";

export const 短句起键 = "enterprise.short_judge.since";

/** 判定词表要读的两行：开关、启用时刻 */
export const 短句键们: readonly string[] = [规则.短句AI看意思.key, 短句起键];

/** 开关开着且有启用时刻，才在词表上挂 短句送AI 和 短句起（不可枚举）；时刻没存 / 存坏了照关着算 */
export function 挂短句(表: object, 行们: readonly { key: string; value: string }[]): void {
  const [开, 时] = 短句键们.map((键) => 行们.find((x) => x.key === 键)?.value);
  if (!开关值开着(开) || !时) return;
  let 起: Date;
  try { 起 = new Date(JSON.parse(时) ?? NaN); } catch { return; }
  if (Number.isNaN(起.getTime())) return;
  Object.defineProperties(表, { 短句送AI: { value: true }, 短句起: { value: 起 } });
}
