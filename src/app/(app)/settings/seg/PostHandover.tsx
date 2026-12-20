"use client";

import { useState } from "react";
import { Button, Checkbox, Modal, Select } from "antd";
import { SchemeBar } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 岗位接任 } from "../post-handover-actions";
import type { 组织架构 } from "../OrgTab";
import type { Row } from "../MembersTab";
import { useOrgShared } from "./org-shared";

/**
 * 设置 › 组织架构「岗位接任」（T-0565②，E-1456）：一个按钮进弹窗，选原岗位人、选接任者，可勾「在职下属一并改挂」。
 * 接任者只读看到原岗位人名下停用成员建的客户 / 项目；不给写、转、领、离职交接。服务端 岗位接任 同一事务登记并改挂，只有能改组织架构的总管理能做
 */
export default function PostHandoverButton({ users, 组织 }: { users: Row[]; 组织: 组织架构 }) {
  const { 刷新, 就地, 提示条 } = useOrgShared(组织);
  const [开, set开] = useState(false);
  const [原, set原] = useState<string | null>(null);
  const [接, set接] = useState<string | null>(null);
  const [挂, set挂] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [存着, set存着] = useState(false);
  if (!组织.能改) return null;

  const 关 = () => { set开(false); set原(null); set接(null); set挂(false); set错(null); };
  const 做 = async () => {
    if (!原 || !接 || 存着) return;
    set存着(true);
    set错(null);
    try {
      const r = await 岗位接任(原, 接, 挂);
      if (!r.ok) { set错(r.error); return; }
      刷新("岗位接任");
      就地.success(r.提示 ?? "已登记岗位接任");
      关();
    } catch (出错) {
      set错(动作出错话(出错, "没登记上，请稍后再试"));
    } finally {
      set存着(false);
    }
  };

  return (
    <>
      {提示条}
      <Button data-set-id="member.post_handover" style={{ marginBottom: 14, marginLeft: 8 }} onClick={() => set开(true)}>岗位接任</Button>
      <Modal open={开} title="岗位接任" destroyOnHidden okText="确认接任" cancelText="取消" onCancel={关} onOk={() => void 做()}
        okButtonProps={{ disabled: !原 || !接, loading: 存着 }} cancelButtonProps={{ disabled: 存着 }} maskClosable={false}>
        <div className="member-drawer-form" data-testid="post-handover-form">
          <p className="muted">接任者只读查看原岗位人名下已停用成员建的客户和项目。</p>
          {错 && <SchemeBar kind="err" label="没登记上" role="alert" testid="post-handover-err">{错}</SchemeBar>}
          <label>原岗位人
            <Select data-set-id="member.post_handover.from" aria-label="原岗位人" showSearch optionFilterProp="label" placeholder="选择" value={原} onChange={(v) => set原(v)}
              options={users.map((u) => ({ value: u.id, label: u.active ? u.name : `${u.name}（已停用）` }))} />
          </label>
          <label>接任者
            <Select data-set-id="member.post_handover.to" aria-label="接任者" showSearch optionFilterProp="label" placeholder="选择" value={接} onChange={(v) => set接(v)}
              options={组织.成员.filter((m) => m.id !== 原).map((m) => ({ value: m.id, label: m.name }))} />
          </label>
          <Checkbox data-set-id="member.post_handover.move" checked={挂} onChange={(e) => set挂(e.target.checked)}>
            把原岗位人的在职下属一并改挂接任者
          </Checkbox>
        </div>
      </Modal>
    </>
  );
}
