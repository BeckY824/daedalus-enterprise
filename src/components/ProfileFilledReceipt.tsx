"use client";

/**
 * T-0814：记完沟通系统直接填了画像空项的回执（ProfileSuggestHost 画）。不自动收，点 × 才关。
 * 没推进的可「撤回这几项」（服务端只退还等于新值的格）；推进了的这里不能撤，说清去哪退
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CloseOutlined } from "@/components/icons";
import { useViewAs } from "@/components/ViewAsContext";
import { useUndoEcho } from "@/components/profile-undo-event";
import type { 已填回执 } from "@/lib/agent/follow-autofill";

export default function ProfileFilledReceipt({ 回执, 关 }: { 回执: 已填回执; 关: () => void }) {
  const router = useRouter();
  const 视图中 = useViewAs();
  const [态, set态] = useState<"可撤" | "撤中" | "已撤">("可撤");
  const [话, set话] = useState("");
  // 在项目页的补画像记录里退了、或撤了那条沟通连带退了：这张跟着变（T-1884）。一项一项退的攒起来说，后一次不盖前一次
  const [去向, set去向] = useState<Record<string, "已退" | "改过">>({});
  useUndoEcho(态 === "已撤" ? undefined : 回执.撤销, () => { set态("已撤"); set话(""); set去向({}); }, (项态) => { set话(""); set去向((旧) => ({ ...旧, ...项态 })); });
  const 名们 = (哪: "已退" | "改过") => 回执.画像项.filter((x) => 去向[x.键] === 哪).map((x) => x.名).join("、");
  const 退了 = 名们("已退"), 没退 = 名们("改过");
  const 都有着落 = 回执.画像项.length > 0 && 回执.画像项.every((x) => 去向[x.键]); // 每项都已退或改过：没东西可撤，钮收起（T-1894）

  async function 撤() {
    if (!回执.撤销) return;
    set态("撤中");
    set话("");
    try {
      const { undoProposal } = await import("@/actions/ai-apply");
      const r = await undoProposal(回执.撤销);
      if (!r.ok) { set话(r.error); set态("可撤"); return; }
      set态("已撤");
      set去向({});
      if (r.没退?.length) set话(`${r.没退.map((x) => x.名).join("、")}：写入后又改过，没退`);
      router.refresh();
    } catch {
      set话("没撤销成功，可以再点一次");
      set态("可撤");
    }
  }

  return (
    <div className="prop prop-done pfr-card" data-testid="profile-filled-receipt" role="status">
      <div className="profile-suggest-one-bar">
        <button type="button" className="profile-suggest-one-close" aria-label="收起这条回执" onClick={关}><CloseOutlined aria-hidden /></button>
      </div>
      <div className="pfr-body">
        <div className="prop-done-t">{`已填进项目「${回执.项目名}」`}</div>
        <ul className="prop-done-items">
          {回执.画像项.map((x) => <li key={x.键} className="prop-done-item">{`${x.名}：${x.新文}`}</li>)}
        </ul>
        {回执.推进 && <div className="prop-done-push">{`项目已推到 ${回执.推进}，这一步不能在这里撤，要退回请到项目页节点卡的「更多」`}</div>}
        {回执.问 && <div className="prop-done-push">{回执.问}</div>}
        {回执.节点变了 && <div className="muted">节点刚变过，这次只填字段、没有推进</div>}
        {回执.撤销 && !视图中 && (态 === "已撤"
          ? <div className="muted" data-testid="profile-filled-undone">已撤回</div>
          : !都有着落 && <button type="button" className="cli-link" disabled={态 === "撤中"} onClick={() => void 撤()}>撤回这几项</button>)}
        {退了 && <div className="muted">{`${退了}：已退回`}</div>}
        {没退 && <div className="muted">{`${没退}：写入后又改过，没退`}</div>}
        {话 && <div className="prop-err" role="alert">{话}</div>}
      </div>
    </div>
  );
}
