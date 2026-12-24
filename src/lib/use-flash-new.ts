import { useEffect, useRef } from "react";
import { 闪一下 } from "@/lib/flash";

/** 刚加的联系人：刷新回来、那一行（data-contact）画出来了才闪，只闪一次。页面上摆了几处就都闪 */
export function useFlashNew(id: string | null): void {
  const 闪过 = useRef<string | null>(null);
  useEffect(() => {
    if (!id || 闪过.current === id) return;
    const 们 = document.querySelectorAll<HTMLElement>(`[data-contact="${CSS.escape(id)}"]`);
    if (!们.length) return;
    闪过.current = id;
    们.forEach(闪一下);
  });
}
