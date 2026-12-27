import { useEffect, useState } from "react";

/** 公海批量领取：「确认领取」刚出现的一小会儿不收点击——它和「领取」都在最右，连点两下会越过确认。批备 = 已经可以点的那一批的键 */
export function useBatchReady(批问: string | null) {
  const [批备, set批备] = useState<string | null>(null);
  useEffect(() => {
    if (批问 === null) return;
    const t = setTimeout(() => set批备(批问), 400);
    return () => clearTimeout(t);
  }, [批问]);
  return [批备, set批备] as const;
}
