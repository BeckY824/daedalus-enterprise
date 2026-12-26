"use client";

import { useRef, useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Dropdown, Input, Select, Space, Tag } from "antd";
import { EllipsisOutlined, PlusOutlined } from "@/components/icons";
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
  /** 「⋯」里点了删除、正在就地确认的那个部门 */
  const [删, set删] = useState<string | null>(null);
  /** 树底「新部门」：点开才出输入框 */
  const [建开, set建开] = useState(false);
  const 收起新建 = () => { set建开(false); set新名(""); };
  /** 回车和「建部门」键共用；连按两下时 忙 还是旧的，用 ref 拦（T-1001） */
  const 建着 = useRef(false);
  const 建一级 = async () => {
    if (!新名.trim() || 建着.current) return;
    建着.current = true;
    try {
      if (await 跑("部门", () => 建部门(新名, null))) 收起新建();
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

  /** 「全部」「未分部门」和部门行一样高、人数对齐：能改时补一格「⋯」的位置 */
  const 固定行 = (键: string, 名: string, 数: number) => (
    <div className={`team-dept-row${选中 === 键 ? " is-on" : ""}`}>
      <button type="button" className="member-tree-item" aria-pressed={选中 === 键} onClick={() => 选(键)}>
        <span className="team-dept-text">{名}</span><span className="member-tree-n">{数}</span>
      </button>
      {能改 && <span className="team-dept-more-gap" aria-hidden />}
    </div>
  );

  return (
        <div data-set-id="member.tree_sel" className="team-dept-tree member-tree" data-testid="org-depts">
          {只看 && <p className="muted member-tree-note" data-testid="dept-tree-note">{只看}</p>}
          {固定行("", "全部", 全部数)}
          {树.length === 0 && <p className="muted">还没有部门。</p>}
          {树.map(({ d, 层: n, 断 }) => (
            /* 一行只有名字和人数，操作收进「⋯」（T-1091 样张 #people）；名字太长一行显示，放不下「…」，悬停看全文（11-04 用户） */
            <div key={d.id} className={`team-dept-row${选中 === d.id ? " is-on" : ""}`}>
              <button type="button" className={`team-dept-name member-tree-item team-dept-lv-${n}`} aria-pressed={选中 === d.id} onClick={() => 选(d.id)}>
                <span className="team-dept-text">{d.name}</span>
                <span className="member-tree-n">{人数.get(d.id) ?? 0}</span>
              </button>
              {断 && <Tag color="warning">上级断了</Tag>}
              {能改 && (
                <InlineConfirm 问="有子部门或人时删不了" 是="删" 开={删 === d.id} set开={(v) => set删(v ? d.id : null)} 做={() => 跑("部门", () => 删部门(d.id), `删了部门「${d.name}」`).then((ok) => ({ ok }))}>
                  <Dropdown trigger={["click"]} menu={{
                    items: [
                      ...(n < 部门最多层数 && !断 ? [{ key: "加", label: "加子部门" }] : []),
                      { key: "改", label: "改名、换上级" },
                      { key: "删", label: "删除部门", danger: true },
                    ],
                    onClick: ({ key }) => {
                      if (key === "删") return set删(d.id);
                      set已提醒(false);
                      set编(key === "加" ? { 建在: d.id, 名: "", 上级: d.id } : { 改: d.id, 名: d.name, 上级: d.parentId });
                    },
                  }}>
                    <button type="button" data-set-id="org.dept.more" className="team-dept-more" aria-label={`部门「${d.name}」的操作`}><EllipsisOutlined /></button>
                  </Dropdown>
                </InlineConfirm>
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
                  <Button data-set-id="org.act.orgtab5" size="small" onClick={() => { set已提醒(false); set编(null); }}>取消</Button>
                  <WhyOff why={!编.名.trim() && "先写部门名字"}><Button data-set-id="org.act.orgtab5" size="small" type="primary" disabled={!编.名.trim() || 忙("部门")} loading={忙("部门")} onClick={() => void 存编()}>{编.改 ? (已提醒 ? "仍然保存" : "保存") : "建"}</Button></WhyOff>
                  {已提醒 && 编.改 && 改名兜底提醒(d.name, 编.名.trim()) && <p className="team-dept-warn" role="alert" data-testid="dept-rename-warn">{改名兜底提醒(d.name, 编.名.trim())}</p>}
                </div>
              )}
            </div>
          ))}
          {固定行("__无", "未分部门", 未分数)}
          {能改 && (建开 ? (
            <Space.Compact className="member-tree-new">
              <Input data-set-id="org.dept.new" autoFocus value={新名} onChange={(e) => set新名(e.target.value)} placeholder="如：外贸部" maxLength={40} aria-label="新的一级部门"
                onPressEnter={(e) => 真回车(e) && void 建一级()} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); 收起新建(); } }} />
              <WhyOff why={!新名.trim() && "先写部门名字"}><Button data-set-id="org.act.orgtab6" disabled={!新名.trim() || 忙("部门")} onClick={() => void 建一级()}>建部门</Button></WhyOff>
            </Space.Compact>
          ) : (
            <Button data-set-id="org.dept.new" className="member-tree-add" icon={<PlusOutlined />} onClick={() => set建开(true)}>新部门</Button>
          ))}
        </div>
  );
}
