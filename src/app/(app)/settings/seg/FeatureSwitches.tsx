"use client";

import { useState, type ReactNode } from "react";
import { Card, Select, Switch, type SwitchProps } from "antd";
import { 开关of, 开关后果of, 父关着打不开, type 开关键 } from "@/lib/enterprise/switch-table";
import { 规则名话 } from "@/lib/biz-core/rules-table";
import { 按时段写 } from "@/lib/biz-core/quiet-hours";
import { 设扫库检测, 设重复咨询沉睡自动分配, 设待认领提醒, 设市场判定, 设公海按业务线 } from "@/actions/lead-assign-actions";
import { 设认领评级 } from "../pool-rating-switch-actions";
import { 设新建限角色 } from "../create-roles-actions";
import { 设教练范围开关, 设教练范围名单 } from "../coach-scope-actions";
import { 设粘贴开关 } from "../paste-switch-actions";
import { 设置卡口 } from "@/packs/settings-cards";
import { 设停表总开关 } from "../stop-clock-switch-actions";
import { 角色名 } from "@/lib/role-policy";
import { 能加进教练名单, 有销售角色们, 名单展开后人数 } from "@/lib/biz-core/coach-scope";
import type { 业务角色 } from "@/lib/role-policy";
import type { OrgCtx } from "./org-shared";
import { LastLine } from "../SegExtras";
import { DescLine, GoDetail } from "./SwitchDesc";
import { useFlip } from "@/components/settings/use-flip";

/**
 * 功能开关：市场判定、扫库检测、重复咨询沉睡分配、待认领提醒这几个单键开关（含首页粘贴聊天 4 项、飞书消息直写）（原只在「开关总览」里有入口，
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
  { 键: "pool_by_line", 锚: "org.switch.pool_by_line", 渲: (p) => <Switch data-set-id="org.switch.pool_by_line" {...p} />, testid: "feat-switch-pool-by-line", 动作: 设公海按业务线 },
  { 键: "pool_rating", 锚: "org.switch.pool_rating", 渲: (p) => <Switch data-set-id="org.switch.pool_rating" {...p} />, testid: "feat-switch-pool-rating", 动作: 设认领评级 },
  { 键: "create_roles", 锚: "org.switch.create_roles", 渲: (p) => <Switch data-set-id="org.switch.create_roles" {...p} />, testid: "feat-switch-create-roles", 动作: 设新建限角色 },
  { 键: "coach_scope", 锚: "org.switch.coach_scope", 渲: (p) => <Switch data-set-id="org.switch.coach_scope" {...p} />, testid: "feat-switch-coach-scope", 动作: 设教练范围开关 },
  // 自动分配（付费，T-0577）：能力开关，没设 = 开
  { 键: "auto_assign", 锚: "org.switch.auto_assign", 渲: (p) => <Switch data-set-id="org.switch.auto_assign" {...p} />, testid: "feat-switch-auto-assign", 动作: (v) => 设粘贴开关("auto_assign", v) },
  // 批量转让、每人每月限额（付费，T-0813）：同上，没设 = 开
  { 键: "bulk_transfer", 锚: "org.switch.bulk_transfer", 渲: (p) => <Switch data-set-id="org.switch.bulk_transfer" {...p} />, testid: "feat-switch-bulk-transfer", 动作: (v) => 设粘贴开关("bulk_transfer", v) },
  { 键: "lead_quota", 锚: "org.switch.lead_quota", 渲: (p) => <Switch data-set-id="org.switch.lead_quota" {...p} />, testid: "feat-switch-lead-quota", 动作: (v) => 设粘贴开关("lead_quota", v) },
  // 首页粘贴聊天 4 项 + 飞书消息直写总入口（E-1084，12-08；原「开关总览」里的入口，总览删后补回这里）
  { 键: "paste_direct_write", 锚: "org.switch.paste_direct_write", 渲: (p) => <Switch data-set-id="org.switch.paste_direct_write" {...p} />, testid: "feat-switch-paste-direct-write", 动作: (v) => 设粘贴开关("paste_direct_write", v) },
  { 键: "paste_confirm_first", 锚: "org.switch.paste_confirm_first", 渲: (p) => <Switch data-set-id="org.switch.paste_confirm_first" {...p} />, testid: "feat-switch-paste-confirm-first", 动作: (v) => 设粘贴开关("paste_confirm_first", v) },
  { 键: "paste_autofill", 锚: "org.switch.paste_autofill", 渲: (p) => <Switch data-set-id="org.switch.paste_autofill" {...p} />, testid: "feat-switch-paste-autofill", 动作: (v) => 设粘贴开关("paste_autofill", v) },
  { 键: "paste_autoadvance", 锚: "org.switch.paste_autoadvance", 渲: (p) => <Switch data-set-id="org.switch.paste_autoadvance" {...p} />, testid: "feat-switch-paste-autoadvance", 动作: (v) => 设粘贴开关("paste_autoadvance", v) },
  { 键: "feishu_inbound", 锚: "org.switch.feishu_inbound", 渲: (p) => <Switch data-set-id="org.switch.feishu_inbound" {...p} />, testid: "feat-switch-feishu-inbound", 动作: (v) => 设粘贴开关("feishu_inbound", v) },
  { 键: "feishu_notice_card", 锚: "org.switch.feishu_notice_card", 渲: (p) => <Switch data-set-id="org.switch.feishu_notice_card" {...p} />, testid: "feat-switch-feishu-notice-card", 动作: (v) => 设粘贴开关("feishu_notice_card", v) },
  { 键: "recording_star", 锚: "org.switch.recording_star", 渲: (p) => <Switch data-set-id="org.switch.recording_star" {...p} />, testid: "feat-switch-recording-star", 动作: (v) => 设粘贴开关("recording_star", v) },
  { 键: "script_library", 锚: "org.switch.script_library", 渲: (p) => <Switch data-set-id="org.switch.script_library" {...p} />, testid: "feat-switch-script-library", 动作: (v) => 设粘贴开关("script_library", v) },
  { 键: "finance_mgmt", 锚: "org.switch.finance_mgmt", 渲: (p) => <Switch data-set-id="org.switch.finance_mgmt" {...p} />, testid: "feat-switch-finance-mgmt", 动作: (v) => 设粘贴开关("finance_mgmt", v) },
  { 键: "multi_contract", 锚: "org.switch.multi_contract", 渲: (p) => <Switch data-set-id="org.switch.multi_contract" {...p} />, testid: "feat-switch-multi-contract", 动作: (v) => 设粘贴开关("multi_contract", v) },
  { 键: "invoice_ocr", 锚: "org.switch.invoice_ocr", 渲: (p) => <Switch data-set-id="org.switch.invoice_ocr" {...p} />, testid: "feat-switch-invoice-ocr", 动作: (v) => 设粘贴开关("invoice_ocr", v) },
  { 键: "payment_fx", 锚: "org.switch.payment_fx", 渲: (p) => <Switch data-set-id="org.switch.payment_fx" {...p} />, testid: "feat-switch-payment-fx", 动作: (v) => 设粘贴开关("payment_fx", v) },
  { 键: "finance_board", 锚: "org.switch.finance_board", 渲: (p) => <Switch data-set-id="org.switch.finance_board" {...p} />, testid: "feat-switch-finance-board", 动作: (v) => 设粘贴开关("finance_board", v) },
  { 键: "receipt_ocr", 锚: "org.switch.receipt_ocr", 渲: (p) => <Switch data-set-id="org.switch.receipt_ocr" {...p} />, testid: "feat-switch-receipt-ocr", 动作: (v) => 设粘贴开关("receipt_ocr", v) },
  { 键: "contract_ocr", 锚: "org.switch.contract_ocr", 渲: (p) => <Switch data-set-id="org.switch.contract_ocr" {...p} />, testid: "feat-switch-contract-ocr", 动作: (v) => 设粘贴开关("contract_ocr", v) },
  { 键: "settle_pick", 锚: "org.switch.settle_pick", 渲: (p) => <Switch data-set-id="org.switch.settle_pick" {...p} />, testid: "feat-switch-settle-pick", 动作: (v) => 设粘贴开关("settle_pick", v) },
  { 键: "settle_base_off", 锚: "org.switch.settle_base_off", 渲: (p) => <Switch data-set-id="org.switch.settle_base_off" {...p} />, testid: "feat-switch-settle-base-off", 动作: (v) => 设粘贴开关("settle_base_off", v) },
  { 键: "attach_usage", 锚: "org.switch.attach_usage", 渲: (p) => <Switch data-set-id="org.switch.attach_usage" {...p} />, testid: "feat-switch-attach-usage", 动作: (v) => 设粘贴开关("attach_usage", v) },
  { 键: "onboarding_guide", 锚: "org.switch.onboarding_guide", 渲: (p) => <Switch data-set-id="org.switch.onboarding_guide" {...p} />, testid: "feat-switch-onboarding-guide", 动作: (v) => 设粘贴开关("onboarding_guide", v) },
  { 键: "dedup_trace_card", 锚: "org.switch.dedup_trace_card", 渲: (p) => <Switch data-set-id="org.switch.dedup_trace_card" {...p} />, testid: "feat-switch-dedup-trace-card", 动作: (v) => 设粘贴开关("dedup_trace_card", v) },
  // 按人停表总开关（T-0701）：Setting 开关，不是能力开关；接收日历是它的子开关（父关着只拦打开）
  { 键: "stop_clock", 锚: "org.switch.stop_clock", 渲: (p) => <Switch data-set-id="org.switch.stop_clock" {...p} />, testid: "feat-switch-stop-clock", 动作: (v) => 设停表总开关(v) },
  { 键: "receive_calendar", 锚: "org.switch.receive_calendar", 渲: (p) => <Switch data-set-id="org.switch.receive_calendar" {...p} />, testid: "feat-switch-receive-calendar", 动作: (v) => 设粘贴开关("receive_calendar", v) },
  { 键: "prebrief_push", 锚: "org.switch.prebrief_push", 渲: (p) => <Switch data-set-id="org.switch.prebrief_push" {...p} />, testid: "feat-switch-prebrief-push", 动作: (v) => 设粘贴开关("prebrief_push", v) },
];

export type 功能开关键 = 开关键;
export const 功能开关键们: readonly 开关键[] = 项们.map((p) => p.键);
/** 裸 = 只出开关行、不带卡片标题（线索分配 5 步里用） */
export default function FeatureSwitchesCard({ ctx, 只: 只摆, 裸, 只拨 }: { ctx: OrgCtx; 只?: readonly 开关键[]; 裸?: boolean; 只拨?: boolean }) {
  const { value, 能改, 忙, 占, 刷新, 问后果, 就地, 只看 } = ctx;
  const 值 = value.功能开关 as Partial<Record<开关键, boolean>> | null | undefined;
  // 点下去先按拨的显示（有后果框的：确认了才变）
  const [显, 先变] = useFlip();
  if (!值) return null;
  const 开着 = (k: 开关键) => 显(!!值[k], k);
  const 拨 = async (p: 项, v: boolean) => {
    const s = 开关of[p.键];
    const 键 = `功能-${p.键}`;
    if (忙(键)) return;
    const 做 = () => 先变(!!值[p.键], v, () => p.动作(v), p.键);
    占(键, true);
    try {
      // 打开「教练只看被设的人」前：列出勾了教练、还没设人的人（没有就不多一条）
      const 没设的 = p.键 === "coach_scope" && v
        ? value.成员.filter((m) => m.bizRole.split(",").includes("coach") && !m.bizRole.split(",").some((r) => r === "director" || r === "admin") && 名单展开后人数(value.教练范围名单?.[m.id] ?? [], m.id, value.成员, value.部门) === 0).map((m) => m.name)
        : [];
      // 同开关总览：只多一个入口的（扫库检测）和「关不问」的关掉一步完成；其余先说后果
      if (s.小 || (!v && s.关不问) || (p.键 === "coach_scope" && v && !没设的.length)) {
        const r = await 做();
        if (!r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
        else { 就地.success(v ? `已打开「${s.名}」` : `已关掉「${s.名}」`); 刷新(键); }
        return;
      }
      const 注意 = 没设的.length ? [`这几位还没设负责范围，打开后他们作为教练看不到任何人的客户和项目（兼销售管理的，原来的范围不变）：${没设的.join("、")}`] : [];
      const 后 = 开关后果of(p.键, v, { 注意 });
      const 成了 = await 问后果({ ...后, 后果: 后.后果.map((x) => ({ ...x, 话: 按时段写(x.话, value.免打扰时段) })), 做 });
      if (成了) 刷新(键);
    } catch {
      就地.error("没改成，请稍后再试");
    } finally {
      占(键, false);
    }
  };
  const 行们 = (
      <div className="org-rules">
        {项们.filter((p) => !只摆 || 只摆.includes(p.键)).map((p) => {
          const s = 开关of[p.键];
          // 子开关：父关着只拦「打开」，开着的照样能关
          // 父开关：lead_assign 看组织规则「线索分配」；粘贴直写（自动填入 / 自动推进的父）看它实际生效的值（含刚拨的）
          const 父关了 = !!s.parent && (s.parent === "lead_assign" ? !value.规则开着.线索分配 : !开着(s.parent));
          const 父名 = s.parent === "lead_assign" || !s.parent ? 规则名话("线索分配", value.没限额) : 开关of[s.parent].名;
          const 授权未含 = (p.键 === "paste_direct_write" && !!value.直写授权未含) || (p.键 === "receive_calendar" && !!value.接收日历授权未含) || (p.键 === "auto_assign" && !!value.自动分配授权未含) || !!value.授权未含们?.some((k) => k === p.键);
          const 打不开 = 父关了 && !开着(p.键);
          const 不起作用 = 父关了 && 开着(p.键);
          return (
            <div className={`org-rule${s.parent ? " org-rule-kid" : ""}${打不开 || 不起作用 ? " org-rule-off" : ""}`} key={p.键} id={p.锚}>
              {p.渲({ checked: 开着(p.键), disabled: !能改 || 忙(`功能-${p.键}`) || 打不开, "aria-label": s.名, title: 打不开 ? 父关着打不开(父名) : undefined,
                onChange: (v) => void 拨(p, v), "data-testid": p.testid })}
              <b className="org-rule-name">{s.名}</b>
              <DescLine 文={s.what} />
              <LastLine k={p.键} 值={!!值[p.键]} />
              {打不开 && <p className="org-rule-say org-rule-lock" role="note">{父关着打不开(父名)}，现在打不开</p>}
              {p.键 === "create_roles" && (只拨 ? <GoDetail 锚={p.锚} tab="lead" /> : <新建限角色名单 ctx={ctx} 开着={开着(p.键)} />)}
              {p.键 === "finance_board" && (只拨 ? <GoDetail 锚={p.锚} tab="commission" /> : <设置卡口.FinanceGateMode ctx={ctx} 开着={开着(p.键)} />)}
              {p.键 === "coach_scope" && (只拨 ? <GoDetail 锚={p.锚} tab="visibility" /> : <CoachScopeList ctx={ctx} 开着={开着(p.键)} />)}
              {不起作用 && <p className="org-rule-say org-rule-lock" role="note">{父关着打不开(父名)}；现在开着不起作用，可以关掉</p>}
              {授权未含 && <p className="org-rule-say org-rule-lock" role="note" data-testid={p.键 === "receive_calendar" ? "feat-switch-receive-license-note" : p.键 === "auto_assign" ? "feat-switch-auto-assign-license-note" : p.键 === "paste_direct_write" ? "feat-switch-paste-license-note" : `${p.testid}-license-note`}>授权未含，不起作用（库里已开，授权文件没包含这个功能）</p>}
            </div>
          );
        })}
      </div>
  );
  if (裸) return 行们;
  return (
    <Card title="功能开关" extra={只看} data-testid="org-feature-switches">
      <p className="muted">每个功能单独拨，打开前会先说清后果。</p>
      {行们}
    </Card>
  );
}

/** 「新建客户限角色」开关旁：打开前核名单（1212A-71）。现在能新建、角色里没有销售 / 渠道运营 / 项目运营的在用成员；点开看是谁、什么角色 */
function 新建限角色名单({ ctx, 开着 }: { ctx: OrgCtx; 开着: boolean }) {
  const ids = ctx.value.新建限角色待拦ids;
  if (!ids) return null;
  const 人们 = ctx.value.成员.filter((m) => ids.includes(m.id));
  const 角色话 = (bizRole: string) => bizRole.split(",").filter(Boolean).map((r) => 角色名[r as 业务角色] ?? r).join("、") || "未设业务角色";
  return (
    <div className="org-rule-say" data-testid="create-roles-blocked">
      <span data-testid="create-roles-blocked-count">{开着 ? "现在有" : "打开后会有"} {ids.length} 位在用成员不能新建</span>
      {ids.length > 0 && (
        <details data-testid="create-roles-blocked-list">
          <summary>看名单</summary>
          <ul>
            {人们.map((m) => (
              <li key={m.id}>{m.name}（{角色话(m.bizRole)}）</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * 「销售教练只看被设的人」开关下面：每位销售教练一行，选他带哪些人（6.3，E-1211 / E-1220）。
 * 名单为空 = 这位教练看不到任何人的客户和项目（只剩公海、看板、自己入组的）；名单里已停用的人照认，显示成「已停用」。选一下存一下，写入口在 coach-scope-actions.ts
 */
function CoachScopeList({ ctx, 开着 }: { ctx: OrgCtx; 开着: boolean }) {
  const { value, 能改, 就地, 刷新 } = ctx;
  const 存的 = value.教练范围名单;
  const [改了, set改了] = useState<Record<string, string[]>>({});
  const [忙, set忙] = useState<string | null>(null);
  if (!存的) return null;
  const 教练们 = value.成员.filter((m) => m.bizRole.split(",").includes("coach") && !m.bizRole.split(",").some((r) => r === "director" || r === "admin"));
  const 名 = (id: string) => value.成员.find((m) => m.id === id)?.name;
  // T-0450：下拉只列在职且有销售 / 销售管理角色的人、底下有这类人的部门；教练自己不列；已经在名单里的其他人、停用的、已删的照旧显示（可去掉）
  const 是销售 = (m: { bizRole: string }) => 有销售角色们(m.bizRole.split(","));
  const 有销售的部门 = new Set<string>();
  for (const m of value.成员) if (m.deptId && 是销售(m)) for (let d: string | null | undefined = m.deptId, n = 0; d && !有销售的部门.has(d) && n < 50; n++) { 有销售的部门.add(d); d = value.部门.find((x) => x.id === d)?.parentId; }
  const 选项们 = (coachId: string, ids: string[]) => {
    const 停 = value.教练范围停用们 ?? [];
    return [
      ...value.部门.filter((d) => 有销售的部门.has(d.id) || ids.includes(`dept:${d.id}`)).map((d) => ({ value: `dept:${d.id}`, label: `部门：${d.name}（含下级）` })),
      ...value.成员.filter((m) => m.id !== coachId && (是销售(m) || ids.includes(m.id))).map((m) => ({ value: m.id, label: m.name })),
      ...停.filter((u) => u.id !== coachId && (能加进教练名单(false, u.角色们) || ids.includes(u.id))).map((u) => ({ value: u.id, label: `${u.name}（已停用${(u.角色们 ?? []).length ? "" : "，没存角色"}）` })),
      ...ids.filter((id) => !id.startsWith("dept:") && !名(id) && !停.some((u) => u.id === id)).map((id) => ({ value: id, label: "已停用成员" })),
      ...ids.filter((id) => id.startsWith("dept:") && !value.部门.some((d) => `dept:${d.id}` === id)).map((id) => ({ value: id, label: "已删除的部门" })),
    ];
  };
  const 存 = async (coachId: string, ids: string[]) => {
    set改了((x) => ({ ...x, [coachId]: ids }));
    set忙(coachId);
    try {
      const r = await 设教练范围名单(coachId, ids);
      if (!r.ok) {
        set改了((x) => { const { [coachId]: _去, ...余 } = x; return 余; });
        就地.error(r.error);
      } else {
        就地.success("已保存");
        刷新(`功能-coach_scope`);
      }
    } catch {
      set改了((x) => { const { [coachId]: _去, ...余 } = x; return 余; });
      就地.error("没改成，请稍后再试");
    } finally {
      set忙(null);
    }
  };
  return (
    <div className="org-rule-say" data-testid="coach-scope-list">
      <span>{开着 ? "现在" : "打开后"}按下面的名单收窄；没选人的教练看不到任何人的客户和项目（只剩公海、看板、自己入组的；话术库按它自己的名单走）</span>
      {教练们.length === 0 && <p className="muted">还没有销售教练</p>}
      {教练们.map((c) => {
        const ids = 改了[c.id] ?? 存的[c.id] ?? [];
        return (
          <div key={c.id} className="coach-scope-row" data-testid={`coach-scope-row-${c.id}`}>
            <b>{c.name}</b> 带：
            <Select
              data-set-id="org.coach_scope.list" aria-label={`${c.name}带的人`}
              mode="multiple" allowClear showSearch optionFilterProp="label" placeholder="选他带的人或部门（不选 = 看不到任何人的）"
              value={ids} disabled={!能改 || 忙 === c.id} popupMatchSelectWidth={false}
              options={选项们(c.id, ids)}
              onChange={(v: string[]) => void 存(c.id, v)}
              data-testid={`coach-scope-select-${c.id}`}
            />
          </div>
        );
      })}
    </div>
  );
}
