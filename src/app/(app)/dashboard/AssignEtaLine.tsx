"use client";
/**
 * 首页一行「自动分配：按现在的数，前面约 N 条轮到你」（11-18 客户定第 1 题 A）：只给参加自动分配的销售画，别的人（null）不画。
 * 数在 lib/enterprise/assign-eta.ts 我的轮到（首页加载时现算）；系统里还没有一条分配记录时写「暂无法估算」。
 * 旁边注明是估算（指定分配、有人暂停或新同事加入都会让它变）。样式借首页待办那一行（home-cth-todo）
 *
 * 设计语言 H-A（11-21，H-新8）：不再整句加粗——粗的只有「自动分配：前面约 N 条轮到你」这一截（和别的待办「待回复客户 N 条」一样短），
 * 待补、估算说明挪到后面那截灰字
 */
import type { 轮到 } from "@/lib/enterprise/assign-eta";
import { SchemeChip, SchemeStatus } from "@/components/SchemeC";
import { 待补来源话 } from "@/lib/enterprise/lead-giveup-core";

/** 和 assign-eta.ts 估算说明 同一句（那边连着库，这里不 import 值） */
const 说明 = "这是估算：指定分配、有人暂停或新同事加入都会让它变";

export default function AssignEtaLine({ 轮到 }: { 轮到: 轮到 | null | undefined }) {
  if (!轮到) return null;
  const 头 = 轮到 === "暂无法估算" ? "暂无法估算" : 轮到.数 === 0 ? "下一条就轮到你" : `前面约 ${轮到.数} 条轮到你`;
  /** 待补：优先补给你（轻胶囊）；估算、规则说明收进 ⓘ（方案 C，12-07） */
  const 待补 = 轮到 !== "暂无法估算" && 轮到.待补 ? 待补来源话(轮到.待补, 轮到.放弃待补, 轮到.人工待补) : "";
  const 夜话 = 轮到 !== "暂无法估算" && 轮到.非日常 ? "夜间、休息日单独排" : "";
  const 说明们 = [轮到 === "暂无法估算" ? "还没有分配记录" : "", 夜话, 待补 ? `${待补}，优先补给你` : "", 说明].filter(Boolean).join(" · ");
  return (
    <SchemeStatus tone={轮到 === "暂无法估算" ? "idle" : 轮到.数 === 0 || 待补 ? "brand" : "idle"} testid="home-assign-eta" info={说明们}
      extra={待补 ? <SchemeChip kind="info" plain testid="home-assign-eta-fill">待补 {轮到 !== "暂无法估算" ? 轮到.待补 : 0} 条</SchemeChip> : undefined}>
      自动分配 · {头}{夜话 && `（${夜话}）`}
    </SchemeStatus>
  );
}
