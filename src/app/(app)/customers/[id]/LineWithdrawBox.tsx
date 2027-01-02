"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Modal, Typography } from "antd";
import { 条线撤回转让 } from "@/actions/customer-actions";

/**
 * 客户详情页「变更记录」里条线总管理的「撤回」（P-转-59 三）：点开填理由，理由空时「撤回」灰，提交调 条线撤回转让。
 * 能不能撤由 page.tsx 服务端判（复用 lib/enterprise/line-withdraw.ts 的 能撤回的转让）；这里只管入口和理由框
 */
export default function LineWithdrawBox({ customerId }: { customerId: string }) {
  const router = useRouter();
  const [开, set开] = useState(false);
  const [理由, set理由] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  async function 撤() {
    set忙(true);
    set错("");
    try {
      const r = await 条线撤回转让(customerId, 理由.trim());
      if (!r.ok) { set错(r.error); return; }
      set开(false);
      router.refresh();
    } finally {
      set忙(false);
    }
  }
  return (
    <>
      <Button type="link" size="small" onClick={() => { set理由(""); set错(""); set开(true); }}>撤回</Button>
      <Modal open={开} title="撤回本线同事发起的转让" okText="撤回" cancelText="取消" onCancel={() => set开(false)} onOk={撤}
        okButtonProps={{ disabled: !理由.trim(), loading: 忙 }} destroyOnHidden>
        <p>撤回后客户改回原负责人，随客户转走的计划、待办、项目一并还回；理由会留痕，并通知发起人和接手方。</p>
        {/* 重建带走的只还原原负责人名下随转的计划、待办、项目；随客户从线索公海带出的项目（公海项目）和「将回收」提醒不还（P-转-59 六） */}
        <p><Typography.Text type="secondary">随客户带出的公海项目和提醒不还原</Typography.Text></p>
        <Input.TextArea aria-label="撤回理由" value={理由} maxLength={200} rows={3} placeholder="写明撤回理由（必填）" onChange={(e) => set理由(e.target.value)} />
        {错 ? <div className="cu-ho-err" role="alert">{错}</div> : null}
      </Modal>
    </>
  );
}
