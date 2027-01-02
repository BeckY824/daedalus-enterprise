"use client";

import { 存记 } from "@/lib/settings-draft";
import { useCellDraft, 回表 } from "@/lib/project/three-way-draft";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Card, InputNumber, Space, Switch, Tag } from "antd";
import { 改组织规则 } from "@/actions/project-rule-actions";
import { 上限最大, 是不限, 到上限的人数, type 组织规则 } from "@/lib/project-core/org-rules";
import { useCountConfirm } from "../use-count-confirm";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { 存法, 结果 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { LastLine } from "../SegExtras";
import { useFlip } from "@/components/settings/use-flip";

/** 总开关：原卡右上角和「功能开关」页是同一颗（开之前先数会挡住几人） */
export function HoldCapSwitch({ 规则, 持有, 成员, 挡, 忙, 跑 }: {
  规则: 组织规则["公海"]; 持有: Record<string, number>; 成员: { id: string }[];
  挡: string | null; 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [先数, 后果框] = useCountConfirm();
  const [显, 先变] = useFlip();
  const 拨 = (开: boolean) => 先变(规则.持有上限开, 开, () => 跑(() => 改组织规则({ 公海: { 持有上限开: 开 } }), 开 ? "已开持有上限" : "已关持有上限"));
  // 开之前先说会挡住谁（10-30）：一开就生效，按存着的上限数一遍现在已经到了的人；关不用问。
  // 「先数再确认」和开关总览共用一份（use-count-confirm.tsx，N8）
  const 开前预览 = () => void 先数.持有上限(规则, 到上限的人数(规则, 持有, 成员.map((u) => u.id)), async () => ({ ok: await 拨(true) }));

  return (
    <>
      {后果框}
      <Switch data-set-id="project.limit.switch"
        aria-label="项目持有上限"
        checked={显(规则.持有上限开)}
        disabled={!!挡 || 忙}
        onChange={(开) => (开 ? 开前预览() : void 拨(false))}
      />
    </>
  );
}

/**
 * 项目持有上限（企业版组织规则，默认关）：开了以后每人手上线索 / 商机阶段的项目到了上限，就领不了公海、也不能再被指派。
 * 自己建档、跟着客户转、离职交接不拦。每人可以单独设，空着 = 用默认；填 999 = 不限（10-26）
 */
export default function HoldCapCard({
  规则, 持有, 成员, 挡, 忙, 跑, 存,
}: {
  规则: 组织规则["公海"]; 持有: Record<string, number>; 成员: { id: string; name: string }[];
  挡: string | null; 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法;
}) {
  const 默认稿 = useCellDraft<number | null>({ 默认上限: 规则.默认上限 });
  const 每人稿 = useCellDraft<number | null>(规则.每人上限);
  const 默认 = 默认稿.值.默认上限 ?? null, 每人 = 每人稿.值;
  const 改了 = 默认稿.改了 || 每人稿.改了;
  const 保存 = () => {
    let 表: ReturnType<typeof 回表>;
    // 默认上限只在动过时才交：只改了某个人的，不把别人刚改的默认值盖回去
    const 带默认 = 默认稿.改了 && 默认 !== null;
    const 改 = { 公海: { ...(带默认 && { 默认上限: 默认 }), 每人上限: 每人 } };
    const 看到的 = { ...(带默认 && { 默认上限: 默认稿.看到的.默认上限 }), 每人上限: 每人稿.看到的 };
    return 存记(async () => { const r = await 存(() => 改组织规则(改, 看到的)); 表 = 回表(r); return r; }, () => {
      默认稿.存成({ 默认上限: 默认 }, 表 && { 默认上限: 表.默认上限 });
      每人稿.存成(每人, 表?.每人上限);
    });
  };
  useDirtyMark("seg-hold-cap", 改了 ? 1 : 0, {
    名: "项目持有上限", 存: () => 默认 === null ? { ok: false, error: "先填默认每人最多几个" } : 保存(),
    弃: () => { 默认稿.弃(); 每人稿.弃(); },
  });
  return (
    <Card
      title="项目持有上限"
      extra={
        <Space>
          {挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
          <HoldCapSwitch 规则={规则} 持有={持有} 成员={成员} 挡={挡} 忙={忙} 跑={跑} />
        </Space>
      }
    >
      <LastLine k="hold_cap" 值={规则.持有上限开} />
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        开了以后，每人手上线索 / 商机阶段、还在跟的项目到了上限，就不能再从线索公海领、也不能再被指派新项目；自己建档的不拦。关着时不限个数。填 {上限最大} = 不限。
      </div>
      {规则.持有上限开 && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
            <span>默认每人最多</span>
            <InputNumber className="set-hc-num" data-set-id="project.limit.default" aria-label="默认持有上限" min={1} max={上限最大} precision={0} suffix="个" style={{ width: 120 }} disabled={!!挡} value={默认} onChange={(v) => 默认稿.改(() => ({ 默认上限: v }))} />
            {是不限(默认) && <Tag color="processing" data-testid="hold-cap-unlimited-default">不限</Tag>}
          </div>
          {成员.map((u) => (
            <div key={u.id} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0 }}>
              <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={u.name}>{u.name}</span>
              <span style={{ color: "var(--text-muted)", fontSize: 12, flex: "0 0 auto" }}>手上 {持有[u.id] ?? 0} 个</span>
              <InputNumber className="set-hc-num" data-set-id="project.limit.person"
                aria-label={`${u.name}的持有上限`}
                min={0} max={上限最大} precision={0} suffix="个" style={{ width: 120, flex: "0 0 auto" }}
                placeholder={`默认 ${是不限(默认 ?? 规则.默认上限) ? "不限" : (默认 ?? 规则.默认上限)}`}
                disabled={!!挡}
                value={每人[u.id] ?? null}
                onChange={(v) => 每人稿.改((m) => ({ ...m, [u.id]: v }))}
              />
              {是不限(每人[u.id]) && <Tag color="processing" style={{ marginInlineEnd: 0, flex: "0 0 auto" }}>不限</Tag>}
            </div>
          ))}
          {!挡 && (
            <CardSave><WhyOff why={!改了 ? 没改话 : 默认 === null && "先填默认每人最多几个"}><SaveButton style={{ marginTop: 4 }} disabled={忙 || !改了 || 默认 === null} 做={保存}>保存</SaveButton></WhyOff></CardSave>
          )}
        </>
      )}
    </Card>
  );
}
