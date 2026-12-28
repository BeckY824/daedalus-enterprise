"use client";

/** 公海页脚后到的数，从 PoolView.tsx 搬出 */
import { useEffect, useState } from "react";
import { type 公海属性, type 快捷 } from "@/lib/enterprise/unified-pool";

/**
 * 页脚计数（UI-1208g 三.4）：只有客户行「共 N 位客户」；混着项目行「共 N 行（客户 X 位、项目 Y 个）」。数字都千分位，没有多余的中点或冒号
 * （原来是「N 位客户」「N 行：客户 X 位、项目 Y 个」，缺「共」，数字不分位）
 */
export type 公海计数 = {
  总数: number;
  分项: { 客户: number; 项目: number };
  快捷数: Record<快捷, number>;
  属性数: Record<公海属性 | "全部", number>;
  隐藏历史数: number;
  号码不全数?: number;
  本线数?: number;
  别线数?: number;
};
export type 一组 = { 态: "等" | "到" | "败"; 值?: 公海计数 };
export type 计数态 = { 池: 一组; 总: 一组 };
export type 到的类型 = { p: Promise<公海计数 | null>; 键?: { 池: string; 总: string }; 态: "到" | "败"; 值?: 公海计数 };
/**
 * 后到的数：到之前「等」（页面留固定宽空格）、取失败「败」（写「没取到」）；没给 计数 = 数在 props 里，不走这里。
 * 换了新 Promise 时按两把键各自判：键没变（保存后刷新、换排序、翻页）旧数留着，到了再换；键变了才回到「等」。
 * 池组 = 四个池的数、被隐藏数；总组 = 总数、入池方式的数、号码不全、本线 / 别线（见 Props.计数键）
 */
export function useLateCounts(p: Promise<公海计数 | null> | undefined, 键: { 池: string; 总: string } | undefined): 计数态 {
  const [到的, set到的] = useState<到的类型 | null>(null);
  const 池键 = 键?.池, 总键 = 键?.总;
  useEffect(() => {
    if (!p) return;
    let 还在 = true;
    const 键们 = 池键 === undefined || 总键 === undefined ? undefined : { 池: 池键, 总: 总键 };
    p.then((v) => 还在 && set到的(v ? { p, 键: 键们, 态: "到", 值: v } : { p, 键: 键们, 态: "败" }), () => 还在 && set到的({ p, 键: 键们, 态: "败" }));
    return () => {
      还在 = false;
    };
  }, [p, 池键, 总键]);
  if (!p) return { 池: { 态: "到" }, 总: { 态: "到" } };
  const 判 = (组: "池" | "总"): 一组 => {
    if (到的?.p === p) return { 态: 到的.态, 值: 到的.值 };
    const 现 = 组 === "池" ? 池键 : 总键;
    return 到的 && 到的.值 && 现 !== undefined && 到的.键?.[组] === 现 ? { 态: "到", 值: 到的.值 } : { 态: "等" };
  };
  return { 池: 判("池"), 总: 判("总") };
}
