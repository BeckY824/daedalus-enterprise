"use client";

import { Fragment, useRef, useState } from "react";
import { Button, Card, Input, Space, Tag, Tooltip } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { 字典项, 结果 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 真回车 } from "@/lib/enter-key";

/** 一张字典卡：列出每一项，能改的人（看卡片右上角）改名、停用 / 启用、加新的；只停用不删，用过的照样认 */
export default function DictCard({
  title, 叫法, 用的说法, 新的提示, 说明, 停用说明, 改名说明, 锁死, 项们, 挡, 跑: 卡跑, 加, 改,
}: {
  title: string; 叫法: string; 用的说法: string; 新的提示: string; 说明: string; 停用说明: string;
  /** 改名时写在格子下面：老数据跟不跟着变（T-1671），不给 = 不写 */
  改名说明?: string;
  /** 固定几项的字典（分配方式，T-0725）：不给「加上」、不给「停用」，只留改名；已停用的存量项仍给「启用」（服务端 dict-lock.ts 同样拦） */
  锁死?: boolean;
  项们: 字典项[]; 挡: string | null;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
  加: (name: string) => 结果;
  改: (id: string, patch: { name?: string; active?: boolean }) => 结果;
}) {
  const [新的, set新的] = useState("");
  const [改名中, set改名中] = useState<{ id: string; name: string } | null>(null);
  // 忙细到每一行（原型 st.dict「就地确认停用，不锁整页签」）：停用这一行时别的行照常能改名、停用，加新的照常能加
  const [行忙, set行忙] = useState<ReadonlySet<string>>(() => new Set());
  const 忙 = (键: string) => 行忙.has(键);
  const 跑 = async (键: string, f: () => 结果, 成了?: string) => {
    set行忙((m) => new Set(m).add(键));
    try {
      return await 卡跑(f, 成了);
    } finally {
      set行忙((m) => { const n = new Set(m); n.delete(键); return n; });
    }
  };
  /** 回车连按两下时 忙 还是旧的，用 ref 按行拦（T-1001） */
  const 存着 = useRef(new Set<string>());
  const 只一次 = async (键: string, f: () => 结果, 成了: string) => {
    if (忙(键) || 存着.current.has(键)) return false;
    存着.current.add(键);
    try {
      return await 跑(键, f, 成了);
    } finally {
      存着.current.delete(键);
    }
  };
  const 加上 = async () => 新的.trim() && (await 只一次("加", () => 加(新的), "已加上")) && set新的("");
  const 改名 = async () => 改名中 && (await 只一次(改名中.id, () => 改(改名中.id, { name: 改名中.name }), "已改名")) && set改名中(null);

  return (
    <Card title={title} extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>{说明}</div>
      {项们.length === 0 && <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>还没有{叫法}</div>}
      {项们.map((r) => (
        <Fragment key={r.id}>
        <div className="dict-row" style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0 }}>
          {改名中?.id === r.id ? (
            <Space.Compact style={{ flex: "1 1 auto", minWidth: 0 }}>
              <Input data-set-id="project.dict_rename"
                autoFocus
                maxLength={20}
                aria-label={`「${r.name}」的新名字`}
                value={改名中.name}
                onChange={(e) => set改名中({ id: r.id, name: e.target.value })}
                onPressEnter={(e) => 真回车(e) && void 改名()}
              />
              <Button data-set-id="project.act.projectsettingstab3" onClick={() => set改名中(null)}>取消</Button>
              <WhyOff why={!改名中.name.trim() && "名字不能空着"}><Button data-set-id="project.act.projectsettingstab2" type="primary" disabled={忙(r.id) || !改名中.name.trim()} onClick={() => void 改名()}>保存</Button></WhyOff>
            </Space.Compact>
          ) : (
            <>
              <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: r.active ? undefined : "var(--text-muted)" }} title={r.name}>{r.name}</span>
              {!r.active && <Tag>已停用</Tag>}
              {r.系统用 && <Tooltip title={`系统用：${r.系统用}。只能改显示名，不能停用`}><Tag tabIndex={0}>系统用</Tag></Tooltip>}
              {r.用的人 > 0 && <span style={{ color: "var(--text-muted)", fontSize: 12, flex: "0 0 auto" }}>{r.用的人} {用的说法}</span>}
              {!挡 && (
                <>
                  <Button data-set-id="project.act.projectsettingstab4" size="small" type="text" disabled={忙(r.id)} onClick={() => set改名中({ id: r.id, name: r.name })}>改名</Button>
                  {r.系统用 || (锁死 && r.active) ? null : r.active ? (
                    // 字典停用（原型 st.dict，P-界面-40 原地确认）：按钮自己变成问句，一行后果
                    <InlineConfirm 问={停用说明} 是="停用" 中性 做={async () => ({ ok: await 跑(r.id, () => 改(r.id, { active: false }), "已停用") })}>
                      <Button size="small" type="text" disabled={忙(r.id)}>停用</Button>
                    </InlineConfirm>
                  ) : (
                    <Button data-set-id="project.act.projectsettingstab5" size="small" type="text" disabled={忙(r.id)} onClick={() => void 跑(r.id, () => 改(r.id, { active: true }), "已启用")}>启用</Button>
                  )}
                </>
              )}
            </>
          )}
        </div>
        {改名中?.id === r.id && 改名说明 && <div className="fm-help">{改名说明}</div>}
        </Fragment>
      ))}
      {!挡 && !锁死 && (
        <div className="set-dict-add">
          <Input data-set-id="project.dict_new" placeholder={新的提示} aria-label={`新${叫法}名`} maxLength={20} value={新的} onChange={(e) => set新的(e.target.value)} onPressEnter={(e) => 真回车(e) && void 加上()} />
          <WhyOff why={!新的.trim() && `先写新${叫法}名`}><Button data-set-id="project.act.projectsettingstab6" disabled={忙("加") || !新的.trim()} onClick={() => void 加上()}>加上</Button></WhyOff>
        </div>
      )}
    </Card>
  );
}
