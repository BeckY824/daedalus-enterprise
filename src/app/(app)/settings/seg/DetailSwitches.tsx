"use client";

/**
 * 「功能开关」页上那几颗明细留在原段的开关（T-1106）：节点推进、头两步、往前推权限、隐藏培育、持有上限、超时回收、客户回收、
 * 飞书推送、通讯录同步、录音点评、沟通录音。控件、保存动作、权限判断、后果框都是原卡那一份（这里只决定摆成一行、摆在哪一段）。
 * 看不看得到照原卡：原卡没有的人，这里也没有这一行
 */
import type { ReactNode } from "react";
import { 开关of, type 开关键 } from "@/lib/enterprise/switch-table";
import type { 项目设置 } from "../ProjectSettingsTab";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { useTriSwitch, type 客户回收设置 } from "../RecycleTab";
import { useFeishuPush } from "@/packs/feishu-push-hook";
import { useSyncSwitches } from "../OrgSyncCard";
import { useAsrSwitch } from "../AsrCard";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { LastLine } from "../SegExtras";
import { useProjectCards, type 卡忙 } from "@/components/settings/project-shared";
import { HoldCapSwitch } from "./HoldCap";
import { useTimeoutSwitch } from "./Timeout";
import { useAdvanceSwitch } from "./Advance";
import { HideSwitch, PushRadio, TalkSwitch, useStageConfirm } from "./StageRule";
import { DescLine, GoDetail } from "./SwitchDesc";

/** 设置页把原段用的那几份数据递过来 */
export type 明细源 = { 项目: 项目设置 | null; 成员: { id: string; name: string }[]; 回收: 客户回收设置 | null; 录音: boolean };
export type 明细行 = { id: string; 段: "跟进与沟通" | "公海与项目" | "AI" | "飞书"; 开: boolean; 默认: boolean; 节点: ReactNode };

type 行参 = { 键?: 开关键; 名?: string; 值: boolean; 挡?: string | null; 明细?: [锚: string, tab: string]; children: ReactNode };
function 一行({ 键, 名, 值, 挡, 明细, children }: 行参) {
  const d = 键 ? 开关of[键] : undefined;
  return (
    <div className="org-rule">
      {children}
      <b className="org-rule-name">{名 ?? d?.名}</b>
      {d && <DescLine 文={d.what} />}
      {键 && <LastLine k={键} 值={值} />}
      {挡 && <p className="org-rule-say org-rule-lock">{挡}</p>}
      {明细 && <GoDetail 锚={明细[0]} tab={明细[1]} />}
    </div>
  );
}

type 项目规则 = NonNullable<项目设置["组织规则"]>;

function AdvanceRow({ 规则, 挡, 忙, 跑 }: { 规则: 项目规则["节点推进"]; 挡: string | null } & Pick<卡忙, "忙" | "跑">) {
  const { 开关, 后果框 } = useAdvanceSwitch({ 规则, 挡, 忙, 跑 });
  return <一行 键="node_advance" 值={规则.开} 挡={挡} 明细={["project.advance.switch", "project"]}>{开关}{后果框}</一行>;
}

function StageRow({ 规则, 挡, 忙, 跑, 只 }: { 规则: 项目规则["阶段"]; 挡: string | null; 只: "first_two" | "push_perm" | "hide_nurture" } & Pick<卡忙, "忙" | "跑">) {
  const { 确认改, 后果框 } = useStageConfirm(跑);
  const 参 = { 规则, 挡, 忙, 确认改 };
  if (只 === "first_two") return <一行 键={只} 值={规则.前两节点要沟通} 挡={挡}><TalkSwitch {...参} 简 />{后果框}</一行>;
  if (只 === "push_perm") return <一行 键={只} 值={规则.推进权限 === "仅上级推"} 挡={挡}><PushRadio {...参} 简 />{后果框}</一行>;
  return <一行 键={只} 值={规则.隐藏潜客培育 === true} 挡={挡} 明细={["project.stage.hide_nurture", "project"]}><HideSwitch {...参} 跑={跑} />{后果框}</一行>;
}

export function useDetailSwitches(能改: boolean, 源?: 明细源): { 行们: 明细行[]; 提示: ReactNode; 同步错: string | null } {
  const { 卡, 提示条 } = useProjectCards();
  const 推送 = useFeishuPush({ 读: !!源 && 能改 });
  const 同步 = useSyncSwitches(!!源 && 能改);
  const 录音 = useAsrSwitch(!!源?.录音);
  // 超时回收、客户回收的框和提示挂在页级：筛选把行撤掉了也还在。钩子不能按条件调，没有数据时给默认值（这一行本来就不摆）
  const [超时就地, 超时提示条] = useSettingsNote();
  const 超时卡 = 卡("组织规则");
  const 超时 = useTimeoutSwitch({ 规则: 源?.项目?.组织规则?.超时回收 ?? 默认组织规则.超时回收, 挡: 源?.项目?.挡.节点时限 ?? null, 范围: 源?.项目?.时限节点 ?? "全部", 忙: 超时卡.忙, 跑: 超时卡.跑, 就地: 超时就地 });
  const 回收 = useTriSwitch(源?.回收 ?? { 三态: 默认组织规则.三态, 超时回收开: false, 挡: null, 占位词: null, 敷衍词: null });
  const 行们: 明细行[] = [];
  const 加 = (id: string, 段: 明细行["段"], 键: 开关键, 开: boolean, 节点: ReactNode) => 行们.push({ id, 段, 开, 默认: !!开关of[键].默认 && 开关of[键].默认 !== "负责人可推", 节点 });
  const 项目 = 源?.项目, 规 = 项目?.组织规则;
  if (项目 && 规) {
    const { 忙, 跑 } = 卡("组织规则");
    const 挡 = 项目.挡;
    加("node_advance", "公海与项目", "node_advance", 规.节点推进.开, <AdvanceRow 规则={规.节点推进} 挡={挡.必填字段} 忙={忙} 跑={跑} />);
    for (const [键, 开] of [["first_two", 规.阶段.前两节点要沟通], ["push_perm", 规.阶段.推进权限 === "仅上级推"], ["hide_nurture", 规.阶段.隐藏潜客培育 === true]] as const)
      加(键, "公海与项目", 键, 开, <StageRow 规则={规.阶段} 挡={挡.阶段规则} 忙={忙} 跑={跑} 只={键} />);
    加("hold_cap", "公海与项目", "hold_cap", 规.公海.持有上限开, (
      <一行 键="hold_cap" 值={规.公海.持有上限开} 挡={挡.持有上限} 明细={["project.limit.switch", "recycle"]}>
        <HoldCapSwitch 规则={规.公海} 持有={项目.持有} 成员={源!.成员} 挡={挡.持有上限} 忙={忙} 跑={跑} />
      </一行>
    ));
    加("node_timeout", "公海与项目", "node_timeout", 规.超时回收.开, <一行 键="node_timeout" 值={规.超时回收.开} 挡={挡.节点时限} 明细={["project.timeout.switch", "recycle"]}>{超时.开关}</一行>);
  }
  if (源?.回收) 加("tri_state", "公海与项目", "tri_state", 源.回收.三态.开, <一行 键="tri_state" 值={源.回收.三态.开} 挡={源.回收.挡} 明细={["recycle.switch", "recycle"]}>{回收.开关}</一行>);
  if (源 && 能改 && 推送) 加("feishu_push", "飞书", "feishu_push", 推送.概况.开, <一行 键="feishu_push" 值={推送.概况.开} 明细={["org.feishu_push", "feishu"]}>{推送.开关}</一行>);
  for (const s of 同步.行们) {
    加(`sync_${s.源}`, "飞书", "sync_feishu", s.开, (
      <一行 键={s.源 === "feishu" ? "sync_feishu" : undefined} 名={`${s.名}通讯录同步`} 值={s.开} 明细={["org.sync.switch", "feishu"]}>{s.开关}</一行>
    ));
  }
  if (源?.录音 && 录音) 加("coach_rec", "AI", "coach_rec", 录音.概况.开, (
    <一行 键="coach_rec" 值={录音.概况.开} 明细={["asr.switch", "ai"]}>{录音.开关}</一行>
  ));
  if (源?.录音 && 录音?.概况.沟通) 加("follow_rec", "AI", "follow_rec", 录音.概况.沟通.开, (
    <一行 键="follow_rec" 值={录音.概况.沟通.开} 明细={["asr.follow", "ai"]}>{录音.沟通开关}</一行>
  ));
  // 各行的框和提示都从这里出（页级一份），行里只摆开关
  const 提示 = (
    <>
      {源?.项目 && 超时.框}
      {源?.回收 && 回收.后果框}
      <div className="sw-notes">
        {提示条}{同步.提示条}{推送?.提示条}{录音?.提示条}{超时提示条}{回收.提示条}
        {源?.回收 && 回收.错 && <p className="org-rule-say org-rule-lock" role="alert">{回收.错}</p>}
      </div>
    </>
  );
  return { 行们, 提示, 同步错: 同步.错 };
}
