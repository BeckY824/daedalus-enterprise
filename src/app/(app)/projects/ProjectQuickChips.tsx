"use client";

import QuickChips from "@/components/QuickChips";
import { 认选项, 都认, type 筛组 } from "@/lib/quick-chips";
import { 级别选项 } from "@/lib/enterprise/customer-v2";
import { 待认领筛选项of } from "@/lib/enterprise/pending-claim-remind-core";
import { 未填标签 } from "@/lib/project/board";
import { 阶段们 } from "@/lib/project/stage-dict";
import { 重复咨询来源, 仅记录用来源, 历史成交无合同来源 } from "@/lib/project/system-created";
import { 未分级 } from "@/app/(app)/customers/query-shared";
import { 项目标签筛选项 } from "./board-actions";

/** 项目列表 / 看板、市场「我分出去的」的常用筛选胶囊（T-0860，只有企业版摆）：停用的渠道不认；项目标签的候选套用前才取 */
export default function ProjectQuickChips({ f, 套, 进程们, 负责人, 创建人, 摆待认领, 待认领提醒开, 渠道, 标签项, 取到标签 }: {
  f: Readonly<Record<string, string | undefined>>;
  套: (条件: 筛组) => void;
  进程们: readonly string[];
  负责人: readonly { id: string }[];
  /** 只有市场管理摆「创建人」 */
  创建人?: readonly { id: string }[];
  摆待认领: boolean;
  待认领提醒开: boolean;
  渠道: readonly { value: string; label: string }[];
  /** 取过的项目标签候选；没取过 = null */
  标签项: readonly string[] | null;
  取到标签: (项: string[]) => void;
}) {
  return (
    <QuickChips 页="projects" 筛={f} 套={套}
      认={{
        ownerId: 认选项(负责人.map((u) => u.id)), phase: 认选项(阶段们), node: 认选项(进程们),
        ...(创建人 ? { creator: 认选项(创建人.map((u) => u.id)) } : {}),
        ...(摆待认领 ? { pc: 认选项(待认领筛选项of(待认领提醒开).map((o) => o.value)) } : {}),
        channelId: 认选项(渠道.filter((x) => !x.label.endsWith("（已停用）")).map((x) => x.value)), level: 认选项([...级别选项().map((o) => o.value), 未分级]),
        projTag: 标签项 ? 认选项([...标签项, 未填标签]) : 都认, source: 认选项([重复咨询来源, 仅记录用来源, 历史成交无合同来源]), createdFrom: 都认, createdTo: 都认,
      }}
      先取={async (x) => {
        if (!x.projTag || 标签项) return null;
        const 取到 = await 项目标签筛选项();
        取到标签(取到);
        return { projTag: 认选项([...取到, 未填标签]) };
      }} />
  );
}
