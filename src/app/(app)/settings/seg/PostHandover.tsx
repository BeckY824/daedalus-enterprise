"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Checkbox, Modal, Popconfirm, Select } from "antd";
import { SchemeBar } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 岗位接任, 读岗位接任们, 撤销岗位接任, type 接任登记 } from "../post-handover-actions";
import { dayjs } from "@/lib/utils";
import type { 组织架构 } from "../OrgTab";
import type { Row } from "../MembersTab";
import { useOrgShared } from "./org-shared";

/**
 * 设置 › 组织架构「岗位接任」（T-0565②，E-1456）：一个按钮进弹窗，选原岗位人、选接任者，可勾「在职下属一并改挂」。
 * 接任者只读看到原岗位人名下停用成员建的客户 / 项目（只认登记当时已停用的）；不给写、转、领、离职交接。服务端 岗位接任 同一事务登记并改挂，只有能改组织架构的总管理能做。
 * 弹窗下方列「已登记」（谁 → 谁、时间、操作人），每条可撤销（撤销即时收回可见）；接任者不是市场管理时先提示，仍可登记
 */
export default function PostHandoverButton({ users, 组织 }: { users: Row[]; 组织: 组织架构 }) {
  const { 刷新, 就地, 提示条 } = useOrgShared(组织);
  const [开, set开] = useState(false);
  const [原, set原] = useState<string | null>(null);
  const [接, set接] = useState<string | null>(null);
  const [挂, set挂] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [存着, set存着] = useState(false);
  const [已登记, set已登记] = useState<接任登记[]>([]);
  const [撤着, set撤着] = useState<string | null>(null);
  const 读列表 = useCallback(async () => {
    try {
      const r = await 读岗位接任们();
      if (r.ok) set已登记(r.行们);
    } catch { /* 读不到列表不挡登记 */ }
  }, []);
  useEffect(() => { if (开 && 组织.能改) void 读列表(); }, [开, 组织.能改, 读列表]);
  if (!组织.能改) return null;
  const 接不是市管 = !!接 && !(组织.成员.find((m) => m.id === 接)?.bizRole ?? "").includes("marketing_mgr");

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
      void 读列表();
      关();
    } catch (出错) {
      set错(动作出错话(出错, "没登记上，请稍后再试"));
    } finally {
      set存着(false);
    }
  };

  const 撤 = async (id: string) => {
    set撤着(id);
    try {
      const r = await 撤销岗位接任(id);
      if (!r.ok) { set错(r.error); return; }
      set错(null);
      刷新("岗位接任");
      就地.success("已撤销，接任者看不到了");
      await 读列表();
    } catch (出错) {
      set错(动作出错话(出错, "没撤销上，请稍后再试"));
    } finally {
      set撤着(null);
    }
  };

  return (
    <>
      {提示条}
      <Button data-set-id="member.post_handover" className="post-handover-btn" onClick={() => set开(true)}>岗位接任</Button>
      <Modal open={开} title="岗位接任" destroyOnHidden okText="确认接任" cancelText="取消" onCancel={关} onOk={() => void 做()}
        okButtonProps={{ disabled: !原 || !接, loading: 存着 }} cancelButtonProps={{ disabled: 存着 }} maskClosable={false}>
        <div className="member-drawer-form" data-testid="post-handover-form">
          <p className="muted">接任者只读查看原岗位人名下、登记时已停用的成员建的客户和项目。</p>
          {错 && <SchemeBar kind="err" label="没登记上" role="alert" testid="post-handover-err">{错}</SchemeBar>}
          <label>原岗位人
            <Select data-set-id="member.post_handover.from" aria-label="原岗位人" showSearch optionFilterProp="label" placeholder="选择" value={原} onChange={(v) => set原(v)}
              options={users.map((u) => ({ value: u.id, label: u.active ? u.name : `${u.name}（已停用）` }))} />
          </label>
          <label>接任者
            <Select data-set-id="member.post_handover.to" aria-label="接任者" showSearch optionFilterProp="label" placeholder="选择" value={接} onChange={(v) => set接(v)}
              options={组织.成员.filter((m) => m.id !== 原).map((m) => ({ value: m.id, label: m.name }))} />
          </label>
          {接不是市管 && <p className="muted post-handover-warn" data-testid="post-handover-not-mm">对方不是市场管理，登记后暂不产生可见变化。</p>}
          <Checkbox data-set-id="member.post_handover.move" checked={挂} onChange={(e) => set挂(e.target.checked)}>
            把原岗位人的在职下属一并改挂接任者
          </Checkbox>
          {已登记.length > 0 && (
            <div className="post-handover-list" data-testid="post-handover-list">
              <div className="post-handover-list-title">已登记</div>
              {已登记.map((x) => (
                <div key={x.id} className="post-handover-row">
                  <span className="post-handover-who">{x.原名} → {x.接名}</span>
                  <span className="muted post-handover-meta">{dayjs(x.时间).format("YYYY-MM-DD HH:mm")} · {x.操作人名}</span>
                  <Popconfirm title="撤销这次接任？" description="接任者将看不到原岗位人名下的停用成员建的客户和项目。" okText="撤销" cancelText="取消" onConfirm={() => 撤(x.id)}>
                    <Button size="small" type="link" danger data-set-id="member.post_handover.revoke" loading={撤着 === x.id}>撤销</Button>
                  </Popconfirm>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
