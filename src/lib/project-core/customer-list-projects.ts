/** 从 lib/project/customer-list-projects 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { 节点序号 } from "@/lib/project-core/nodes";
import { 企业版字典 } from "@/lib/project-core/stage-dict";

/** 页签、列表「当前节点」上写的节点：有结局写结局，异常写「异常 · 节点」（同客户详情项目区页签） */
export export const 节点字 = (p: { node: string; result: string | null }) => (p.result === "异常状态" ? `异常 · ${p.node}` : p.result ?? p.node);

/**
 * 一位客户有几个我能看的项目时，「当前节点」写哪一个（11-12 用户定「按第 1 种做」）：最近有动静的那个——
 * 「最近有动静」沿用项目看板、客户详情页签顺序的口径（Project.updatedAt，list.ts 默认序）；
 * 一样新的取节点更靠后的那个（nodes.ts 节点序号：线索 → 商机 → 订单、阶段里按字典顺序）
 */
export export function 最近有动静的<T extends { phase: string; node: string; result: string | null; updatedAt: Date }>(们: readonly T[]): T | null {
  let 选: T | null = null;
  for (const p of 们) {
    if (!选) { 选 = p; continue; }
    const 差 = p.updatedAt.getTime() - 选.updatedAt.getTime();
    if (差 > 0 || (差 === 0 && 节点序号(p, 企业版字典) > 节点序号(选, 企业版字典))) 选 = p;
  }
  return 选;
}
