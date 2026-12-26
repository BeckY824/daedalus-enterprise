"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Checkbox, Modal, Select } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { SchemeBar, 说明脚 } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 岗位接任, 读岗位接任们, 读接任快照预览, 撤销岗位接任, type 接任登记 } from "../post-handover-actions";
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
  const [问后果, 后果框] = useConsequence();
  const { 刷新, 就地, 提示条 } = useOrgShared(组织);
  const [开, set开] = useState(false);
  const [原, set原] = useState<string | null>(null);
  const [接, set接] = useState<string | null>(null);
  const [挂, set挂] = useState(false);
  const [错, set错] = useState<string | null>(null);
  const [撤错, set撤错] = useState<string | null>(null);
  /** 选了原岗位人后读到的「将进快照的人」（按是哪位原岗位人记，换人就作废；确认接任时原样带给服务端） */
  const [读到, set读到] = useState<{ 原: string; 人们?: { id: string; name: string }[]; 错?: string } | null>(null);
  const [存着, set存着] = useState(false);
  const [已登记, set已登记] = useState<接任登记[]>([]);
  const [撤着, set撤着] = useState<string | null>(null);
  const 读列表 = useCallback(async () => {
    try {
      const r = await 读岗位接任们();
      if (r.ok) set已登记(r.行们);
    } catch { /* 读不到列表不挡登记 */ }
  }, []);
  useEffect(() => {
    if (!开 || !组织.能改) return;
    let 作废 = false;
    void (async () => {
      try {
        const r = await 读岗位接任们();
        if (!作废 && r.ok) set已登记(r.行们);
      } catch { /* 读不到列表不挡登记 */ }
    })();
    return () => { 作废 = true; };
  }, [开, 组织.能改]);
  const 读名单 = useCallback(async (人: string, 作废?: () => boolean) => {
    try {
      const r = await 读接任快照预览(人);
      if (!作废?.()) set读到(r.ok ? { 原: 人, 人们: r.人们 } : { 原: 人, 错: r.error });
    } catch (出错) {
      if (!作废?.()) set读到({ 原: 人, 错: 动作出错话(出错, "名单没读出来，请重选原岗位人") });
    }
  }, []);
  useEffect(() => {
    if (!开 || !原) return;
    let 作废 = false;
    void (async () => {
      try {
        const r = await 读接任快照预览(原);
        if (!作废) set读到(r.ok ? { 原, 人们: r.人们 } : { 原, 错: r.error });
      } catch (出错) {
        if (!作废) set读到({ 原, 错: 动作出错话(出错, "名单没读出来，请重选原岗位人") });
      }
    })();
    return () => { 作废 = true; };
  }, [开, 原]);
  const 名单 = 读到 && 读到.原 === 原 ? 读到.人们 ?? null : null;
  const 名单错 = 读到 && 读到.原 === 原 ? 读到.错 ?? null : null;
  if (!组织.能改) return null;
  // 不是市场管理、或设了「只看某人」（不算任何一类管理员，org-core 管理员类别们of）：登记后都不产生可见变化
  const 接不是市管 = !!接 && (!(组织.成员.find((m) => m.id === 接)?.bizRole ?? "").includes("marketing_mgr") || !!组织.只看某人?.[接]);

  const 关 = () => { set开(false); set原(null); set接(null); set挂(false); set错(null); set撤错(null); set读到(null); };
  const 做 = async () => {
    if (!原 || !接 || !名单 || 存着) return;
    set存着(true);
    set错(null);
    try {
      const r = await 岗位接任(原, 接, 挂, 名单.map((x) => x.id));
      if (!r.ok) {
        set错(r.error);
        // 名单不一致被拒：重读名单，让总管理核对新名单后再确认（否则一直带旧名单被拒）
        if (r.error.includes("已停用的人有变化")) { set读到(null); await 读名单(原); set错("名单有变化，已更新，请核对后再确认"); }
        return;
      }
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
      if (!r.ok) { set撤错(r.error); return; }
      set撤错(null);
      刷新("岗位接任");
      就地.success("已撤销，接任者看不到了");
      await 读列表();
    } catch (出错) {
      set撤错(动作出错话(出错, "没撤销上，请稍后再试"));
    } finally {
      set撤着(null);
    }
  };

  return (
    <>
      {提示条}
      <Button data-set-id="member.post_handover" className="post-handover-btn" onClick={() => set开(true)}>岗位接任</Button>
      <Modal open={开} title="岗位接任" destroyOnHidden okText="确认接任" cancelText="取消" onCancel={关} onOk={() => void 做()}
        footer={说明脚(!原 ? "先选原岗位人" : !接 ? "先选接任者" : !名单 && 名单错 && "名单没读出来，读到了才能确认")} okButtonProps={{ disabled: !原 || !接 || !名单, loading: 存着 }} cancelButtonProps={{ disabled: 存着 }} maskClosable={false}>
        <div className="member-drawer-form" data-testid="post-handover-form">
          <p className="muted">接任者只读查看原岗位人名下、登记时已停用的成员建的客户和项目。</p>
          {错 && <SchemeBar kind="err" label="没登记上" role="alert" testid="post-handover-err">{错}</SchemeBar>}
          {撤错 && <SchemeBar kind="err" label="没撤销上" role="alert" testid="post-handover-revoke-err">{撤错}</SchemeBar>}
          <label>原岗位人
            <Select data-set-id="member.post_handover.from" aria-label="原岗位人" showSearch optionFilterProp="label" placeholder="选择" value={原} onChange={(v) => set原(v)}
              options={users.map((u) => ({ value: u.id, label: u.active ? u.name : `${u.name}（已停用）` }))} />
          </label>
          <label>接任者
            <Select data-set-id="member.post_handover.to" aria-label="接任者" showSearch optionFilterProp="label" placeholder="选择" value={接} onChange={(v) => set接(v)}
              options={组织.成员.filter((m) => m.id !== 原).map((m) => ({ value: m.id, label: m.name }))} />
          </label>
          {原 && 名单错 && <SchemeBar kind="err" label="没读出名单" role="alert" testid="post-handover-roster-err">{名单错}</SchemeBar>}
          {原 && 名单 && (
            <p className="muted post-handover-roster" data-testid="post-handover-roster">
              {名单.length
                ? `登记后接任者只读看这 ${名单.length} 位已停用成员建的：${名单.map((x) => x.name).join("、")}。之后才停用的人不在内。`
                : "原岗位人名下现在没有已停用的直属下属，登记后暂时没有可看的；之后才停用的人不在内。"}
            </p>
          )}
          {接不是市管 && <p className="muted post-handover-warn" data-testid="post-handover-not-mm">对方不是市场管理（或设了只看某人），登记后暂不产生可见变化。</p>}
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
                  <Button size="small" danger data-set-id="member.post_handover.revoke" loading={撤着 === x.id} onClick={() => void 问后果({
                    题: "撤销这次接任？",
                    后果: [{ 标: "看不到", 级: "警", 话: "接任者将看不到原岗位人名下的停用成员建的客户和项目" }],
                    是: "撤销", 危: false, 做: () => 撤(x.id),
                  })}>撤销</Button>
                </div>
              ))}
            </div>
          )}
        </div>
        {后果框}
      </Modal>
    </>
  );
}
