/**
 * 手选分配方向和客户业务线标签相反（E-1245 / 1212A-70d）：前端不让选相反那条线，服务端同样拒（assign-actions）。
 * 输入 = 选中的客户里标了内贸 / 外贸各几位（没标的不计）；纯函数，转让框、批量转让框共用。
 */
import type { 线 } from "@/lib/biz-core/lead-assign";

export type 标签分布 = { 内贸: number; 外贸: number };
export type 方向限制结果 = {
  /** 每个方向被拦的原因；null = 能选 */
  拦: Record<线, string | null>;
  /** 选中的客户只标了一条线：就是它；没标或混着 = null */
  唯一线: 线 | null;
  /** 混着两条线时的整句话（各几位）；否则 null */
  混话: string | null;
};

export function 方向限制(分布: 标签分布): 方向限制结果 {
  const { 内贸, 外贸 } = 分布;
  if (内贸 > 0 && 外贸 > 0) {
    const 混话 = `选中的客户里标内贸 ${内贸} 位、外贸 ${外贸} 位，分配方向只能选一条线，请按业务线分开转`;
    return { 拦: { 内贸: 混话, 外贸: 混话 }, 唯一线: null, 混话 };
  }
  const 唯一: 线 | null = 内贸 > 0 ? "内贸" : 外贸 > 0 ? "外贸" : null;
  if (!唯一) return { 拦: { 内贸: null, 外贸: null }, 唯一线: null, 混话: null };
  const 数 = 唯一 === "内贸" ? 内贸 : 外贸;
  const 话 = 数 === 1 ? `这位客户标的是${唯一}` : `选中的 ${数} 位客户标的都是${唯一}`;
  const 另: 线 = 唯一 === "内贸" ? "外贸" : "内贸";
  return { 拦: { [唯一]: null, [另]: 话 } as Record<线, string | null>, 唯一线: 唯一, 混话: null };
}

/** 客户自己标的业务线（只认内贸 / 外贸；没标 / 暂不分配 / 非企业版 = null） */
export function 认标签线(x: string | null | undefined, 企业: boolean): 线 | null {
  return 企业 && (x === "内贸" || x === "外贸") ? x : null;
}

/** 一批客户各自标的线 → 各几位（没标的不计）。非企业版 = 没有分布（undefined，转让框不限） */
export function 线们分布(线们: readonly (string | null | undefined)[], 企业: boolean): 标签分布 | undefined {
  if (!企业) return undefined;
  const 数 = { 内贸: 0, 外贸: 0 };
  for (const x of 线们) { const l = 认标签线(x, true); if (l) 数[l]++; }
  return 数;
}
