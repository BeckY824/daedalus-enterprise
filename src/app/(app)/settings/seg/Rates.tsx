"use client";

import { 只有总管理能改话 } from "@/lib/project/commission-rate-words";
import { useState } from "react";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Card } from "antd";
import SaveButton from "@/components/SaveButton";
import { 改提成比例 } from "@/app/(app)/projects/commission-actions";
import { 三套提成比例问题, 提成范围们, type 三套提成比例, type 提成范围 } from "@/lib/project/commission";
import { 存法 } from "./project-shared";
import RateInput from "./RateInput";
import { 比例格问题, type 比例格 } from "@/lib/project/rate-input";
import { 原底价名 } from "@/lib/project/settle-names";

/**
 * 提成比例（企业版）：底价提成 = 项目底价 × A，溢价提成 = 项目溢价 × B。内贸、外贸、不限三套，按项目负责人的业务线取（10-27 会议）。
 * 老板、总管理员能改，每次改动进操作记录。改了以后没赢单的项目预估马上按新比例算；已经赢单的实际提成不变
 */
const 范围说明: Record<提成范围, string> = {
  内贸: "负责人业务线是内贸",
  外贸: "负责人业务线是外贸",
  不限: "两边都做、没设业务线",
};
type 草稿比例 = Record<提成范围, { 底价比例: 比例格; 溢价比例: 比例格 }>;

export default function RatesCard({
  比例, 能改, 忙, 存, 底价叫 = 原底价名,
}: {
  比例: 三套提成比例; 能改: boolean; 忙: boolean; 存: 存法;
  /** 底价叫：「财务管理」开着叫结算底价，关着仍是项目底价（lib/project/settle-names.ts 一处定） */
  底价叫?: string;
}) {
  const [草稿, set草稿] = useState<草稿比例>(比例);
  const 交 = Object.fromEntries(提成范围们.map((k) => [k, { 底价比例: 草稿[k].底价比例 ?? undefined, 溢价比例: 草稿[k].溢价比例 ?? undefined }]));
  // 填错的格先说（草稿里是原文），都认得出再按服务端同一套规矩查（空着的在这里报）
  const 错格 = 提成范围们.flatMap((k) => [[k, 比例格问题(草稿[k].底价比例, "底价提成比例")], [k, 比例格问题(草稿[k].溢价比例, "溢价提成比例")]] as const).find(([, 话]) => 话);
  const 问题 = 错格 ? `${错格[0]}：${错格[1]}` : 三套提成比例问题(交);
  const 改了 = 提成范围们.some((k) => 草稿[k].底价比例 !== 比例[k].底价比例 || 草稿[k].溢价比例 !== 比例[k].溢价比例);
  useDirtyMark("seg-rates", 改了 ? 1 : 0);
  const 改 = (k: 提成范围, 哪个: "底价比例" | "溢价比例", v: 比例格) => set草稿((d) => ({ ...d, [k]: { ...d[k], [哪个]: v } }));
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
              <RateInput data-set-id="project.commission.floor" aria-label={`${k} 底价提成比例`} style={{ width: 120 }} disabled={!能改} value={草稿[k].底价比例} 改={(v) => 改(k, "底价比例", v)} />
            </span>
            <span style={{ display: "inline-flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              溢价比例
              <RateInput data-set-id="project.commission.premium" aria-label={`${k} 溢价提成比例`} style={{ width: 120 }} disabled={!能改} value={草稿[k].溢价比例} 改={(v) => 改(k, "溢价比例", v)} />
            </span>
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{范围说明[k]}</span>
          </div>
        ))}
      </div>
      {能改 && 改了 && 问题 && <div style={{ color: "var(--danger-text)", marginBottom: 8 }}>{问题}</div>}
      {能改 && (
        <SaveButton disabled={忙 || !改了 || !!问题} 做={() => 存(() => 改提成比例(草稿 as 三套提成比例))}>保存</SaveButton>
      )}
    </Card>
  );
}
