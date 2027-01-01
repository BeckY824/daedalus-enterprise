"use client";

import { 看别人时收 } from "@/components/ViewAsContext";
import { useState, type ReactNode } from "react";
import { Button, Card, Select, Space } from "antd";
import SaveButton from "@/components/SaveButton";
import { WhyOff } from "@/components/SchemeC";
import { 没改话, 没改放弃话 } from "@/lib/disabled-why";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { useDirtyMark } from "@/lib/settings-dirty";
import { useSaved } from "@/lib/settings-draft";
import { CardSave } from "@/app/(app)/settings/SaveBar";
import { 合名单, 指定人岗位们, 缺业务角色话, type 指定人岗位 } from "@/lib/enterprise/finance-people-core";
import { 设指定人 } from "@/app/(app)/settings/org-actions";
import type { OrgCtx } from "@/app/(app)/settings/seg/org-shared";

/** 财务板块三份名单（T-1056）：总开关开着时替掉「可标已开票 / 财务名单」那张卡 */
export type 指定人卡数据 = {
  /** 原文名单，含停用的人 */
  名单: Record<指定人岗位, string[]>;
  停用: { id: string; name: string }[];
  /** 财务那份能新加的（财务身份和原来两位）；另两份能新加的。服务端 存指定人 照拦 */
  财务候选: string[];
  可进: string[];
  /** 没有业务角色的（候选和财务名单里的）：没进名单的置灰，在名单里的提示补角色 */
  财务缺角色: string[];
  /** 三份名单和候选里没有业务角色的：名字后标「岗位账号」 */
  岗位账号: string[];
  /** 只有系统管理员能改 */
  能改: boolean;
};

const 名: Record<指定人岗位, string> = { 财务: "财务名单", 生产: "生产管理名单", 发运: "发运名单" };
const 发货看到 = "加进来后多一页「发货待办」，只看到客户、货、数量、时间、自提还是叫车、地址、收货人和电话，看不到金额、欠款、放行原因和合同；进名单不等于能打开项目。新账号不要先选业务角色，先进名单，再把账号交给本人。";
const 说明: Record<指定人岗位, string> = {
  财务: `加进来后能在看得到的项目上勾「已开票」，填结算金额、${结算底价名}并确认，办项目里的财务事项；进名单不会让他多看到项目。只能新加财务身份的人（职位是财务，或在财务部门）。`,
  生产: 发货看到,
  发运: 发货看到,
};

function FinancePeopleCard({ ctx, 数据 }: { ctx: OrgCtx; 数据: 指定人卡数据 }) {
  return (
    <Card title="财务、生产管理、发运名单" extra={ctx.只看} data-testid="org-finance-people" data-set-find="财务名单 财务 生产管理 发运 发货待办 已开票 开票 结算">
      <p className="muted">这三份名单只有系统管理员能改。</p>
      {指定人岗位们.map((k) => <Row名单 key={k} 岗位={k} ctx={ctx} 数据={数据} />)}
    </Card>
  );
}

function Row名单({ 岗位, ctx, 数据 }: { 岗位: 指定人岗位; ctx: OrgCtx; 数据: 指定人卡数据 }) {
  const { value, 忙, 存 } = ctx;
  const 能改 = ctx.能改 && 数据.能改;
  const [底, 记存] = useSaved(数据.名单[岗位]);
  const 页面 = JSON.stringify(底);
  // 草稿记着改的时候看到的那份：页面刷新带来别人的加减时，自己动过的留着、没动的跟新名单（T-1581）
  const [草稿, set草稿] = useState<{ 看: string[]; 人: string[] } | null>(null);
  const 人 = 草稿 ? 合名单(草稿.看, 草稿.人, 底) : 底;
  const 改了 = JSON.stringify(人) !== 页面;
  const 候选 = new Set(岗位 === "财务" ? 数据.财务候选 : 数据.可进);
  const 缺角色 = new Set(岗位 === "财务" ? 数据.财务缺角色 : []);
  const 已在 = new Set(底);
  const 岗位号 = new Set(数据.岗位账号);
  const 带标 = (id: string, name: string) => (岗位号.has(id) || 缺角色.has(id) ? `${name}（岗位账号）` : name);
  const 选项: { value: string; name: string; label: ReactNode; disabled?: boolean }[] = value.成员.filter((m) => 候选.has(m.id) || 人.includes(m.id)).map((m) => (
    !缺角色.has(m.id) || 已在.has(m.id) ? { value: m.id, name: m.name, label: 带标(m.id, m.name) }
      : { value: m.id, name: m.name, label: `${m.name}（${缺业务角色话}）`, disabled: true }
  ));
  const 待补 = value.成员.filter((m) => 缺角色.has(m.id) && 已在.has(m.id)).map((m) => m.name);
  选项.push(...数据.停用.filter((u) => 人.includes(u.id)).map((u) => ({ value: u.id, name: u.name, label: `${u.name}（已停用）` })));
  // 存成了：服务端合出来的就是新底；途中又改了的草稿改挂到交出去的那份上，仍算没保存
  const 存草 = async () => {
    let 合出: string[] | undefined;
    const r = await 存(名[岗位], async () => { const 回 = await 设指定人(岗位, 人, 底); 合出 = 回.名单; return 回; });
    if (r.ok) {
      记存(合出 ?? 人);
      set草稿((x) => (x && x !== 草稿 ? { 看: 人, 人: x.人 } : null));
    }
    return r;
  };
  useDirtyMark(`org-finance-people-${岗位}`, 改了 ? 1 : 0, { 名: 名[岗位], 存: 存草, 弃: () => set草稿(null) });
  return (
    <div data-testid={`org-finance-people-${岗位}`}>
      <h4>{名[岗位]}</h4>
      <p className="muted">{说明[岗位]}</p>
      <Select data-set-id="org.finance_people" mode="multiple" allowClear className="org-pick" aria-label={名[岗位]} disabled={!能改 || 忙(名[岗位])}
        placeholder="还没有人（系统管理员可以代办）" optionFilterProp="name"
        value={人} onChange={(v: string[]) => set草稿({ 看: 底, 人: v })} options={选项} />
      {待补.length > 0 && <p className="muted" role="alert">{待补.join("、")}还没有业务角色，财务权限不算数，只能进发货待办。先在成员里补上角色。</p>}
      {能改 && (
        <Space wrap className="org-save-row">
          <CardSave><WhyOff why={!改了 && 没改话}><SaveButton disabled={!改了 || 忙(名[岗位])} data-testid={`org-finance-people-save-${岗位}`} 做={存草}>保存</SaveButton></WhyOff></CardSave>
          <WhyOff why={!改了 && 没改放弃话}><Button data-set-id="org.act.orgtab1" disabled={!改了 || 忙(名[岗位])} onClick={() => set草稿(null)}>放弃修改</Button></WhyOff>
        </Space>
      )}
    </div>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(FinancePeopleCard, ({ ctx }) => ({ ctx: { ...ctx, 能改: false } }));
