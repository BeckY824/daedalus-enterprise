"use client";

import { useRef, useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Input, Select, Space, Tag } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { 部门最多层数 } from "@/lib/sync/dept-policy";
import { type 组织部门 } from "@/lib/enterprise/org-tree";
import { 改名兜底提醒 } from "@/lib/enterprise/assign-line";
import { 建部门, 改部门, 删部门 } from "../org-actions";
import type { OrgCtx } from "./org-shared";
import { WhyOff } from "@/components/SchemeC";
import { 真回车 } from "@/lib/enter-key";

/** 成员表左边的部门树：点部门筛右表（含下级），带人数；增、改、删部门还在这里（原「部门」卡并进来） */
export default function DeptTree({ ctx, 选中, 选, 人数, 全部数, 未分数 }: {
  ctx: OrgCtx; 选中: string; 选: (键: string) => void; 人数: ReadonlyMap<string, number>; 全部数: number; 未分数: number;
}) {
  const { 能改, 忙, 跑, 树, 只看 } = ctx;
  const [新名, set新名] = useState("");
  const [编, set编] = useState<{ 建在?: string; 改?: string; 名: string; 上级: string | null } | null>(null);
  const [已提醒, set已提醒] = useState(false);
  useDirtyMark("seg-dept", 新名.trim() || 编 ? 1 : 0);
  /** 回车和「建部门」键共用；连按两下时 忙 还是旧的，用 ref 拦（T-1001） */
  const 建着 = useRef(false);
  const 建一级 = async () => {
    if (!新名.trim() || 建着.current) return;
    建着.current = true;
    try {
      if (await 跑("部门", () => 建部门(新名, null))) set新名("");
    } finally {
      建着.current = false;
    }
  };
  const 编着 = useRef(false);
  const 存编 = async () => {
    if (!编 || !编.名.trim() || 编着.current) return;
    // B-09：旧名是线索分配按名兜底在用的（营销企划部 / 义乌档口），第一次点保存先说一句，再点才存
    const 提醒 = 编.改 ? 改名兜底提醒(树.find((x) => x.d.id === 编.改)?.d.name ?? "", 编.名.trim()) : null;
    if (提醒 && !已提醒) return void set已提醒(true);
    set已提醒(false);
    编着.current = true;
    try {
      const ok = 编.改
        ? await 跑("部门", () => 改部门(编.改!, { name: 编.名, parentId: 编.上级 }), `已改部门「${编.名.trim()}」`)
        : await 跑("部门", () => 建部门(编.名, 编.建在 ?? null), `已建部门「${编.名.trim()}」`);
      if (ok) set编(null);
    } finally {
      编着.current = false;
    }
  };
  const 可挪到 = (d: 组织部门) => 树.filter((x) => x.d.id !== d.id && x.层 < 部门最多层数).map(({ d: x, 层 }) => ({ value: x.id, label: `${"　".repeat(层 - 1)}${x.name}` }));

  return (
        <div className="team-dept-tree member-tree" data-testid="org-depts">
          <p className="muted member-tree-note" data-testid="dept-tree-note">部门最多 {部门最多层数} 层，「全部」含已停用的成员。{只看}</p>
          <button type="button" className={`member-tree-item${选中 === "" ? " is-on" : ""}`} aria-pressed={选中 === ""} onClick={() => 选("")}>
            <span className="team-dept-text">全部</span><span className="member-tree-n">{全部数}</span>
          </button>
          {树.length === 0 && <p className="muted">还没有部门。</p>}
          {树.map(({ d, 层: n, 断 }) => (
            /* 名字占一格定宽、缩进只在格子里：子部门前面画一道折线，按钮列上下对齐（10-28 用户：内贸一组看着没对齐）；
               名字太长一行显示，放不下「…」，悬停看全文（11-04 用户：待定第 4 点「其他的都按照优化来进行」） */
            <div key={d.id} className="team-dept-row">
              <button type="button" className={`team-dept-name member-tree-item team-dept-lv-${n}${选中 === d.id ? " is-on" : ""}`} aria-pressed={选中 === d.id} onClick={() => 选(d.id)}>
                {n > 1 && <span className="team-dept-branch" aria-hidden>└</span>}
                <span className="team-dept-text">{d.name}</span>
                <span className="member-tree-n">{人数.get(d.id) ?? 0}</span>
              </button>
              {断 && <Tag color="warning">上级断了</Tag>}
              {能改 && (
                <span className="team-dept-acts">
                  {n < 部门最多层数 && !断 && <Button data-set-id="org.act.orgtab3" size="small" type="link" onClick={() => { set已提醒(false); set编({ 建在: d.id, 名: "", 上级: d.id }); }}>加子部门</Button>}
                  <Button data-set-id="org.act.orgtab4" size="small" type="link" onClick={() => { set已提醒(false); set编({ 改: d.id, 名: d.name, 上级: d.parentId }); }}>改</Button>
                  <InlineConfirm 问="有子部门或人时删不了" 是="删" 做={() => 跑("部门", () => 删部门(d.id), `删了部门「${d.name}」`).then((ok) => ({ ok }))}>
                    <Button size="small" type="link" danger>删</Button>
                  </InlineConfirm>
                </span>
              )}
              {编 && (编.改 === d.id || 编.建在 === d.id) && (
                <div className="team-dept-edit" role="group" aria-label={编.改 ? `改部门「${d.name}」` : `在「${d.name}」下面建子部门`}>
                  <Input data-set-id="org.dept.name" autoFocus size="small" maxLength={40} aria-label="部门名字" placeholder="部门名字，如：内贸一组" value={编.名}
                    onChange={(e) => { set已提醒(false); set编({ ...编, 名: e.target.value }); }} onPressEnter={(e) => 真回车(e) && void 存编()}
                    onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); set已提醒(false); set编(null); } }} />
                  {编.改 && (
                    <Select data-set-id="org.dept.parent" size="small" className="team-dept-parent" aria-label="上级部门" value={编.上级 ?? "__顶"}
                      options={[{ value: "__顶", label: "（一级部门，没有上级）" }, ...可挪到(d)]} onChange={(v: string) => set编({ ...编, 上级: v === "__顶" ? null : v })} />
                  )}
                  <WhyOff why={!编.名.trim() && "先写部门名字"}><Button data-set-id="org.act.orgtab5" size="small" type="primary" disabled={!编.名.trim() || 忙("部门")} loading={忙("部门")} onClick={() => void 存编()}>{编.改 ? (已提醒 ? "仍然保存" : "保存") : "建"}</Button></WhyOff>
                  <Button data-set-id="org.act.orgtab5" size="small" onClick={() => { set已提醒(false); set编(null); }}>取消</Button>
                  {已提醒 && 编.改 && 改名兜底提醒(d.name, 编.名.trim()) && <p className="team-dept-warn" role="alert" data-testid="dept-rename-warn">{改名兜底提醒(d.name, 编.名.trim())}</p>}
                </div>
              )}
            </div>
          ))}
          <button type="button" className={`member-tree-item${选中 === "__无" ? " is-on" : ""}`} aria-pressed={选中 === "__无"} onClick={() => 选("__无")}>
            <span className="team-dept-text">未分部门</span><span className="member-tree-n">{未分数}</span>
          </button>
          {能改 && (
            <Space.Compact className="member-tree-new">
              <Input data-set-id="org.dept.new" value={新名} onChange={(e) => set新名(e.target.value)} placeholder="新的一级部门，如：外贸部" maxLength={40} aria-label="新的一级部门"
                onPressEnter={(e) => 真回车(e) && void 建一级()} />
              <WhyOff why={!新名.trim() && "先写部门名字"}><Button data-set-id="org.act.orgtab6" disabled={!新名.trim() || 忙("部门")} onClick={() => void 建一级()}>建部门</Button></WhyOff>
            </Space.Compact>
          )}
        </div>
  );
}
