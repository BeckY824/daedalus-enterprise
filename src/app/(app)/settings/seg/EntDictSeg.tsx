"use client";

import { useEffect, useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, Checkbox, Segmented, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { 加企业选项, 改企业选项, 存分配谁能用 } from "../ent-dict-actions";
import { 字典种类们, 字典定义, type 字典种类 } from "@/lib/enterprise/dict-kinds";
import { 是锁死字典 } from "@/lib/enterprise/dict-lock";
import { 是状态类, 新值怎么算 } from "@/lib/enterprise/status-dict";
import { 分配可选角色, 谁能用, type 分配谁能用配置 } from "@/lib/enterprise/assign-use";
import { 角色名 } from "@/lib/sync/dept-policy";
import { 跳到项事件, 字典锚种类 } from "@/lib/settings-jump";
import { 卡忙, 存法, 字典项 } from "./project-shared";
import DictCard from "./DictCard";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

/** 企业版选项字典：上面切换是哪一类，下面就是那一类的字典卡。只给选项，哪里都不强制必填 */
/** 显示顺序（E-1026）：客户类型、客户属性排最前，其余照 字典种类们；只管下拉里的排列，不动种类本身的顺序 */
const 显示顺序: readonly 字典种类[] = ["custType", "custAttr", ...字典种类们.filter((k) => k !== "custType" && k !== "custAttr")];

export default function EntDictCard({ 各类, 谁能用配置, 挡, 卡 }: {
  各类: Record<string, 字典项[]>; 谁能用配置: 分配谁能用配置; 挡: string | null; 卡: (键: string) => 卡忙;
}) {
  const [种类, set种类] = useState<字典种类>(显示顺序[0]);
  const 定义 = 字典定义[种类];
  /* 搜索 / 深链 #dict.<种类>：切到那一类（E-1026）。已挂载听跳转事件；刚挂上读一次地址栏的 # */
  useEffect(() => {
    const 认 = (id: string) => { const k = 字典锚种类(id); if (k) set种类(k); };
    认(decodeURIComponent(window.location.hash.slice(1)));
    const 听 = (e: Event) => 认(String((e as CustomEvent).detail ?? ""));
    window.addEventListener(跳到项事件, 听);
    return () => window.removeEventListener(跳到项事件, 听);
  }, []);
  return (
    // data-set-find：设置搜索直达的锚点（SettingsView 找卡），这几个词落在这一块，标题里没有
    <div style={{ display: "grid", gap: 8, minWidth: 0 }} data-set-find="字典 分配方式 回收原因">
      {/* 七类在 1024 宽的设置页里一排放不下，折成两行，不要左右拖（10-27）；外框的横滚只在样式没加载时兜底 */}
      <div style={{ overflowX: "auto" }}>
        <Segmented data-set-id="project.dict_tabs"
          className="seg-wrap"
          aria-label="选项类别"
          value={种类}
          onChange={(v) => set种类(v as 字典种类)}
          options={显示顺序.map((k) => ({ value: k, label: 字典定义[k].名 }))}
        />
      </div>
      <div data-set-id={`dict.${种类}`} className="ent-dict-anchor">
      <DictCard
        key={种类}
        title={`企业选项 · ${定义.名}`} 叫法="选项" 用的说法="处在用" 新的提示={`新${定义.名}`}
        锁死={是锁死字典(种类)}
        说明={是锁死字典(种类) ? `${定义.说明}固定的几种，不能新增、停用、删除，名字可以改。` : `${定义.说明}只给选项，不强制填。停用的选项不能再选，已经选过的照样显示。${是状态类(种类) ? `标「系统用」的项有逻辑跟着走，只能改显示名、不能停用。${新值怎么算[种类]}。` : ""}`}
        停用说明="停用后不能再选；已经选过的照样显示"
        项们={各类[种类] ?? []} 挡={挡} 跑={卡(`企业选项-${种类}`).跑}
        加={(name) => 加企业选项(种类, name)} 改={改企业选项}
      />
      </div>
      {种类 === "assign" && <AssignUseCard 项们={各类.assign ?? []} 配置={谁能用配置} 挡={挡} {...卡("分配谁能用")} />}
    </div>
  );
}

/**
 * 分配方式谁能用（10-27）：每一项按业务角色勾，服务端（lib/enterprise/assign-use.ts）照这个拦；
 * 「谁能用」= 谁能选这种方式把线索分出去：线索页的指定分配、自动分配，加上新建线索向导里的五种都照这个拦（10-27 A7）；从公海领照旧非原负责人都能领
 */
function AssignUseCard({ 项们, 配置, 挡, 忙, 存 }: {
  项们: 字典项[]; 配置: 分配谁能用配置; 挡: string | null; 忙: boolean; 存: 存法;
}) {
  const 起 = () => Object.fromEntries(项们.map((x) => { const v = 谁能用(x.id, 配置); return [x.id, v === "所有人" ? [...分配可选角色] : [...v]]; }));
  const [勾, set勾] = useState<Record<string, string[]>>(起);
  const 改了 = 项们.some((x) => (勾[x.id] ?? []).join() !== (起()[x.id] ?? []).join());
  useDirtyMark(`seg-ent-dict-assign-use`, 改了 ? 1 : 0);
  return (
    <Card title="分配方式 · 谁能用" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        按业务角色勾谁能用这种方式分线索。总管理、管理员每样都能用。新建线索时只能选自己能用的方式：指定分配要选负责人，自动分配建好就分给销售，公海捞取建好放进线索公海，暂不分配、个人自持先记在自己名下。从公海领不看这里，非原负责人都能领。
      </div>
      {项们.map((x) => (
        <div key={x.id} style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap", marginBottom: 8, minWidth: 0 }}>
          <span style={{ flex: "0 0 7em", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: x.active ? undefined : "var(--text-muted)" }} title={x.name}>{x.name}</span>
          <Checkbox.Group data-set-id="project.assign_use"
            aria-label={`「${x.name}」谁能用`}
            disabled={!!挡 || 忙}
            value={勾[x.id] ?? []}
            onChange={(v) => set勾({ ...勾, [x.id]: v as string[] })}
            options={分配可选角色.map((r) => ({ value: r, label: 角色名[r] }))}
          />
        </div>
      ))}
      {!挡 && (
        <Space>
          <WhyOff why={!改了 && 没改话}><SaveButton disabled={忙 || !改了} 做={() => 存(() => 存分配谁能用(勾))}>保存</SaveButton></WhyOff>
          {改了 && <Button data-set-id="project.act.projectsettingstab1" disabled={忙} onClick={() => set勾(起())}>还原</Button>}
        </Space>
      )}
    </Card>
  );
}
