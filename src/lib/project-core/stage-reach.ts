/** 走到过的最远阶段和两个转化率（从 review/metrics 挪出，T-1706）。纯函数，底座也要用 */
import type { 转化 } from "@/lib/stat-types";

/** channel-stats.ts 的 统计用项目 里这几样 */
type 阶段项目 = { phase: string; 起步阶段?: string; 到过阶段们?: string[]; 补建?: boolean };

const 阶段序: Record<string, number> = { 线索: 0, 商机: 1, 订单: 2 };
const 序 = (阶段: string | null | undefined) => 阶段序[阶段 ?? ""] ?? 0;

/** 眼下阶段和日志里到过的，取最远。同 channel-stats.ts 最远阶段 */
export function 最远阶段(p: { phase: string; 到过阶段们?: string[] }): number {
  return Math.max(序(p.phase), ...(p.到过阶段们 ?? []).map(序));
}

/**
 * 线索→商机 / 商机→订单。同 channel-stats.ts 算转化：
 * 补建的（老客户补的潜客培育，project-core/system-created.ts）两个率的分子分母都不进，同 X³、数据页按人（T-1521）；
 * 商机→订单的分子只数现在在订单的（划出订单的不算）；只数从「线索」起步的进线索→商机；导入时直接落在商机 / 订单的不进这一步的分母。
 */
export function 渠道转化(项目们: readonly 阶段项目[]): { 线索转商机: 转化; 商机转订单: 转化 } {
  const 比 = (分子: number, 分母: number): 转化 => ({ 分子, 分母, 比例: 分母 > 0 ? 分子 / 分母 : null });
  let 线索起 = 0, 线索到商机 = 0, 商机底 = 0, 商机到订单 = 0;
  for (const p of 项目们) {
    if (p.补建) continue;
    const 起 = 序(p.起步阶段 ?? "线索");
    const 远 = Math.max(最远阶段(p), 起);
    if (起 === 0) {
      线索起++;
      if (远 >= 1) 线索到商机++;
    }
    if (起 <= 1 && 远 >= 1) {
      商机底++;
      if (p.phase === "订单") 商机到订单++; // 现在在订单才算，和成交额同一口径（T-0219）
    }
  }
  return { 线索转商机: 比(线索到商机, 线索起), 商机转订单: 比(商机到订单, 商机底) };
}

/** 转化率写成人话：null 写「—」；整数百分比，不到 1% 但不是 0 的写「<1%」 */
export function 转化率字(r: number | null): string {
  if (r == null) return "—";
  if (r > 0 && r < 0.01) return "<1%";
  return `${Math.round(r * 100)}%`;
}
