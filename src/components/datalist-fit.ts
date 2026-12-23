import type { 列 } from "./DataList";
import { 列键 } from "./DataListCards";

/**
 * 框放不下全部列时（收窄过还放不下）的摆法（T-0909）：
 *   - 写了 放不下靠前 的列挪到那一列后面（那一列没摆就挪到名字列后面），不横滚就看得全；
 *   - 右边固定的列不再钉住：钉着会盖住还没滚到的列。
 * 放得下、手机宽、还没量到框宽：原样返回。算的是列定义的宽，不看排完的位置，所以不会来回跳
 */
export function 放不下重排<T extends { id: string }, C extends 列<T>>(列们: C[], 框宽: number | null, 勾选宽: number, 在: (c: C) => boolean): C[] {
  if (框宽 === null || !列们.some((c) => c.放不下靠前)) return 列们;
  const 需 = 列们.filter(在).reduce((a, c) => a + (typeof c.width === "number" ? c.width : 120), 勾选宽);
  if (需 <= 框宽) return 列们;
  const 不钉 = 列们.map((c) => (c.fixed === "right" || c.fixed === "end" ? { ...c, fixed: undefined } : c));
  const 挪 = 不钉.filter((c) => c.放不下靠前), 剩 = 不钉.filter((c) => !c.放不下靠前);
  const 后 = Math.max(0, 剩.findIndex((c) => 列键(c) === 挪[0].放不下靠前)) + 1;
  return [...剩.slice(0, 后), ...挪, ...剩.slice(后)];
}
