"use client";
/** 转让框里的「转给同事 / 分错业务线」（T-0435）：能报、或服务端给了不能报的原因才摆；两样都没有 = 开关关着，框和原来一样 */
import { useEffect, useRef, useState } from "react";
import { Input } from "antd";
import { 提交分错线Action, 能报分错线Action } from "@/app/(app)/line-fixes/actions";
import { useViewAs } from "@/components/ViewAsContext";
import type { 可报, 结果 } from "@/lib/enterprise/line-fix";

export type 分错线入口 = 可报 & { 提交: (理由: string) => Promise<结果> };
type 种 = "同事" | "分错";

export function useLineFix(open: boolean, 口: 分错线入口 | null | undefined) {
  const [种, set种] = useState<种>("同事");
  const [理由, set理由] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const 锁 = useRef(false);
  const 视图中 = useViewAs();
  const [上次开, set上次开] = useState(open);
  if (open !== 上次开) {
    set上次开(open);
    if (open) { set种("同事"); set理由(""); set忙(false); set错(""); }
  }
  /** 成了回那句话；没成回 null，原因记在 错 里，理由留着 */
  async function 交(): Promise<string | null> {
    if (锁.current || !口?.能 || !理由.trim()) return null;
    锁.current = true;
    set忙(true);
    set错("");
    try {
      const r = await 口.提交(理由.trim());
      if (r.ok) return r.话;
      set错(r.error);
    } catch {
      set错("没提交成功，请稍后再试");
    } finally {
      锁.current = false;
      set忙(false);
    }
    return null;
  }
  const 摆 = !视图中 && !!口 && (口.能 || !!口.原因);
  return { 摆, 中: 摆 && !!口?.能 && 种 === "分错", 口, 种, set种, 理由, set理由: (v: string) => { set理由(v); set错(""); }, 忙, 错, 交 };
}

/** 列表的转让框：只选了一位时打开现取能不能报；没取回来、取不到都不摆，框和原来一样 */
export function useLineFixFor(open: boolean, 客户id: string | null | undefined) {
  const [取到, set取到] = useState<{ id: string; 可: 可报 } | null>(null);
  useEffect(() => {
    if (!open || !客户id) return;
    let 还在 = true;
    能报分错线Action(客户id).then((可) => { if (还在) set取到({ id: 客户id, 可 }); }, () => { if (还在) set取到(null); });
    return () => { 还在 = false; };
  }, [open, 客户id]);
  return useLineFix(open, open && 客户id && 取到?.id === 客户id ? { ...取到.可, 提交: (理由) => 提交分错线Action(客户id, 理由) } : null);
}

export type 分错线态 = ReturnType<typeof useLineFix>;

export function LineFixKinds({ 态, 停 }: { 态: 分错线态; 停?: boolean }) {
  const 组 = useRef<HTMLDivElement>(null);
  if (!态.摆) return null;
  const 灰 = !态.口!.能;
  const 键 = (e: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    if (灰 || 停) return;
    const 下: 种 = 态.种 === "同事" ? "分错" : "同事";
    态.set种(下);
    组.current?.querySelector<HTMLElement>(`[data-kind="${下}"]`)?.focus();
  };
  return (
    <div className="lfx-kinds">
      <div ref={组} className="csq-chips" role="radiogroup" aria-label="转让还是分错业务线" onKeyDown={键}>
        {(["同事", "分错"] as const).map((k) => (
          <button key={k} type="button" role="radio" data-kind={k} aria-checked={态.种 === k} tabIndex={态.种 === k ? 0 : -1}
            className="csq-chip lfx-chip" disabled={停 || (k === "分错" && 灰)} onClick={() => 态.set种(k)}>
            {k === "同事" ? "转给同事" : "分错业务线"}
          </button>
        ))}
      </div>
      {灰 && <span className="cd-transfer-mut" data-testid="line-fix-why">{态.口!.原因}</span>}
    </div>
  );
}

export function LineFixForm({ 态, 停 }: { 态: 分错线态; 停?: boolean }) {
  const { 现线, 去线, 会补 } = 态.口!;
  return (
    <div className="lfx-form">
      <div className="lfx-lines">{现线} → {去线}</div>
      <div className="cd-transfer-mut">市场管理确认后，系统按{去线}的顺序自动分配{会补 ? "，并给你补 1 条名额" : ""}</div>
      <Input.TextArea aria-label="分错业务线的理由" placeholder={`为什么应该是${去线}（必填）`} rows={3} maxLength={200} showCount
        disabled={停} value={态.理由} onChange={(e) => 态.set理由(e.target.value)} />
      {态.错 && <div className="csq-err" role="alert">{态.错}</div>}
    </div>
  );
}
