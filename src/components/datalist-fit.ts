import type { Key } from "react";

/** 只用到列定义里的这几项；DataList 加工过的列（换过表头、排序）也传得进来 */
type 摆的列 = { key?: Key; dataIndex?: unknown; width?: number | string; fixed?: unknown; 最小宽?: number; 判断宽?: number; 放不下靠前?: string };
const 键 = (c: 摆的列) => String(c.key ?? c.dataIndex);
/** 勾选列有没有也看这一页的数据，判断时一律算上 */
const 勾选宽 = 32;
/** 紧跟钉住的名字列时，左边要让出渐隐（21-1208.css，32）：挪来的第一列加宽这么多，字和按钮照旧放得下 */
const 让渐隐 = 26;

/**
 * 框放不下全部列时（收窄过还放不下）的摆法（T-0909）：
 *   - 写了 放不下靠前 的列挪到那一列后面（那一列没摆就挪到名字列后面），不横滚就看得全；
 *   - 右边固定的列不再钉住：钉着会盖住还没滚到的列。
 * 放得下、手机宽、还没量到框宽：原样返回。
 * 放不放得下只看列定义：宽跟着这一页数据变的列写 判断宽（写死的数），缩 时其余按 最小宽 算，翻页、筛选列序不跳
 */
export function 放不下重排<C extends 摆的列>(列们: C[], 框宽: number | null, 缩: boolean, 在: (c: C) => boolean): C[] {
  if (框宽 === null || !列们.some((c) => c.放不下靠前)) return 列们;
  const 判宽 = (c: C) => c.判断宽 ?? (缩 ? c.最小宽 : undefined) ?? (typeof c.width === "number" ? c.width : 120);
  if (列们.filter(在).reduce((a, c) => a + 判宽(c), 勾选宽) <= 框宽) return 列们;
  const 不钉 = 列们.map((c) => (c.fixed === "right" || c.fixed === "end" ? { ...c, fixed: undefined } : c));
  const 挪 = 不钉.filter((c) => c.放不下靠前), 剩 = 不钉.filter((c) => !c.放不下靠前);
  const 后 = Math.max(0, 剩.findIndex((c) => 键(c) === 挪[0].放不下靠前));
  const 首 = 挪[0];
  // 最小宽 一起加：DataList 重排完才收窄，加的这一截由别的列让出来，不把表撑出横滚
  if (剩[后]?.fixed && typeof 首.width === "number") 挪[0] = { ...首, width: 首.width + 让渐隐, ...(typeof 首.最小宽 === "number" ? { 最小宽: 首.最小宽 + 让渐隐 } : {}) };
  return [...剩.slice(0, 后 + 1), ...挪, ...剩.slice(后 + 1)];
}
