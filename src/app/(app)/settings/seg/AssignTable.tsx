"use client";

import { useSaved, 存记 } from "@/lib/settings-draft";
import { useState } from "react";
import { Button, Checkbox, Input, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { WhyOff } from "@/components/SchemeC";
import { 改企业选项, 存分配谁能用 } from "../ent-dict-actions";
import { 字典定义 } from "@/lib/biz-core/dict-kinds";
import { 分配可选角色, 谁能用, type 分配谁能用配置 } from "@/lib/biz-core/assign-use";
import { 角色名 } from "@/lib/role-policy";
import { useDirtyMark } from "@/lib/settings-dirty";
import { 没改话 } from "@/lib/disabled-why";
import { 真回车 } from "@/lib/enter-key";
import type { 卡忙, 字典项 } from "@/components/settings/project-shared";

/**
 * 分配方式一张表（U365）：一行一种方式，列 = 名字（可改名）、开没开、谁能用。
 * 分配方式是固定几项（dict-lock.ts）：只能改名，停用过的可以启用。
 * 谁能用按业务角色勾（10-27），服务端（lib/enterprise/assign-use.ts）照这个拦：线索页的指定分配、自动分配、新建线索向导；从公海领不看这里。
 */
export default function AssignTable({ 项们, 配置, 挡, 卡 }: {
  项们: 字典项[]; 配置: 分配谁能用配置; 挡: string | null; 卡: (键: string) => 卡忙;
}) {
  const { 忙, 存 } = 卡("分配谁能用");
  const 改项 = 卡("企业选项-assign");
  const 起 = (): Record<string, string[]> => Object.fromEntries(项们.map((x) => { const v = 谁能用(x.id, 配置); return [x.id, v === "所有人" ? [...分配可选角色] : [...v]]; }));
  const [勾, set勾] = useState<Record<string, string[]>>(起);
  const [改名中, set改名中] = useState<{ id: string; name: string } | null>(null);
  const [底, 记存] = useSaved(起());
  const 改了 = 项们.some((x) => (勾[x.id] ?? []).join() !== (底[x.id] ?? []).join());
  const 保存 = () => 存记(() => 存(() => 存分配谁能用(勾)), () => 记存(勾));
  useDirtyMark(`seg-ent-dict-assign-use`, 改了 ? 1 : 0, {
    名: "分配方式 · 谁能用", 存: 保存,
    弃: () => set勾(底),
  });
  const 改名 = async () => {
    if (!改名中?.name.trim() || 改项.忙) return;
    if (await 改项.跑(() => 改企业选项(改名中.id, { name: 改名中.name }), "已改名")) set改名中(null);
  };
  return (
    <div className="assign-table" data-testid="assign-table" data-set-id="dict.assign" data-set-find="分配方式 谁能用">
      <b className="assign-title">分配方式 · 谁能用</b>
      {挡 && <span className="muted assign-lock">{挡}</span>}
      <p className="muted">
        {字典定义.assign.说明}固定的几种，不能新增、停用、删除，名字可以改。按业务角色勾谁能用这种方式分线索。总管理、管理员每样都能用。新建线索时只能选自己能用的方式：指定分配要选负责人，自动分配建好就分给销售，公海捞取建好放进线索公海，暂不分配、个人自持先记在自己名下。从公海领不看这里，非原负责人都能领。
      </p>
      <div className="assign-grid">
        <div className="assign-head muted" aria-hidden="true">
          <span>分配方式</span>
          <span>开没开</span>
          <span className="assign-cols">{分配可选角色.map((r) => <span className="assign-col" key={r}>{角色名[r]}</span>)}</span>
        </div>
        {项们.map((x) => (
          <div className="assign-row" key={x.id}>
            {改名中?.id === x.id ? (
              <Space.Compact className="assign-name">
                <Input data-set-id="project.dict_rename" autoFocus maxLength={20} aria-label={`「${x.name}」的新名字`} value={改名中.name}
                  onChange={(e) => set改名中({ id: x.id, name: e.target.value })} onPressEnter={(e) => 真回车(e) && void 改名()} />
                <Button data-set-id="project.act.projectsettingstab3" onClick={() => set改名中(null)}>取消</Button>
                <Button data-set-id="project.act.projectsettingstab2" type="primary" disabled={改项.忙 || !改名中.name.trim()} onClick={() => void 改名()}>保存</Button>
              </Space.Compact>
            ) : (
              <span className="assign-name">
                <span className={x.active ? "assign-word" : "assign-word muted"}>{x.name}</span>
                {!挡 && <Button data-set-id="project.act.projectsettingstab4" size="small" type="text" onClick={() => set改名中({ id: x.id, name: x.name })}>改名</Button>}
              </span>
            )}
            <span className="assign-state">
              <span className={x.active ? undefined : "muted"}>{x.active ? "开着" : "已停用"}</span>
              {!x.active && !挡 && <Button data-set-id="project.act.projectsettingstab5" size="small" type="text" disabled={改项.忙} onClick={() => void 改项.跑(() => 改企业选项(x.id, { active: true }), "已启用")}>启用</Button>}
            </span>
            <Checkbox.Group data-set-id="project.assign_use" className="assign-cols" aria-label={`「${x.name}」谁能用`} disabled={!!挡 || 忙}
              value={勾[x.id] ?? []} onChange={(v) => set勾({ ...勾, [x.id]: v as string[] })}>
              {分配可选角色.map((r) => <Checkbox data-set-id="project.assign_use" key={r} value={r}><span className="assign-lab">{角色名[r]}</span></Checkbox>)}
            </Checkbox.Group>
          </div>
        ))}
      </div>
      {!挡 && (
        <Space wrap>
          {改了 && <Button data-set-id="project.act.projectsettingstab1" disabled={忙} onClick={() => set勾(底)}>还原</Button>}
          <CardSave><WhyOff why={!改了 && 没改话}><SaveButton disabled={忙 || !改了} 做={保存}>保存</SaveButton></WhyOff></CardSave>
        </Space>
      )}
    </div>
  );
}
