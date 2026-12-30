"use client";
/** 发货待办页顶上：自己还没读的「取消了，先停下」「又改回进行中，接着办」、客户退回和记错的更正（T-1717），一条一颗「知道了」（T-1506） */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import { useViewAs } from "@/components/ViewAsContext";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 连着才刷新 } from "@/lib/refresh-online";
import { 知道停下了动作 } from "@/packs/finance/ui/shipping/stop-actions";

export default function StopNotices({ 行们 }: { 行们: { id: string; title: string; 接着?: boolean }[] }) {
  const router = useRouter();
  const 看 = useViewAs();
  const [忙, set忙] = useState<string | null>(null);
  const [知道了, set知道了] = useState<readonly string[]>([]);
  const [错, set错] = useState<{ id: string; 字: string } | null>(null);

  const 点 = async (id: string) => {
    set忙(id);
    set错(null);
    let 抛: unknown;
    try {
      const r = await 知道停下了动作(id);
      if (r.ok) set知道了((x) => [...x, id]);
      else set错({ id, 字: r.error ?? 没说原因 });
    } catch (e) {
      抛 = e;
      set错({ id, 字: 给人看的错(e, 没说原因, "保存") });
    } finally {
      set忙(null);
      连着才刷新(router, 抛);
    }
  };

  return 行们.filter((x) => !知道了.includes(x.id)).map((x) => (
    <div key={x.id} className="ship-stop sc-bar-multi">
      <SchemeBar kind={x.接着 ? "info" : "warn"} label={x.接着 ? "接着办" : "注意"} role={x.接着 ? "status" : "alert"} sub={错?.id === x.id ? <span className="slist-err">{错.字}</span> : undefined}
        actions={看 ? undefined : <SchemeAct disabled={!!忙} onClick={() => void 点(x.id)}>知道了</SchemeAct>}>{x.title}</SchemeBar>
    </div>
  ));
}
