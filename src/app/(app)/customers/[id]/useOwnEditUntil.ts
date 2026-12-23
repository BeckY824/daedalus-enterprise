import { useEffect, useState } from "react";

/**
 * 本人限时改到点（ISO）：挂上以后按本机钟判，到点重渲一次收起；首帧当不能改（服务端渲染和首帧钟不一样，免得水合对不上）。
 * 服务端 saveFollowUp 照 本人限时改挡 核 30 分钟，本机钟不准顶多摆着点了说过时
 */
export function useOwnEditUntil(到?: string): boolean {
  const [现在, set现在] = useState<number | null>(null);
  useEffect(() => {
    if (!到) return;
    const 量 = () => set现在(Date.now());
    const 先量 = setTimeout(量, 0);
    const 剩 = Date.parse(到) - Date.now();
    const 到点 = 剩 > 0 ? setTimeout(量, Math.min(剩 + 200, 2 ** 31 - 1)) : undefined;
    return () => { clearTimeout(先量); if (到点) clearTimeout(到点); };
  }, [到]);
  return !!到 && 现在 !== null && 现在 <= Date.parse(到);
}
