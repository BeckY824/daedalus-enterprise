"use client";

import { useEffect, useState } from "react";
import { App, Button, Input, Tag } from "antd";
import { StarOutlined } from "@ant-design/icons";
import { useViewAs } from "@/components/ViewAsContext";
import type { 按钮状态 } from "@/lib/enterprise/recording-star";
import { 读加精状态, 提名录音, 撤销录音提名 } from "@/app/(app)/script-library/star-actions";

/**
 * 沟通录音旁的「提名加精」按钮（6.3 第三块）：话术库开关关着、看不到这条录音时服务端回 null，这里什么都不画。
 * 已提名显示状态（待确认 / 已加精 / 被驳回）；撤销过的可以再提名。切换视图（只读）时只显示状态，不给提名。
 */
export default function RecordingStarButton({ attachmentId }: { attachmentId: string }) {
  const { modal, message } = App.useApp();
  const 视图中 = useViewAs();
  const [状态, set状态] = useState<按钮状态 | null>(null);
  useEffect(() => {
    let 在 = true;
    void 读加精状态(attachmentId).then((x) => { if (在) set状态(x); }, () => {});
    return () => { 在 = false; };
  }, [attachmentId]);
  if (!状态) return null;
  const 提 = () => {
    let 理由 = "";
    modal.confirm({
      title: "提名这条录音加精？", okText: "提名", cancelText: "取消",
      content: <><p>确认人听过后会把要点写成话术、放进话术库。</p><Input placeholder="提名理由（选填，不要写电话）" maxLength={100} onChange={(e) => { 理由 = e.target.value; }} /></>,
      onOk: async () => {
        const r = await 提名录音(attachmentId, 理由);
        if (!r.ok) { message.error(r.error); throw new Error(r.error); }
        message.success("已提名，等确认人确认");
        set状态(await 读加精状态(attachmentId));
      },
    });
  };
  const 撤 = () =>
    modal.confirm({
      title: "撤销这条提名？", okText: "撤销", cancelText: "取消",
      onOk: async () => {
        const r = await 撤销录音提名(状态.星id ?? "");
        if (!r.ok) { message.error(r.error); throw new Error(r.error); }
        message.success("已撤销");
        set状态(await 读加精状态(attachmentId));
      },
    });
  if (状态.状态 === "待确认") {
    return (
      <>
        <Tag data-testid="star-state">已提名，待确认</Tag>
        {状态.能撤销 && !视图中 && 状态.星id && <Button size="small" type="link" onClick={撤} data-testid="star-withdraw-inline">撤销提名</Button>}
      </>
    );
  }
  if (状态.状态 === "已确认") return <Tag color="gold" data-testid="star-state">已加精</Tag>;
  if (状态.状态 === "驳回") return <Tag data-testid="star-state">提名未通过</Tag>;
  if (!状态.能提名 || 视图中) return null;
  return <Button size="small" type="link" icon={<StarOutlined />} onClick={提} data-testid="star-nominate">提名加精</Button>;
}
