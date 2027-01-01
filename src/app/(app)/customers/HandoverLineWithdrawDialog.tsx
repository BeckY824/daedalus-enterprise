"use client";

import { useState } from "react";
import { Input, Modal, Typography } from "antd";
import { 交的 } from "./handover-total";
import type { 交接行 } from "@/actions/handover-actions";

/** 条线总管理撤回本线同事发起的待生效交接：开框填理由（P-转-59），理由空时「撤回」灰。从 HandoverPending 拆出按需加载 */
export default function HandoverLineWithdrawDialog({ 行, 忙, 错, 办, 关 }: {
  行: 交接行;
  忙: boolean;
  错?: string;
  办: (理由: string) => Promise<{ ok?: boolean } | undefined | void>;
  关: () => void;
}) {
  const [理由, set理由] = useState("");
  return (
    <Modal open title="撤回本线同事发起的转让交接" okText="撤回" cancelText="取消" onCancel={关}
      onOk={async () => { const r = await 办(理由); if (!r || r.ok !== false) 关(); }}
      okButtonProps={{ disabled: !理由.trim(), loading: 忙 }} destroyOnHidden>
      <p className="cu-ho-line-tip">撤回后{交的(行)}仍归原负责人；理由会留痕，并通知发起人和接手方。</p>
      {/* 随客户从线索公海带出的项目（公海项目）和「将回收」提醒不还原（P-转-59 六；服务端重建只还原原负责人名下随转的活） */}
      {行.项目们 ? null : <p><Typography.Text type="secondary">随客户带出的公海项目和提醒不还原</Typography.Text></p>}
      <Input.TextArea aria-label="撤回理由" value={理由} maxLength={200} rows={3} placeholder="写明撤回理由（必填）" onChange={(e) => set理由(e.target.value)} />
      {错 ? <div className="cu-ho-err" role="alert" data-ho={行.id}>{错}</div> : null}
    </Modal>
  );
}
