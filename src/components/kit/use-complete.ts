"use client";
/** 标完成这一套（原待办抽屉 T-1092）：同一行点两下只发一次、没成写在行里、成了给撤销条 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { showUndo } from "@/components/UndoBar";
import { 给人看的错 } from "@/lib/action-error";

type 结果 = { ok: boolean; error?: string };

export function useComplete<T extends { id: string; 标题: string }>({ 勾, 成了, 撤了 }: {
  /** 写库：完成 = true 标完成，false 撤销 */
  勾: (x: T, 完成: boolean) => Promise<结果>;
  /** 标完成写成了：从清单里拿掉、要补的重取 */
  成了: (x: T) => void;
  /** 撤销写成了：重取 */
  撤了: () => void;
}) {
  const router = useRouter();
  const [错, set错] = useState<Record<string, string>>({});
  // 慢的时候同一行点两下只发一次：ref 挡当下这一下，state 管置灰
  const 在存 = useRef(new Set<string>());
  // 连点两下：头一下完成的那行一收走，下一行顶到手指下，第二下会把它也勾掉。0.4 秒内点到别的行不算
  const 上次点 = useRef(-1000);
  const [存着, set存着] = useState<ReadonlySet<string>>(() => new Set());
  const 记在存 = (id: string, 在: boolean) => {
    if (在) 在存.current.add(id);
    else 在存.current.delete(id);
    set存着(new Set(在存.current));
  };
  const 写 = (x: T, 完成: boolean) => 勾(x, 完成).catch((e): 结果 => ({ ok: false, error: 给人看的错(e, "没改成，再试一次") }));

  async function 完成(x: T) {
    const 现在 = performance.now(), 太近 = 现在 - 上次点.current < 400;
    上次点.current = 现在;
    if (太近 || 在存.current.has(x.id)) return;
    记在存(x.id, true);
    set错((m) => ({ ...m, [x.id]: "" }));
    const r = await 写(x, true);
    记在存(x.id, false);
    if (!r.ok) return set错((m) => ({ ...m, [x.id]: r.error || "没完成成，请再试一次" }));
    成了(x);
    showUndo({
      话: `已完成「${x.标题}」`,
      撤销: async () => {
        const u = await 写(x, false);
        if (u.ok) { 撤了(); router.refresh(); }
        return u;
      },
    });
    void window.desktopReminders?.刷新();
    router.refresh();
  }

  return { 存着, 错, 完成 };
}
