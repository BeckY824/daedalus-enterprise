"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** 离职交接页卡片上的提交：忙锁、卡顶的没成原因和回执 */
export function useHandoverDo() {
  const router = useRouter();
  /** 没交成 / 没撤回成的原因：写在卡顶就地（g.save：不弹顶部提示）；成了不提示，行里直接变「等 X 确认」 */
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙] = useState<string | null>(null);
  /** 发起成了要写的回执：「全部交给」交了几位客户、几个项目（T-1752），或有留下 / 跳过的；下一笔开始就清掉 */
  const [回执, set回执] = useState<string | null>(null);

  /** 成了回 { ok:true }（行里自己变「等 X 确认」/ 回到可交，不弹提示）；没成原因写在卡顶，也回给调用的确认组件 */
  async function 做(key: string, f: () => Promise<{ ok: true; message?: string; 留别线?: number; 跳过?: number } | { ok: false; error: string }>, 报 = false): Promise<{ ok: boolean; error?: string }> {
    if (忙) return { ok: false, error: "上一笔还在办，稍等" };
    set忙(key);
    set错(null);
    set回执(null);
    try {
      const r = await f();
      if (r.ok) { if ((报 || r.留别线 || r.跳过) && r.message) set回执(r.message); router.refresh(); return { ok: true }; }
      set错(r.error);
      return r;
    } catch {
      set错("没交成，刷新再试");
      return { ok: false, error: "没交成，刷新再试" };
    } finally {
      set忙(null);
    }
  }

  return { 错, 忙, 回执, 做 };
}
