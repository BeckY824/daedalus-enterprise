"use client";
/** 勾上老单一次点完（T-1056）；逐单回结果，没成的留在原地写原话 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { useRouter } from "next/navigation";
import { 连着才刷新 } from "@/lib/refresh-online";
import { Button, Checkbox, Input } from "antd";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import type { 可点的单 } from "@/packs/finance/lib/board/pre-shipped-list";
import { 批量开通前已发货动作 } from "@/packs/finance/ui/projects/id/finance/shipment-actions";

export default function PreShippedList({ 单们 }: { 单们: 可点的单[] }) {
  const router = useRouter();
  const 看 = useViewAs();
  const [勾, set勾] = useState<string[]>([]);
  const [日, set日] = useState("");
  const [忙, set忙] = useState(false);
  const [没成, set没成] = useState<Record<string, string>>({});
  const [话, set话] = useState<string | null>(null);
  // 刷新后已经不在列表里的勾不算数
  const 选 = 单们.filter((x) => 勾.includes(x.id)).map((x) => x.id);

  const 办 = async () => {
    set忙(true);
    set话(null);
    set没成({});
    let 抛: unknown;
    try {
      const r = await 批量开通前已发货动作(选, 日 || undefined);
      const 错 = r.filter((x) => !x.ok);
      set没成(Object.fromEntries(错.map((x) => [x.id, x.error ?? 没说原因])));
      set勾(错.map((x) => x.id));
      set话(`办好 ${r.length - 错.length} 个${错.length ? `，${错.length} 个没办成` : ""}`);
    } catch (e) {
      抛 = e;
      set话(给人看的错(e, 没说原因, "保存"));
    } finally {
      set忙(false);
      连着才刷新(router, 抛);
    }
  };

  return (
    <div data-testid="pre-shipped">
      {话 && <div role="status" className="muted">{话}</div>}
      {!单们.length ? <p className="muted">还没有要办的</p> : (
        <>
          {!看 && <div className="slist-bar">
            <Checkbox checked={选.length === 单们.length} indeterminate={!!选.length && 选.length < 单们.length} onChange={(e) => set勾(e.target.checked ? 单们.map((x) => x.id) : [])}>全选</Checkbox>
            <label className="slist-date">发货日期（可不填）<Input type="date" className="slist-day" value={日} onChange={(e) => set日(e.target.value)} /></label>
            <Button type="primary" loading={忙} disabled={!选.length} onClick={() => void 办()}>开通前已发货{选.length ? `（${选.length} 个）` : ""}</Button>
          </div>}
          {单们.map((x) => (
            <div key={x.id} className="slist-row slist-pick">
              {!看 && <Checkbox aria-label={x.项目} checked={选.includes(x.id)} onChange={(e) => set勾((d) => (e.target.checked ? [...d, x.id] : d.filter((i) => i !== x.id)))} />}
              <div className="slist-main">
                <div className="slist-line"><Link href={`/projects/${x.id}`}>{x.项目}<LinkPending /></Link></div>
                <div className="slist-line muted">{x.客户 ?? "—"} · {x.节点}{x.代 ? ` · 代 ${x.代}` : ""}</div>
                {没成[x.id] && <div role="alert" className="slist-err">{没成[x.id]}</div>}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
