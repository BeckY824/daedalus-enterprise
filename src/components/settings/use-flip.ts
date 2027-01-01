"use client";

import { useRef, useState } from "react";

type 拨过 = { 基于: boolean; 开: boolean; 号: number; 存完: boolean };

/**
 * 开关先变再存（U408）：点下去立刻显示拨后的样子；存不上（回 false / { ok:false } / 抛错）撤回到页面上的真值，错话由调用处说。
 * 还在存的：按最后一次拨的显示。存完的：页面数据还没换就按它显示，一换就丢掉、听页面的。
 * 有后果框的开关：把「拨」包在确认键的 做 里面，取消就什么都不变。键 = 一个组件里不止一颗开关时区分用
 */
export function useFlip() {
  const [拨了, set拨了] = useState<Record<string, 拨过>>({});
  const 号 = useRef(0);
  const 去掉 = (m: Record<string, 拨过>, 键: string) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== 键));
  const 显 = (真: boolean, 键 = ""): boolean => {
    const x = 拨了[键];
    if (!x) return 真;
    if (x.存完 && x.基于 !== 真) { set拨了((m) => 去掉(m, 键)); return 真; }
    return x.开;
  };
  async function 拨<T>(真: boolean, 开: boolean, 存: () => Promise<T>, 键 = ""): Promise<T> {
    const n = ++号.current;
    set拨了((m) => ({ ...m, [键]: { 基于: 真, 开, 号: n, 存完: false } }));
    // 只收最后一次的：前面那次晚回来，不能盖掉后拨的
    const 收 = (成了: boolean) => set拨了((m) => (m[键]?.号 !== n ? m : 成了 ? { ...m, [键]: { ...m[键]!, 存完: true } } : 去掉(m, 键)));
    try {
      const r = await 存();
      收(!(r === false || (r as { ok?: boolean } | null | undefined)?.ok === false));
      return r;
    } catch (出错) {
      收(false);
      throw 出错;
    }
  }
  return [显, 拨] as const;
}
