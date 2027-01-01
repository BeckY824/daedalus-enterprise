"use client";

import { useSaved, 存记 } from "@/lib/settings-draft";
import { 只有总管理能改话 } from "@/lib/project-core/commission-rate-words";
import { useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Card } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/app/(app)/settings/SaveBar";
import { 改提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 提成范围们, type 三套提成比例, type 三套提成提交, type 提成范围 } from "@/packs/finance/lib/commission";
import { 存法 } from "@/app/(app)/settings/seg/project-shared";
import RateInput from "@/app/(app)/settings/seg/RateInput";
import { 比例格问题, type 比例格 } from "@/lib/project-core/rate-input";
import { 原底价名 } from "@/lib/project-core/settle-names";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";

/**
 * 提成比例（企业版）：底价提成 = 项目底价 × A，溢价提成 = 项目溢价 × B。内贸、外贸、不限三套，按项目负责人的业务线取（10-27 会议）。
 * 老板、总管理员能改，每次改动进操作记录。改了以后没赢单的项目预估马上按新比例算；已经赢单的实际提成不变
 */
const 范围说明: Record<提成范围, string> = {
  内贸: "负责人业务线是内贸",
  外贸: "负责人业务线是外贸",
  不限: "两边都做、没设业务线",
};
type 哪格 = "底价比例" | "溢价比例";
/** 草稿只放改过的格，保存也只交这些（T-0749）；没改过的一直照库里的新值显示 */
type 草稿比例 = Partial<Record<提成范围, Partial<Record<哪格, 比例格>>>>;
const 两格 = [["底价比例", "底价提成比例"], ["溢价比例", "溢价提成比例"]] as const;
/** 去掉和库里一样的格（存好了的、改回原样的） */
const 只留改过 = (草稿: 草稿比例, 比例: 三套提成比例): 草稿比例 => Object.fromEntries(提成范围们.flatMap((k) => {
  const 剩 = Object.entries(草稿[k] ?? {}).filter(([格, v]) => v !== 比例[k][格 as 哪格]);
  return 剩.length ? [[k, Object.fromEntries(剩)]] : [];
}));

export default function RatesCard({
  比例, 能改, 忙, 存, 底价叫 = 原底价名,
}: {
  比例: 三套提成比例; 能改: boolean; 忙: boolean; 存: 存法;
  /** 底价叫：「财务管理」开着叫结算底价，关着仍是项目底价（lib/project-core/settle-names.ts 一处定） */
  底价叫?: string;
}) {
  const [草稿, set草稿] = useState<草稿比例>({});
  // 存完或别人存过，页面拿到新的比例：已经存进去的格从草稿里去掉，不把旧值当成改动再交一遍（同按人设置）
  const [底, 记存] = useSaved(比例);
  const [上回, set上回] = useState(底);
  if (上回 !== 底) { set上回(底); set草稿(只留改过(草稿, 底)); }
  const 值 = (k: 提成范围) => ({ ...底[k], ...草稿[k] });
  const 保存 = () => 存记(() => 存(() => 改提成比例(草稿 as 三套提成提交)), () => 记存(Object.fromEntries(提成范围们.map((k) => [k, 值(k)])) as unknown as 三套提成比例));
  // 填错的格先说，再说空着的（业务线的格不能空）
  const 查 = (话: (v: 比例格 | undefined, 叫法: string) => string | null) => 提成范围们.flatMap((k) => 两格.map(([格, 叫法]) => { const 错 = 话(草稿[k]?.[格], 叫法); return 错 && `${k}：${错}`; })).find(Boolean);
  const 问题 = 查((v, 叫法) => 比例格问题(v ?? null, 叫法)) || 查((v, 叫法) => (v === null ? `${叫法}要填一个数` : null));
  const 改了 = Object.keys(草稿).length > 0;
  useDirtyMark("seg-rates", 改了 ? 1 : 0, {
    名: "提成比例", 存: () => 问题 ? { ok: false, error: 问题 } : 保存(),
    弃: () => set草稿({}),
  });
  const 改 = (k: 提成范围, 哪个: 哪格, v: 比例格) => set草稿((d) => 只留改过({ ...d, [k]: { ...d[k], [哪个]: v } }, 底));
  return (
    <Card title="提成比例" extra={!能改 && <span style={{ color: "var(--text-muted)" }}>{只有总管理能改话}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        底价提成 = {底价叫} × 底价比例；溢价提成 =（成交金额 − {底价叫}）× 溢价比例，成交金额低于底价时溢价算 0、底价提成按成交金额 × 底价比例折算。按项目负责人的业务线用内贸 / 外贸那一套，两边都做或没设业务线的用「不限」。改了以后，还没赢单的项目按新比例预估；已经赢单的实际提成不变。
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 12 }}>
        {提成范围们.map((k) => (
          <div key={k} style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ flex: "0 0 auto", minWidth: 40, fontWeight: 600 }} title={范围说明[k]}>{k}</span>
            <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              底价比例
              <RateInput data-set-id="project.commission.floor" aria-label={`${k} 底价提成比例`} style={{ width: 120 }} disabled={!能改} value={值(k).底价比例} 改={(v) => 改(k, "底价比例", v)} />
            </span>
            <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              溢价比例
              <RateInput data-set-id="project.commission.premium" aria-label={`${k} 溢价提成比例`} style={{ width: 120 }} disabled={!能改} value={值(k).溢价比例} 改={(v) => 改(k, "溢价比例", v)} />
            </span>
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{范围说明[k]}</span>
          </div>
        ))}
      </div>
      {能改 && 改了 && 问题 && <div style={{ color: "var(--danger-text)", marginBottom: 8 }}>{问题}</div>}
      {能改 && (
        <CardSave><WhyOff why={!改了 ? 没改话 : 问题}><SaveButton disabled={忙 || !改了 || !!问题} 做={保存}>保存</SaveButton></WhyOff></CardSave>
      )}
    </Card>
  );
}
