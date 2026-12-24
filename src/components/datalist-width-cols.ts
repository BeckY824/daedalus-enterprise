"use client";

import { useCallback, useMemo } from "react";
import { 手选记号, 记手选, 切换后存 } from "@/lib/list-select";
import { useNarrow } from "@/lib/roster";

type 档 = boolean | "窄" | undefined;

/**
 * DataList 的「默认态按宽收」：页面 CSS 收起某几列的宽度段里，人没自己勾过的那几列实际看不见
 * （一列都没动过，或存的是「只记手选」那种；老的整份设置不收）。
 * 勾 / 取消一列只记这一列（记手选），自动收起的不进存档，换到宽屏照宽屏默认出（T-1097）
 */
export function useWidthCols({ 按宽收, 存的, 管理员设过 }: { 按宽收?: { 查询: string; 窄?: { 查询: string } }; 存的: readonly string[] | null; 管理员设过: boolean }) {
  const 收中 = useNarrow(按宽收?.查询 ?? "not all");
  const 收窄 = useNarrow(按宽收?.窄?.查询 ?? "not all");
  const 只记手选 = 存的 ? 存的.includes(手选记号) : !!按宽收;
  const 默认态 = (存的 === null || 只记手选) && !管理员设过; // 管理员设过默认列：显示的就是管理员那一套，不按宽收（类名、宽度扣减、「列」菜单的勾同一个条件）
  const 手选了 = useMemo(() => new Set(只记手选 ? (存的 ?? []).map((k) => k.replace(/^-/, "")) : []), [只记手选, 存的]);
  /** 这一列（按存键）在哪一档收；自己勾过的不收 */
  const 收档 = useCallback((键: string, 原: 档): 档 => (手选了.has(键) ? undefined : 原), [手选了]);
  /** 勾 / 取消一列之后要存的那份；看得见 = 眼下菜单上勾着的，补藏 = 管理员设过默认列、第一次调时要一起记藏的 */
  const 切后 = (看得见: readonly string[], 键: string, 显示: boolean, 补藏: readonly string[]) => {
    if (只记手选) return 记手选(存的, 键, 显示);
    const 结果 = 切换后存(看得见, 存的, 键, 显示);
    return [...结果, ...补藏.filter((x) => !结果.includes(x) && !结果.includes(`-${x}`)).map((x) => `-${x}`)];
  };
  return { 被收中: !!按宽收 && 默认态 && 收中, 收窄, 默认态, 收档, 切后 };
}
