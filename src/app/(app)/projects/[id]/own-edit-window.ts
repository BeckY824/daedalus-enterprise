"use client";

import { useEffect, useState } from "react";

/**
 * 记录人本人限时改（11-19）：给每条的「能改到几点」，返回判一条现在还能不能改，和 钟差（服务器钟 − 本机钟，毫秒）。
 * 服务端渲染和首帧一律当不能改（钟不一样，免得水合对不上），挂上以后按「本机钟 + 钟差」判（低-1：本机钟不准也按服务器的 30 分钟收），
 * 最早那个到点时重渲一次把「修改」收起。钟差按拿到页面那一刻量（服务器现在 没给 = 0），刷新页面重量
 */
export function useOwnEditWindow(到点们: readonly (string | undefined)[], 服务器现在?: string): { 能改: (到?: string) => boolean; 钟差: number } {
  const [量过, set量过] = useState<{ 现在: number; 差: number; 按: string | undefined } | null>(null);
  const 键 = 到点们.filter(Boolean).join("|");
  useEffect(() => {
    // 首帧挂上（或换了一页数据）就量一次钟差；之后只在下一个还没过的点到了再量
    if (量过 === null || 量过.按 !== 服务器现在) {
      const t = setTimeout(() => { const 差 = 服务器现在 ? Date.parse(服务器现在) - Date.now() : 0; set量过({ 现在: Date.now() + 差, 差, 按: 服务器现在 }); }, 0);
      return () => clearTimeout(t);
    }
    const 下一个 = 键 ? 键.split("|").map((x) => Date.parse(x)).filter((t) => t > 量过.现在).sort((a, b) => a - b)[0] : undefined;
    if (下一个 === undefined) return;
    const t = setTimeout(() => set量过({ ...量过, 现在: Date.now() + 量过.差 }), Math.min(下一个 - (Date.now() + 量过.差) + 200, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [键, 量过, 服务器现在]);
  return { 能改: (到) => !!到 && 量过 !== null && 量过.现在 <= Date.parse(到), 钟差: 量过?.差 ?? 0 };
}
