"use client";

import { useState, type ReactNode } from "react";
import { Card, Switch, type SwitchProps } from "antd";
import { 开关of, 开关后果of, 父关着打不开, type 开关键 } from "@/lib/enterprise/switch-table";
import { 规则 } from "@/lib/enterprise/rules-table";
import { 设扫库检测, 设重复咨询沉睡自动分配, 设待认领提醒, 设市场判定 } from "../../leads/assign-actions";
import type { OrgCtx } from "./org-shared";

/**
 * 功能开关：市场判定、扫库检测、重复咨询沉睡分配、待认领提醒这四个单键开关（原只在「开关总览」里有入口，
 * 12-07 单 2b 删掉总览后没地方拨，12-09 补回）。文案、后果框、默认值都读开关表（switch-table.ts），不另写一份。
 * 谁能拨：同原来，只有系统管理员（界面 能改，服务端各动作再判一次）。
 */
type 开关属性 = SwitchProps & { "aria-label"?: string; "data-testid"?: string };
type 项 = { 键: 开关键; 锚: string; testid: string; 渲: (p: 开关属性) => ReactNode; 动作: (v: boolean) => Promise<{ ok: boolean; error?: string }> };
const 项们: readonly 项[] = [
  { 键: "market_judge", 锚: "org.switch.market_judge", 渲: (p) => <Switch data-set-id="org.switch.market_judge" {...p} />, testid: "feat-switch-market-judge", 动作: 设市场判定 },
  { 键: "scan_detect", 锚: "org.switch.scan_detect", 渲: (p) => <Switch data-set-id="org.switch.scan_detect" {...p} />, testid: "feat-switch-scan-detect", 动作: 设扫库检测 },
  { 键: "repeat_sleep_assign", 锚: "org.switch.repeat_sleep", 渲: (p) => <Switch data-set-id="org.switch.repeat_sleep" {...p} />, testid: "feat-switch-repeat-sleep", 动作: 设重复咨询沉睡自动分配 },
  { 键: "pending_claim_remind", 锚: "org.switch.pending_claim", 渲: (p) => <Switch data-set-id="org.switch.pending_claim" {...p} />, testid: "feat-switch-pending-claim", 动作: 设待认领提醒 },
];

export default function FeatureSwitchesCard({ ctx }: { ctx: OrgCtx }) {
  const { value, 能改, 忙, 占, 刷新, 问后果, 就地, 只看 } = ctx;
  const 值 = value.功能开关 as Partial<Record<开关键, boolean>> | null | undefined;
  // 刚拨的先按拨的显示；「基于」是拨时页面上的值，页面数据一变就听页面的（同 OrgRules）
  const [拨了, set拨了] = useState<Partial<Record<开关键, { 基于: boolean; 开: boolean }>>>({});
  if (!值) return null;
  const 开着 = (k: 开关键) => {
    const x = 拨了[k];
    return x && x.基于 === !!值[k] ? x.开 : !!值[k];
  };
  const 拨 = async (p: 项, v: boolean) => {
    const s = 开关of[p.键];
    const 键 = `功能-${p.键}`;
    if (忙(键)) return;
    const 做 = async () => {
      const r = await p.动作(v);
      if (r.ok) set拨了((x) => ({ ...x, [p.键]: { 基于: !!值[p.键], 开: v } }));
      return r;
    };
    占(键, true);
    try {
      // 同开关总览：只多一个入口的（扫库检测）和「关不问」的关掉一步完成；其余先说后果
      if (s.小 || (!v && s.关不问)) {
        const r = await 做();
        if (!r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
        else { 就地.success(v ? `已打开「${s.名}」` : `已关掉「${s.名}」`); 刷新(键); }
        return;
      }
      const 成了 = await 问后果({ ...开关后果of(p.键, v), 做 });
      if (成了) 刷新(键);
    } catch {
      就地.error("没改成，请稍后再试");
    } finally {
      占(键, false);
    }
  };
  return (
    <Card title="功能开关" extra={只看} data-testid="org-feature-switches">
      <p className="muted">下面几个功能各有一个开关，单独拨，不属于上面的「组织规则」。打开前会先说清后果。</p>
      <div className="org-rules">
        {项们.map((p) => {
          const s = 开关of[p.键];
          // 子开关：父关着只拦「打开」，开着的照样能关
          const 父关了 = !!s.parent && s.parent === "lead_assign" && !value.规则开着.线索分配;
          const 打不开 = 父关了 && !开着(p.键);
          const 不起作用 = 父关了 && 开着(p.键);
          return (
            <div className="org-rule" key={p.键} id={p.锚} data-set-row="">
              {p.渲({ checked: 开着(p.键), disabled: !能改 || 忙(`功能-${p.键}`) || 打不开, "aria-label": s.名, title: 打不开 ? 父关着打不开(规则.线索分配.名) : undefined,
                onChange: (v) => void 拨(p, v), "data-testid": p.testid })}
              <b className="org-rule-name">{s.名}</b>
              <p className="muted org-rule-say">{s.what}</p>
              {打不开 && <p className="org-rule-say org-rule-lock" role="note">{父关着打不开(规则.线索分配.名)}，现在打不开</p>}
              {不起作用 && <p className="org-rule-say org-rule-lock" role="note">{父关着打不开(规则.线索分配.名)}；现在开着不起作用，可以关掉</p>}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
