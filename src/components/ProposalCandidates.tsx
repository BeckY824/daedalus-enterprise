"use client";

import { useEffect, useRef, useState } from "react";
import { 取候选客户们, 取换人现值, type 候选客户们 } from "@/app/(app)/dashboard/candidates";
import type { Proposal } from "@/lib/agent/proposals";
import { 是项目卡 } from "@/lib/agent/project-proposals";
import type { 同换 } from "@/components/swap-store";
import SwapBar from "@/components/SwapBar";
import { 换人钮可点, 可换人的卡 } from "@/lib/swap-state";
import { 换人重拼备注, 备注还差, 备注要写话 } from "@/lib/swap-remark";

/**
 * T-0392 首页 AI 确认卡：命中的客户有重名 / 很像的几位时，卡上写客户编号并列出其余候选（最多 5 位，服务端按我看得见的范围给），可换人再确认。
 * 没重名什么都不画、不多一步。候选总是按最初出卡的那位取；换人后记着最初那位（换自），applyProposal 再核「这位还在候选里、我看得见」，
 * 写入以点的那位为准。现值（卡出来时那位的旧值）换人后作废，由服务端取新这位此刻的现值重新带上（取换人现值），改档案 / 改状态照旧核被同事改过。
 */
export { 可换人的卡 };

/** 取候选最多等这么久：超时按「没查到有没有重名」放开，之后才回来的结果不再改卡 */
export const 取候选超时毫秒 = 8000;

export type { 同换 } from "@/components/swap-store";

export default function ProposalCandidates({ 原, 现, 忙, 换, 自己, 同换, 带条, 最初 }: { 最初?: Proposal; 原: string; 现: Proposal; 忙: boolean; 换: (p: Proposal) => void; 自己: string; 同换: 同换; 带条?: boolean }) {
  const [候选, set候选] = useState<候选客户们 | null>(null);
  const { 状态, 读, 发, 新令 } = 同换;
  const 我 = 状态.卡们.find((c) => c.id === 自己);
  /** 卡上最新的样子：取现值回来时在这上面改，不用点之前的旧样子盖掉期间改的格 */
  const 现Ref = useRef(现);
  useEffect(() => { 现Ref.current = 现; });
  // 取候选：8 秒没回按「没查到有没有重名」放开，之后才回来的不再改
  const 取中 = 我?.候选.态 === "取中";
  useEffect(() => {
    if (!取中) return;
    let 完 = false;
    const 收 = (做: () => void) => { if (完) return; 完 = true; clearTimeout(钟); 做(); };
    const 败 = () => 收(() => 发({ 类: "候选败", id: 自己 }));
    const 钟 = setTimeout(败, 取候选超时毫秒);
    取候选客户们(原).then(
      (r) => 收(() => { set候选(r); 发({ 类: "候选到", id: 自己, 文们: r ? Object.fromEntries([[原, r.本人], ...r.候选.map((c) => [c.id, c.文])]) : null }); }),
      败,
    );
    return () => { 完 = true; clearTimeout(钟); };
  }, [原, 自己, 发, 取中]);
  useEffect(() => () => 发({ 类: "卸载", id: 自己 }), [自己, 发]);
  // 核对中且这张要现值：按状态里的令号取新那位此刻的现值，8 秒没回 = 这次整个不换；令号对不上的结果由状态拒收
  const 当换 = 状态.换;
  const 要现值 = 当换?.阶段 === "核对" && 当换.范围.includes(自己) && !!我?.要现值 && !当换.值们[自己];
  const 令号 = 要现值 ? 当换!.令 : 0;
  const 要目标 = 要现值 ? 当换!.目标 : undefined;
  useEffect(() => {
    if (!令号 || !要目标) return;
    let 完 = false;
    const 收 = (做: () => void) => { if (完) return; 完 = true; clearTimeout(钟); 做(); };
    const 钟 = setTimeout(() => 收(() => 发({ 类: "现值败", id: 自己, 令: 令号, 话: "超时" })), 取候选超时毫秒);
    取换人现值(原, 要目标).then(
      (结果) => 收(() => 发(结果 && "值" in 结果 ? { 类: "现值到", id: 自己, 令: 令号, 值: 结果.值 } : { 类: "现值败", id: 自己, 令: 令号, ...(结果 && "话" in 结果 ? { 话: 结果.话 } : {}) })),
      () => 收(() => 发({ 类: "现值败", id: 自己, 令: 令号 })),
    );
    return () => { 完 = true; clearTimeout(钟); };
  }, [令号, 要目标, 原, 自己, 发]);
  // 状态里的「现」变了（点换 / 跟着换 / 改回 / 撤销重挂）：把草稿换到那位
  const 现号 = 我?.现;
  useEffect(() => {
    const 目标 = 读().卡们.find((c) => c.id === 自己)?.现;
    if (!目标 || 现Ref.current.customerId === 目标 || 现Ref.current.kind === "add_lead" || 现Ref.current.kind === "update_channel" || 是项目卡(现Ref.current.kind)) return;
    const 文 = 读().卡们.find((c) => c.id === 自己)?.候选.文们[目标] ?? "";
    const { 现值: _现值, ...余 } = 现Ref.current as Proposal & { 现值?: unknown };
    const 新 = { ...余, customerId: 目标, customerName: 文 ? 文.split(" · ")[0] : (现Ref.current as { customerName?: string }).customerName } as Proposal & { 换自?: string; projectId?: string; 现值?: Readonly<Record<string, string>> };
    if (目标 === 原) delete 新.换自; else 新.换自 = 原;
    delete 新.projectId; // 关联项目是按客户取的，换人要重选
    delete (新 as { contactId?: string }).contactId; // 联系人是上一位客户的（T-0727）；新这位只有一位联系人的总闸会默认带上
    const 值 = 读().卡们.find((c) => c.id === 自己)?.现值值;
    if (值 && (现Ref.current.kind === "update_customer" || 现Ref.current.kind === "set_status")) 新.现值 = 值;
    // 备注是整段覆盖写的：去掉前一位的原备注、接在新这位的后面；换回最初那位且没改过字 = 还原最初写的
    if (新.kind === "update_customer") 新.changes = 换人重拼备注(新.changes, _现值 as Record<string, string> | undefined, 值, 目标 === 原 && 最初?.kind === "update_customer" ? (最初 as typeof 最初 & { 现值?: Record<string, string> }) : undefined);
    换(新);
  }, [现号, 原, 自己, 读, 换, 最初]);
  const 全 = 候选 ? [{ id: 原, 文: 候选.本人 }, ...候选.候选] : [];
  if (!候选) return 我?.候选.态 === "没查到" ? <div className="prop-cand-hint" data-testid="prop-cand-fail">没查到有没有重名</div> : null;
  const 当前 = 全.find((c) => c.id === 现号) ?? 全[0];
  const 其余 = 全.filter((c) => c.id !== 当前.id);
  return (
    <div className="prop-cand" data-testid="prop-cand">
      <div className="prop-cand-now" data-testid="prop-cand-now">客户：{当前.文}</div>
      <div className="prop-cand-hint">还有 {其余.length} 位重名 / 很像的，不是这位可以换：</div>
      {其余.map((c) => (
        <button key={c.id} type="button" className="cli-link prop-cand-pick" data-testid="prop-cand-pick" disabled={忙 || !换人钮可点(状态, 自己)} onClick={() => 发({ 类: "选人", 来自: 自己, 目标: c.id, 文: c.文, 令: 新令() })}>
          {c.文}
        </button>
      ))}
      {(现 as { 换自?: string }).换自 && 备注还差(现) === 备注要写话 && <div className="prop-cand-hint" data-testid="prop-cand-remark">换了客户，备注请重新写（现在放的是这位原来的备注），改好才能确认</div>}
      {带条 && <SwapBar 同换={同换} />}
    </div>
  );
}
