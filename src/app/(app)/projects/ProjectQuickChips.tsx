"use client";

import QuickChips, { SaveChip } from "@/components/QuickChips";
import { 认选项, 都认, type 筛组 } from "@/lib/quick-chips";
import { 级别选项 } from "@/lib/enterprise/customer-v2";
import { 待认领筛选项of } from "@/lib/enterprise/pending-claim-remind-core";
import { 未填标签 } from "@/lib/project/board";
import { 阶段们 } from "@/lib/project-core/stage-dict";
import { 重复咨询来源, 仅记录用来源, 历史成交无合同来源 } from "@/lib/project-core/system-created";
import { 未分级 } from "@/app/(app)/customers/query-shared";
import { 项目标签筛选项 } from "./board-actions";

/** 项目列表 / 看板、市场「我分出去的」的常用筛选（T-0860，只有企业版摆）：胶囊那一行；带 存 = 筛选行里的「存为常用」。候选和下拉同源（含停用的渠道）；项目标签的候选套用前才取 */
export default function ProjectQuickChips({ 存 = false, f, 套, 进程们, 负责人, 创建人, 摆待认领, 待认领提醒开, 渠道, 标签项, 取到标签 }: {
  存?: boolean;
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
  标签项: { 启用: string[]; 停用: string[] } | null;
  取到标签: (项: { 启用: string[]; 停用: string[] }) => void;
}) {
  const 块 = 存 ? SaveChip : QuickChips;
  return (
    <块 页="projects" 筛={f} 套={套}
      认={{
        ownerId: 认选项(负责人.map((u) => u.id)), phase: 认选项(阶段们), node: 认选项(进程们),
        ...(创建人 ? { creator: 认选项(创建人.map((u) => u.id)) } : {}),
        ...(摆待认领 ? { pc: 认选项(待认领筛选项of(待认领提醒开).map((o) => o.value)) } : {}),
        channelId: 认选项(渠道.map((x) => x.value)), level: 认选项([...级别选项().map((o) => o.value), 未分级]),
        projTag: 标签项 ? 认选项([...标签项.启用, ...标签项.停用, 未填标签]) : 都认, source: 认选项([重复咨询来源, 仅记录用来源, 历史成交无合同来源]), createdFrom: 都认, createdTo: 都认,
      }}
      先取={async (x) => {
        if (!x.projTag || 标签项) return null;
        const 取到 = await 项目标签筛选项();
        取到标签(取到);
        return { projTag: 认选项([...取到.启用, ...取到.停用, 未填标签]) };
      }} />
  );
}
