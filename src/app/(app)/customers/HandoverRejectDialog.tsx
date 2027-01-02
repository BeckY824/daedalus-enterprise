"use client";

import { useState } from "react";
import { Input, Modal } from "antd";
import { 说明脚 } from "@/components/SchemeC";
import { 拒绝原因上限 } from "@/lib/enterprise/merge-request-words";
import { 交的 } from "./handover-total";
import type { 交接行 } from "@/actions/handover-actions";

/** 接手人拒绝移交申请 / 拒收交接：原因必填，发起人看得到（T-1565，同 E-428、E-1139）；没办成框留着、字也留着。从 HandoverPending 拆出按需加载 */
export default function HandoverRejectDialog({ 行, 叫, 忙, 错, 办, 关 }: {
  行: 交接行;
  叫: "拒绝" | "拒收";
  忙: boolean;
  错?: string;
  办: (原因: string) => Promise<{ ok?: boolean } | undefined | void>;
  关: () => void;
}) {
  const [原因, set原因] = useState("");
  const 字数 = 原因.trim().length;
  const 超了 = 字数 > 拒绝原因上限;
  return (
    <Modal open title={叫 === "拒绝" ? "拒绝这笔移交申请" : "拒收这笔交接"} okText={叫} cancelText="取消" onCancel={() => { if (!忙) 关(); }}
      onOk={async () => { const r = await 办(原因.trim()); if (!r || r.ok !== false) 关(); }}
      footer={说明脚(超了 ? "原因太长，删短些" : !字数 && "先写拒绝原因")}
      okButtonProps={{ danger: true, disabled: !字数 || 超了, loading: 忙 }} cancelButtonProps={{ disabled: 忙 }} destroyOnHidden>
      <p className="cu-ho-line-tip">{叫}后不转，{交的(行)}仍归原负责人；原因会告诉发起人「{行.发起人}」。</p>
      <Input.TextArea aria-label="拒绝原因" value={原因} rows={3} placeholder={`写一句拒绝原因（必填，最多 ${拒绝原因上限} 字）`} onChange={(e) => set原因(e.target.value)} />
      {超了 ? <div className="cu-ho-err" role="alert">超出 {字数 - 拒绝原因上限} 字</div> : null}
      {错 ? <div className="cu-ho-err" role="alert" data-ho={行.id}>{错}</div> : null}
    </Modal>
  );
}
