"use client";
/** 同意 / 退回分错业务线（T-0435）：客户页状态条和确认页共用 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Input, Modal } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useViewAs } from "@/components/ViewAsContext";
import { 同意分错线Action, 退回分错线Action } from "@/app/(app)/line-fixes/actions";

export type 处理对象 = { id: string; 现线?: string; 去线: string; 提交人: string; 客户名?: string };

export function useLineFixActs(收: (id: string) => void = () => {}) {
  const router = useRouter();
  const 视图中 = useViewAs();
  const { message } = App.useApp();
  const [问后果, 框] = useConsequence();
  const [退, set退] = useState<处理对象 | null>(null);
  const [理由, set理由] = useState("");
  const [错, set错] = useState("");
  const [忙, set忙] = useState(false);
  const 完 = (id: string) => { 收(id); router.refresh(); };

  const 同意 = (r: 处理对象, 附言?: string) => void 问后果({
    题: r.客户名 ? `同意「${r.客户名}」分错业务线` : "同意分错业务线",
    后果: [{ 标: "会改", 话: `改成${r.去线}，按${r.去线}的顺序重新分配；${r.提交人}占过名额的补 1 条` }],
    是: "同意",
    做: async () => {
      const x = await 同意分错线Action(r.id, 附言?.trim() || undefined);
      if (!x.ok && !x.error.includes("已经处理过")) return x;
      if (x.ok) message.success(x.话);
      else message.warning(x.error);
      完(r.id);
    },
  });

  async function 交退() {
    if (!退 || 忙) return;
    if (!理由.trim()) return set错("请写退回理由");
    set忙(true);
    try {
      const x = await 退回分错线Action(退.id, 理由.trim());
      if (!x.ok && !x.error.includes("已经处理过")) return set错(x.error);
      if (x.ok) message.success(x.话);
      else message.warning(x.error);
      set退(null);
      完(退.id);
    } catch {
      set错("没提交成功，请刷新后再试");
    } finally {
      set忙(false);
    }
  }

  return {
    /** 看别人时不摆同意、退回 */ 能办: !视图中,
    同意,
    退回: (r: 处理对象) => { set退(r); set理由(""); set错(""); },
    框: (
      <>
        {框}
        <Modal open={!!退} title="退回分错业务线" okText="退回" cancelText="取消" confirmLoading={忙} onOk={() => void 交退()} onCancel={() => set退(null)} destroyOnHidden>
          <Input.TextArea aria-label="退回理由" placeholder="写给提交人看" rows={3} maxLength={200} showCount value={理由} onChange={(e) => { set理由(e.target.value); set错(""); }} />
          {错 && <div className="obj-err" role="alert">{错}</div>}
        </Modal>
      </>
    ),
  };
}
