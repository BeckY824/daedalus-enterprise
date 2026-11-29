"use client";
/**
 * 公海行上的「线判错了」（E-494 r3 / E-505）：销售点开写一句理由，通知系统管理员；不改线（改线只有系统管理员）。
 * 客户页、项目页、公海列表行共用。
 */
import { useState } from "react";
import { Button, Input, Modal } from "antd";
import { 报公海业务线判错 } from "@/app/(app)/customers/pool-actions";
import { 报错理由最长 } from "@/lib/enterprise/pool-line-text";

type Props = { 目标: { 客户?: string; 项目?: string }; size?: "small" | "middle"; className?: string; 说: (话: string, 错?: boolean) => void;
  /** 受控（公海列表行的「⋯」菜单里点开）：不摆按钮，只管弹框 */
  受控?: { 开: boolean; 关: () => void } };

export default function PoolLineReport({ 目标, size = "small", className, 说, 受控 }: Props) {
  const [自开, set自开] = useState(false);
  const 开 = 受控 ? 受控.开 : 自开;
  const set开 = (v: boolean) => (受控 && !v ? 受控.关() : set自开(v));
  const [理由, set理由] = useState("");
  const [忙, set忙] = useState(false);
  async function 交() {
    if (忙) return;
    if (!理由.trim()) return 说("请写一句理由，系统管理员才知道哪里判错了", true);
    set忙(true);
    try {
      const r = await 报公海业务线判错(目标, 理由);
      if (!r.ok) return 说(r.error, true);
      说("已报给系统管理员，改好后会按新的线显示");
      set开(false);
      set理由("");
    } catch {
      说("没报上，请再试一次", true);
    } finally {
      set忙(false);
    }
  }
  return (
    <>
      {!受控 && <Button className={className} size={size} type="link" aria-label="线判错了" title="这一行判的内贸 / 外贸不对：告诉系统管理员" onClick={(e) => { e.stopPropagation(); set开(true); }}>线判错了</Button>}
      <Modal open={开} title="这一行的业务线判错了" okText="报给系统管理员" cancelText="取消" confirmLoading={忙} onOk={() => void 交()} onCancel={() => set开(false)} destroyOnHidden>
        <Input.TextArea aria-label="判错的理由" value={理由} maxLength={报错理由最长} showCount autoSize={{ minRows: 3, maxRows: 6 }} placeholder="例如：客户是香港公司，应该是外贸线" onChange={(e) => set理由(e.target.value)} />
      </Modal>
    </>
  );
}
