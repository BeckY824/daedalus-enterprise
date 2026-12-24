"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { App, Button, Space } from "antd";
import { useNavGo } from "@/lib/nav-pending";
import { 接力链接, 记接力, 读接力, 挑下一位, type 接力 } from "@/lib/next-due";

/** 取不到（断网、登录过期）给 null */
async function 取ids(query = ""): Promise<string[] | null> {
  try {
    const r = await fetch(`/api/customers/due-next${query}`, { cache: "no-store" });
    return r.ok ? ((await r.json()) as { ids: string[] }).ids : null;
  } catch {
    return null;
  }
}

/** 列表行上的「记沟通」：记下这一趟的次序再进记录页 */
function DueButton({ id, 名 }: { id: string; 名: string }) {
  const 去 = useNavGo();
  const [取着, set取着] = useState(false);
  return (
    <Button className="row-act" type="link" size="small" aria-label={`记沟通 ${名}`} loading={取着 || 去.pending}
      onClick={async (e) => {
        e.stopPropagation();
        set取着(true);
        const 从 = window.location.pathname + window.location.search;
        记接力({ 从, 队: (await 取ids(`?href=${encodeURIComponent(从)}`)) ?? [id], 记了: [] });
        set取着(false);
        去.push(接力链接(id));
      }}>记沟通</Button>
  );
}

/** 「我待跟的」时给操作列（key = action）前面添一颗「记沟通」；叫 = false 原样 */
export function 带记沟通<R extends { id: string }, C extends { key?: unknown; render?: (v: never, r: R, i: number) => unknown }>(列们: C[], 叫: false | ((r: R) => string)): C[] {
  if (!叫) return 列们;
  return 列们.map((列) => {
    const 原 = 列.render;
    if (列.key !== "action" || !原) return 列;
    return { ...列, render: (v: never, r: R, i: number) => <Space size={2}><DueButton id={r.id} 名={叫(r)} />{原(v, r, i) as ReactNode}</Space> };
  });
}

/**
 * 记录页这一头：地址上带 next=1 进来的才算在接力里。
 * 记完() = 存上了；跳过 = 先不填；关了() = 没存就关框，回列表。存失败不会走到这里，页面和草稿都不动
 */
export function useNextDue(customerId: string, 去: (href: string) => void) {
  const 趟 = useRef<接力 | null>(null);
  const [在接, set在接] = useState(false);
  const { message } = App.useApp();
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("next") !== "1") return;
    趟.current = 读接力();
    set在接(!!趟.current);
  }, []);
  /** 取走这一趟：之后的存 / 关 / 跳过都不再动 */
  const 取走 = () => {
    const r = 趟.current;
    趟.current = null;
    set在接(false);
    return r;
  };
  const 下一位 = async (记了: boolean) => {
    const r = 取走();
    if (!r) return;
    const 还要 = await 取ids();
    if (!还要) return 去(r.从);
    const 记过 = 记了 ? [...r.记了, customerId] : r.记了;
    const { 下, 漏 } = 挑下一位(r.队, customerId, new Set(还要), 记过);
    if (下) {
      记接力({ ...r, 记了: 记过 });
      return 去(接力链接(下));
    }
    if (漏) void message.info(`到最后一位了，还有 ${漏} 位跳过没记`);
    else void message.success("都跟完了");
    去(r.从);
  };
  return {
    记完: () => void 下一位(true),
    跳过: 在接 ? () => void 下一位(false) : undefined,
    关了: () => {
      const r = 取走();
      if (r) 去(r.从);
    },
  };
}
