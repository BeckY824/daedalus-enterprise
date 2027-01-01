"use client";

import { 存记 } from "@/lib/settings-draft";
import { useCellDraft, 回表 } from "@/lib/project/three-way-draft";
import { 叫法格, 摊平叫法, type 规则表 } from "@/lib/project/org-rules-merge";
import { useDirtyMark } from "@/lib/settings-dirty";
import { Card, Input, InputNumber, Radio, Switch } from "antd";
import { 改组织规则 } from "@/actions/project-rule-actions";
import { 字数上限最大, 推进权限们, type 推进权限, type 组织规则, type 规则改动 } from "@/lib/project-core/org-rules";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 开关后果of } from "@/lib/enterprise/switch-table";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import NurtureHidePanel from "../NurtureHidePanel";
import { 企业版字典, 字典of, 出口叫法上限 } from "@/lib/project-core/stage-dict";
import { 要沟通的节点 } from "@/lib/biz-core/stage-gates";
import { 存法, 结果 } from "@/components/settings/project-shared";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { LastLine } from "../SegExtras";
import { useFlip } from "@/components/settings/use-flip";

const 推进权限说明: Record<推进权限, string> = {
  负责人可推: "负责人自己、系统管理员能往前推（直属上级只看、只转让）",
  仅上级推: "有直属上级的负责人自己推不动，由直属上级和总管理推（只推进程，不改别的）；跟着「按组织架构看客户」走",
};

/** 这三项的后果框和保存：原卡和「功能开关」页同一份 */
export function useStageConfirm(跑: (f: () => 结果, 成了?: string) => Promise<boolean>) {
  // 往前推权限、前两个进程要沟通一点就改全员能不能推（设置开关 N6）：先弹后果框，和开关总览同一份文案
  const [问后果, 后果框] = useConsequence();
  /** 包 = 开关用：确认后先变再存 */
  const 确认改 = (键: "push_perm" | "first_two" | "hide_nurture", 值: boolean | string, 改: 规则改动["阶段"], 包: (存: () => Promise<boolean>) => Promise<boolean> = (存) => 存()) => void 问后果({
    ...开关后果of(键, 值),
    做: async () => ({ ok: await 包(() => 跑(() => 改组织规则({ 阶段: 改 }), "已保存")) }),
  });
  return { 确认改, 后果框 };
}

type 开关参 = { 规则: 组织规则["阶段"]; 挡: string | null; 忙: boolean; 确认改: ReturnType<typeof useStageConfirm>["确认改"] };

/** 简 = 「功能开关」页上：选项只写名字，说明在行里 */
export function PushRadio({ 规则, 挡, 忙, 确认改, 简 }: 开关参 & { 简?: boolean }) {
  return (
    <Radio.Group data-set-id="project.stage.push"
      aria-label="往前推权限"
      disabled={!!挡 || 忙}
      value={规则.推进权限}
      onChange={(e) => 确认改("push_perm", e.target.value as 推进权限, { 推进权限: e.target.value as 推进权限 })}
      style={简 ? undefined : { display: "grid", gap: 4, marginBottom: 16 }}
      options={推进权限们.map((v) => ({ value: v, label: 简 ? v : <span>{v}<span style={{ color: "var(--text-muted)" }}>：{推进权限说明[v]}</span></span> }))}
    />
  );
}

export function TalkSwitch({ 规则, 挡, 忙, 确认改, 简 }: 开关参 & { 简?: boolean }) {
  const [显, 先变] = useFlip();
  return (
    <Switch data-set-id="project.stage.talk"
      aria-label="前两个进程要沟通"
      size="small"
      style={简 ? undefined : { flex: "none", marginTop: 3 }}
      disabled={!!挡 || 忙}
      checked={显(规则.前两节点要沟通)}
      onChange={(v) => 确认改("first_two", v, { 前两节点要沟通: v }, (存) => 先变(规则.前两节点要沟通, v, 存))}
    />
  );
}

export function HideSwitch({ 规则, 挡, 忙, 跑, 确认改 }: 开关参 & { 跑: (f: () => 结果, 成了?: string) => Promise<boolean> }) {
  const [显, 先变] = useFlip();
  const 现 = 规则.隐藏潜客培育 === true;
  return (
    <Switch data-set-id="project.stage.hide_nurture"
      aria-label="隐藏潜客培育"
      size="small"
      disabled={!!挡 || 忙}
      checked={显(现)}
      onChange={(v) => (v ? 确认改("hide_nurture", v, { 隐藏潜客培育: v }, (存) => 先变(现, v, 存)) : void 先变(现, false, () => 跑(() => 改组织规则({ 阶段: { 隐藏潜客培育: false } }), "已保存")))} /* 关不弹确认（T-0322，开着才有后果） */
    />
  );
}

/**
 * 阶段规则（企业版，10-26 会定）：往前推节点谁能推（默认负责人可推），线索、商机两个阶段出口的叫法。
 * 改叫法只换说法：存的结局、节点、跨阶段单向的规矩都不变。往后退、点结局不归推进权限管。每次推进都记在节点变更里
 */

export default function StageRuleCard({
  规则, 挡, 忙, 跑, 存,
}: {
  规则: 组织规则["阶段"]; 挡: string | null; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法;
}) {
  const 阶段们 = ["线索", "商机"] as const;
  const 出口名 = 字典of(true, 规则.出口叫法).出口们;
  const { 确认改, 后果框 } = useStageConfirm(跑);
  // 几个人同时改：按格合，自己动过的格留着（T-1581 同一套）
  const 叫法稿 = useCellDraft<string>(摊平叫法(规则.出口叫法));
  const 叫法 = (s: (typeof 阶段们)[number], i: 0 | 1) => 叫法稿.值[叫法格(s, i)] ?? "";
  const 改了 = 叫法稿.改了;
  // 字数上限（M-节点-03）：空着 = 不设（数据交接期默认不设，正式使用后管理员来设）
  const 上限稿 = useCellDraft<number | null>({ 培育计划: 规则.培育计划上限, 无效原因: 规则.无效原因上限 });
  const 上限 = 上限稿.值;
  const 上限改了 = 上限稿.改了;
  const 存上限 = () => {
    const 交 = 上限稿.值, 看 = 上限稿.看到的;
    let 表: 规则表 | undefined;
    return 存记(async () => {
      const r = await 存(() => 改组织规则(
        { 阶段: { 培育计划上限: 交.培育计划 ?? null, 无效原因上限: 交.无效原因 ?? null } },
        { 培育计划上限: 看.培育计划 ?? null, 无效原因上限: 看.无效原因 ?? null },
      ));
      表 = 回表(r);
      return r;
    }, () => 上限稿.存成(交, 表 && { 培育计划: 表.培育计划上限, 无效原因: 表.无效原因上限 }));
  };
  const 存叫法 = () => {
    const 交 = 叫法稿.值;
    const 出口叫法 = Object.fromEntries(阶段们.map((s) => [s, [叫法(s, 0).trim() || null, 叫法(s, 1).trim() || null] as const]));
    let 表: 规则表 | undefined;
    return 存记(async () => {
      const r = await 存(() => 改组织规则({ 阶段: { 出口叫法 } }, { 出口叫法: 叫法稿.看到的 }));
      表 = 回表(r);
      return r;
    }, () => 叫法稿.存成(交, 表?.出口叫法 ?? 摊平叫法(出口叫法)));
  };
  useDirtyMark("seg-stage-rule", 改了 || 上限改了 ? 1 : 0, {
    名: "阶段规则", 存: async () => {
      if (上限改了) { const r = await 存上限(); if (!r.ok) return r; }
      if (改了) return 存叫法();
    },
    弃: () => { 叫法稿.弃(); 上限稿.弃(); },
  });

  return (
    <Card title="阶段规则" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      {后果框}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        线索阶段只能走到「{出口名.线索[0].叫法}」或「{出口名.线索[1].叫法}」，商机阶段只能「{出口名.商机[0].叫法}」或「{出口名.商机[1].叫法}」，订单只能从商机进；进了下一个阶段就退不回上一个，阶段里面往后退随便退。每次推进都记在进程变更里。
      </div>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>谁能往前推进程</div>
      <PushRadio 规则={规则} 挡={挡} 忙={忙} 确认改={确认改} />
      <LastLine k="push_perm" 值={规则.推进权限 === "仅上级推"} />
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 16, minWidth: 0 }}>
        <TalkSwitch 规则={规则} 挡={挡} 忙={忙} 确认改={确认改} />
        <div style={{ minWidth: 0 }}>
          <div>线索、商机前两个进程各要一条沟通才能往后推</div>
          <div style={{ color: "var(--text-muted)" }}>开了：{要沟通的节点().join("、")} 这几个进程上，各记过至少一条沟通才能推到下一个进程（必填齐了的自动推进也一样）。默认关</div>
        </div>
      </div>
      <LastLine k="first_two" 值={规则.前两节点要沟通} />
      {/* 隐藏潜客培育（Even E-789 四、M-节点-12，默认关）：原「开关总览」删掉后开关搬到这里；开着才出下面的挪动清单 */}
      <div className="org-rule org-rule-gap">
        <HideSwitch 规则={规则} 挡={挡} 忙={忙} 跑={跑} 确认改={确认改} />
        <span className="org-rule-name">隐藏潜客培育</span>
        <p className="muted org-rule-say">开了：市场「暂不分配 / 待认领」的项目停在线索验证；潜客培育原必填项并到线索验证，负责人判定时去掉「还需培育」；统计里潜客培育不单列。打开本身不挪项目，挪动在下面的清单里确认。默认关</p>
      </div>
      {/* 隐藏潜客培育开着才出挪动清单（M-节点-12 ③）：只总管理看得到、点得了（服务端同样拦）；关着不出 */}
      {规则.隐藏潜客培育 === true && !挡 && <NurtureHidePanel />}
      {/* 字数上限（M-节点-03）：样式在 globals.css .org-len-*（行内样式只减不增） */}
      <div className="org-len-h">线索验证的字数上限</div>
      <div className="org-len-tip">空着 = 不设、不限字数（数据交接期先不设，正式使用后再设）。只管以后新写的，已经写下的不动。</div>
      <div className="org-len-row">
        {([["培育计划", "培育计划（还需培育时写的下一步计划）"], ["无效原因", "无效原因（字典空着、自己写的那句）"]] as const).map(([k, 名]) => (
          <div key={k} className="org-len-item">
            <span className="org-len-name">{名}</span>
            <InputNumber<number> data-set-id="project.stage.days"
              aria-label={`${k}字数上限`}
              className="org-len-input"
              min={1}
              max={字数上限最大}
              precision={0}
              suffix="字"
              placeholder="不设"
              disabled={!!挡}
              value={上限[k] ?? null}
              onChange={(v) => 上限稿.改((m) => ({ ...m, [k]: typeof v === "number" ? v : null }))}
            />
          </div>
        ))}
      </div>
      {!挡 && <CardSave><WhyOff why={!上限改了 && 没改话}><SaveButton type="default" className="org-len-save" disabled={忙 || !上限改了} 做={存上限}>保存字数上限</SaveButton></WhyOff></CardSave>}
      <div style={{ fontWeight: 600, marginBottom: 8 }}>结束状态叫法<span style={{ color: "var(--text-muted)", fontWeight: 400 }}>（空着 = 用默认；只换说法，已经定了结果的项目不变）</span></div>
      {阶段们.map((s) => {
        const [成, 没成] = 企业版字典.出口们[s];
        return (
          <div key={s} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0, flexWrap: "wrap" }}>
            <span style={{ flex: "0 0 64px" }}>{s}阶段</span>
            {([0, 1] as const).map((i) => (
              <Input data-set-id="project.stage.label"
                key={i}
                aria-label={`${s}阶段${i === 0 ? "走成" : "没走成"}的叫法`}
                style={{ flex: "1 1 140px", minWidth: 0 }}
                maxLength={出口叫法上限}
                placeholder={(i === 0 ? 成 : 没成).叫法}
                disabled={!!挡}
                value={叫法(s, i)}
                onChange={(e) => { const v = e.target.value; 叫法稿.改((m) => ({ ...m, [叫法格(s, i)]: v })); }}
              />
            ))}
          </div>
        );
      })}
      {!挡 && <CardSave><WhyOff why={!改了 && 没改话}><SaveButton style={{ marginTop: 4 }} disabled={忙 || !改了} 做={存叫法}>保存叫法</SaveButton></WhyOff></CardSave>}
    </Card>
  );
}
