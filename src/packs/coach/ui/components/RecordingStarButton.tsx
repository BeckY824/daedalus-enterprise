"use client";

import { useEffect, useState, type ReactNode } from "react";
import { App, Button, Input, Tag } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import type { 按钮状态 } from "@/packs/coach/lib/recording-star";
import { 读加精状态, 提名录音, 撤销录音提名 } from "@/packs/coach/ui/script-library/star-actions";
import { useConsequence } from "@/components/ConsequenceDialog";
import InlineConfirm from "@/components/InlineConfirm";

/**
 * 沟通录音的「提名加精」（6.3 第三块；UI-1229 起「提名加精」在播放条「⋯」里，状态和撤销在行上，都经 children 交给外面摆）：话术库开关关着、看不到这条录音时服务端回 null，这里什么都不画。
 * 已提名显示状态（待确认 / 已加精 / 被驳回）；撤销过的可以再提名。切换视图（只读）时只显示状态，不给提名。
 */
export default function RecordingStarButton({ attachmentId, children }: { attachmentId: string; children: (x: { 提名: (() => void) | null; 旁: ReactNode }) => ReactNode }) {
  const { message } = App.useApp();
  const 视图中 = useViewAs();
  const [问后果, 后果框] = useConsequence();
  const [状态, set状态] = useState<按钮状态 | null>(null);
  useEffect(() => {
    let 在 = true;
    void 读加精状态(attachmentId).then((x) => { if (在) set状态(x); }, () => {});
    return () => { 在 = false; };
  }, [attachmentId]);
  if (!状态) return children({ 提名: null, 旁: null });
  // 框是传送门，点击和按键仍按组件树往上冒：拦住，免得带动外层那一行
  const 框们 = <span className="u-contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>{后果框}</span>;
  const 提 = () => {
    let 理由 = "";
    void 问后果({
      题: "提名这条录音加精？", 是: "提名", 危: false,
      后果: [{ 标: "之后", 话: "确认人听过后会把要点整理成话术" }],
      补充: <Input placeholder="提名理由（选填，不要写电话）" maxLength={100} onChange={(e) => { 理由 = e.target.value; }} />,
      做: async () => {
        const r = await 提名录音(attachmentId, 理由);
        if (!r.ok) return r;
        message.success("已提名，等确认人确认");
        set状态(await 读加精状态(attachmentId));
      },
    });
  };
  const 撤 = async () => {
    const r = await 撤销录音提名(状态.星id ?? "");
    if (!r.ok) { message.error(r.error); return r; }
    message.success("已撤销");
    set状态(await 读加精状态(attachmentId));
    return r;
  };
  const 旁 = 状态.状态 === "待确认" ? (
    <>
      <Tag data-testid="star-state">已提名，待确认</Tag>
      {状态.能撤销 && !视图中 && 状态.星id && <InlineConfirm 问="撤销这条提名？" 是="撤销" 中性 做={撤}><Button size="small" type="link" data-testid="star-withdraw-inline">撤销提名</Button></InlineConfirm>}
    </>
  ) : 状态.状态 === "已确认" ? <Tag color="blue" data-testid="star-state">已加精</Tag> : 状态.状态 === "驳回" ? (
    <>
      <Tag data-testid="star-state">提名未通过</Tag>
      {状态.驳回理由 && <span className="muted" data-testid="star-reject-note">{状态.驳回理由 === "没写理由" ? 状态.驳回理由 : `理由：${状态.驳回理由}`}</span>}
    </>
  ) : null;
  // 有状态标的不再给「提名加精」
  return <>{框们}{children({ 提名: !旁 && 状态.能提名 && !视图中 ? 提 : null, 旁 })}</>;
}
