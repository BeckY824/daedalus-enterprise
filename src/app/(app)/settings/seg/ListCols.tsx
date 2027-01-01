"use client";

import { useSaved } from "@/lib/settings-draft";
import { useState } from "react";
import { Button, Card, Checkbox, Select } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 角色名 } from "@/lib/role-policy";
import { 列表ids, 列表目录, 设置范围们, type 列表默认列配置, type 范围 } from "@/lib/enterprise/list-cols-table";
import { useDirtyMark } from "@/lib/settings-dirty";
import { 设列表默认列 } from "../list-cols-actions";
import type { OrgCtx } from "./org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

const 范围名 = (r: 范围) => (r === "all" ? "全员" : 角色名[r]);

/**
 * 列表默认显示列（1214A，T-0171 第 2 条）：选列表 → 选角色（全员 / 各角色）→ 勾列。
 * 没动过「列」的人按自己角色那一套，没设角色的按全员，都没设 = 列表照旧；自己调过列的人不受影响。
 * 草稿记下起草时页面上的表（同字段权限卡）：页面上的表变了（保存成功、别人改了）草稿作废，显示新的。
 */
export default function ListColsCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 存 } = ctx;
  const [页面表, 记存] = useSaved<列表默认列配置>(value.列表默认列 ?? {});
  const 页面串 = JSON.stringify(页面表);
  const [草稿, set草稿] = useState<{ 基于: string; 表: 列表默认列配置 } | null>(null);
  const 表 = 草稿 && 草稿.基于 === 页面串 ? 草稿.表 : 页面表;
  const 改了 = JSON.stringify(表) !== 页面串;
  const [列表, set列表] = useState(列表ids[0]);
  const [范围, set范围] = useState<范围>("all");
  // 存成了：交出去的就是新底；途中又改了的草稿改挂到新底上，仍算没保存
  const 存草 = async () => {
    const r = await 存("列表默认列", () => 设列表默认列(表));
    if (r.ok) {
      记存(表);
      set草稿((x) => (x && x.表 !== 表 ? { ...x, 基于: JSON.stringify(表) } : null));
    }
    return r;
  };
  useDirtyMark("org-list-cols", 改了 ? 1 : 0, {
    名: "列表默认显示列", 存: () => 存草(),
    弃: () => set草稿(null),
  });
  const 目录 = 列表目录[列表];
  const 现 = 表[列表]?.[范围] ?? [];
  const 设 = (键们: string[]) => {
    const 行 = { ...表[列表] };
    if (键们.length) 行[范围] = 目录.列.filter((c) => 键们.includes(c.键)).map((c) => c.键);
    else delete 行[范围];
    const { [列表]: _旧, ...别的 } = 表;
    set草稿({ 基于: 页面串, 表: Object.keys(行).length ? { ...别的, [列表]: 行 } : 别的 });
  };
  const 禁 = !能改 || 忙("列表默认列");
  return (
    <Card title="列表默认显示列" data-testid="org-list-cols" extra={!能改 && <span className="muted">只有系统管理员能改</span>}>
      <p className="muted">没自己调过「列」的人，打开列表先看到这一套。每个人仍可在列表上自己调；调过的不受影响。勾了哪几列，就只显示哪几列；名字和操作列一直显示。</p>
      {目录.说明 && <p className="muted" data-testid="org-list-cols-note">{目录.说明}</p>}
      <div className="set-lcols-pick">
        <Select data-set-id="org.list_cols" size="middle" aria-label="选列表" value={列表} onChange={set列表}
          options={列表ids.map((id) => ({ value: id, label: 列表目录[id].名 }))} />
        <Select data-set-id="org.list_cols" size="middle" aria-label="选角色" value={范围} onChange={(v) => set范围(v as 范围)}
          options={设置范围们.map((r) => ({ value: r, label: `${范围名(r)}${表[列表]?.[r]?.length ? " ·已设" : ""}` }))} />
      </div>
      <p className="muted set-lcols-note">{现.length ? `${范围名(范围)}：默认显示 ${现.length} 列` : `${范围名(范围)}：没设，列表照旧`}</p>
      <div className="set-lcols-grid" data-testid="org-list-cols-grid">
        {目录.列.filter((c) => !c.要开关 || value.功能开关?.[c.要开关] === true).map((c) => (
          <Checkbox key={c.键} data-set-id="org.list_cols" disabled={禁} checked={现.includes(c.键)}
            onChange={(e) => 设(e.target.checked ? [...现, c.键] : 现.filter((k) => k !== c.键))}>
            {c.名}
          </Checkbox>
        ))}
      </div>
      {能改 && (
        <div className="set-lcols-actions">
          <WhyOff why={!现.length && "这一套还没设过，不用清"}><Button data-set-id="org.list_cols.clear" disabled={禁 || !现.length} onClick={() => 设([])}>清掉这一套</Button></WhyOff>
          <CardSave><WhyOff why={!改了 && 没改话}><SaveButton disabled={!改了 || 忙("列表默认列")} data-testid="org-list-cols-save" 做={存草}>保存</SaveButton></WhyOff></CardSave>
        </div>
      )}
    </Card>
  );
}
