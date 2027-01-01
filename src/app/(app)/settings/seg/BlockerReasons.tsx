"use client";

import { useRef, useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Button, Card, Input, Select, Space, Tag } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import InlineConfirm from "@/components/InlineConfirm";
import { 新增原因Action, 改原因名Action, 改原因状态Action, 删原因Action, 合并原因Action } from "@/app/(app)/projects/blocker-actions";
import { 原因名上限 } from "@/lib/project-core/blocker-rules";
import type { 原因行 } from "@/lib/biz-core/blocker";
import { 结果 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 真回车 } from "@/lib/enter-key";

/**
 * 阻碍原因字典（11-01 B9 / B10）：发卡点时多选。总管理员能增、改名、启用 / 停用、删、合并；
 * 用过的只能停用（或合并进别的原因），没用过的才能删。前台新加的原因先是「待审核」，启用 = 审核通过。
 */
export default function BlockerReasonsCard({
  们, 挡, 忙, 跑,
}: {
  们: 原因行[]; 挡: string | null; 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [新名, set新名] = useState("");
  const [改名中, set改名中] = useState<{ id: string; name: string } | null>(null);
  const [并入, set并入] = useState<{ 从: string; 到?: string } | null>(null);
  useDirtyMark("seg-blocker-reasons", 新名.trim() || 改名中 || 并入 ? 1 : 0);
  const [问后果, 后果框] = useConsequence();
  const 现有 = 们.filter((r) => !r.并入);
  const 待审 = 现有.filter((r) => r.status === "待审核").length;
  const 名of = new Map(们.map((r) => [r.id, r.name]));
  /** 回车和点「添加」同一个在存标记（T-0998）：忙 是状态、连按两下时还是旧的，用 ref 拦 */
  const 加着 = useRef(false);
  const 加 = async () => {
    const n = 新名.trim();
    if (!n || 加着.current) return;
    加着.current = true;
    try {
      if (await 跑(() => 新增原因Action(n), "已添加")) set新名("");
    } finally {
      加着.current = false;
    }
  };
  const 改着 = useRef(false);
  const 存改名 = async () => {
    if (!改名中 || 改着.current) return;
    改着.current = true;
    try {
      if (await 跑(() => 改原因名Action(改名中.id, 改名中.name), "已改名")) set改名中(null);
    } finally {
      改着.current = false;
    }
  };
  return (
    <>
    {后果框}
    <Card
      title="阻碍原因"
      extra={挡 ? <span style={{ color: "var(--text-muted)" }}>{挡}</span> : 待审 > 0 && <Tag color="warning">{待审} 个待审核</Tag>}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        新建卡点时从这里多选。用过的原因不能删，只能停用或合并进别的原因（合并后旧卡点改挂到目标原因上）；
        前台新加的原因先是「待审核」，复盘页的统计里照样算，启用就算审核通过。
      </div>
      <div className="blk-reasons" role="list" aria-label="阻碍原因字典">
        {现有.map((r) => (
          <div key={r.id} className="blk-reason-row" role="listitem">
            <span className="blk-reason-name">
              {改名中?.id === r.id ? (
                <Input data-set-id="project.reason.rename"
                  size="small" autoFocus maxLength={原因名上限} value={改名中.name} aria-label="新名字"
                  onChange={(e) => set改名中({ id: r.id, name: e.target.value })}
                  onPressEnter={(e) => { if (真回车(e)) void 存改名(); }}
                />
              ) : (
                <>
                  <span className="blk-reason-text" title={r.name}>{r.name}</span>
                  {r.status === "待审核" && <Tag color="warning">待审核</Tag>}
                  {r.status === "停用" && <Tag>停用</Tag>}
                </>
              )}
            </span>
            <span className="blk-reason-used">{r.用了 ? `${r.用了} 条卡点在用` : "没用过"}</span>
            {!挡 && (
              <Space size={4} wrap className="blk-reason-ops">
                {改名中?.id === r.id ? (
                  <>
                    <Button data-set-id="project.act.projectsettingstab3" size="small" disabled={忙} onClick={() => set改名中(null)}>取消</Button>
                    <WhyOff why={!改名中.name.trim() && "先写原因名"}><Button data-set-id="project.act.projectsettingstab2" size="small" type="primary" disabled={忙 || !改名中.name.trim()} onClick={() => void 存改名()}>保存</Button></WhyOff>
                  </>
                ) : (
                  <>
                    <Button data-set-id="project.act.projectsettingstab4" size="small" type="link" disabled={忙} onClick={() => set改名中({ id: r.id, name: r.name })}>改名</Button>
                    {r.status === "启用" ? (
                      <Button data-set-id="project.act.projectsettingstab10" size="small" type="link" disabled={忙} onClick={() => void 跑(() => 改原因状态Action(r.id, "停用"), "已停用")}>停用</Button>
                    ) : (
                      <Button data-set-id="project.act.projectsettingstab11" size="small" type="link" disabled={忙} onClick={() => void 跑(() => 改原因状态Action(r.id, "启用"), r.status === "待审核" ? "已审核通过" : "已启用")}>
                        {r.status === "待审核" ? "审核通过" : "启用"}
                      </Button>
                    )}
                    <WhyOff why={!现有.some((x) => x.id !== r.id && x.status === "启用") && "没有别的启用中的原因可以并进去"}><Button data-set-id="project.act.projectsettingstab11" size="small" type="link" disabled={忙 || !现有.some((x) => x.id !== r.id && x.status === "启用")} onClick={() => set并入({ 从: r.id })}>合并到…</Button></WhyOff>
                    {r.用了 === 0 && (
                      <InlineConfirm 问="没有卡点用它，删了就没了" 做={async () => ({ ok: await 跑(() => 删原因Action(r.id), "已删除") })}>
                        <Button size="small" type="link" danger disabled={忙}>删除</Button>
                      </InlineConfirm>
                    )}
                  </>
                )}
              </Space>
            )}
            {并入?.从 === r.id && (
              <div className="blk-reason-merge">
                <span>把「{r.name}」合并到</span>
                <Select data-set-id="project.reason.merge"
                  size="small" showSearch optionFilterProp="label" placeholder="选目标原因" aria-label="合并到哪个原因"
                  style={{ width: 180 }} popupMatchSelectWidth={false} value={并入.到}
                  onChange={(v: string) => set并入({ 从: r.id, 到: v })}
                  options={现有.filter((x) => x.id !== r.id && x.status === "启用").map((x) => ({ value: x.id, label: x.name }))}
                />
                <Button data-set-id="project.act.projectsettingstab3" size="small" disabled={忙} onClick={() => set并入(null)}>取消</Button>
                <WhyOff why={!并入.到 && "先选合并到哪个原因"}><Button data-set-id="project.act.projectsettingstab12"
                  size="small" type="primary" disabled={忙 || !并入.到}
                  onClick={async () => {
                    // 卡点原因合并（原型 st.merge，P-界面-40 后果框）：写明几条卡点会改、拆不回
                    const 到 = 并入.到!;
                    const 到名 = 名of.get(到) ?? "";
                    if (await 问后果({
                      题: `把「${r.name}」合并到「${到名}」`,
                      后果: [
                        { 标: "会改", 级: "警", 话: r.用了 ? `${r.用了} 条卡点的原因改成「${到名}」` : "现在没有卡点用它" },
                        { 标: "拆不回", 级: "危", 话: `合并后「${r.name}」不再单独出现，之后也拆不回来` },
                      ],
                      是: "合并",
                      做: async () => ({ ok: await 跑(() => 合并原因Action(r.id, 到), `已合并到「${到名}」`) }),
                    })) set并入(null);
                  }}
                >合并</Button></WhyOff>
              </div>
            )}
          </div>
        ))}
      </div>
      {!挡 && (
        <Space.Compact style={{ marginTop: 12, width: "100%", maxWidth: 360 }}>
          <Input data-set-id="project.reason.new"
            aria-label="新阻碍原因" placeholder="新原因，比如：交期冲突" maxLength={原因名上限}
            value={新名} onChange={(e) => set新名(e.target.value)} onPressEnter={(e) => { if (真回车(e)) void 加(); }}
          />
          <WhyOff why={!新名.trim() && "先写新原因"}><Button data-set-id="project.act.projectsettingstab13" type="primary" disabled={忙 || !新名.trim()} onClick={() => void 加()}>添加</Button></WhyOff>
        </Space.Compact>
      )}
    </Card>
    </>
  );
}
