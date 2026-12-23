"use client";

import QuickChips from "@/components/QuickChips";
import { 归档档位们 } from "@/lib/enterprise/archive-tier";
import { 级别选项 } from "@/lib/enterprise/customer-v2";
import type { 来源筛选组 } from "@/lib/enterprise/customer-source-filter";
import { 三态筛选值们 } from "@/lib/enterprise/tri-state-label";
import { 写额外筛选, 解析额外筛选 } from "@/lib/extra-filters";
import { 认选项, 都认, type 筛组 } from "@/lib/quick-chips";
import { 阶段们 } from "@/lib/project/stage-dict";
import { 客户额外条目们 } from "./extra-filters";
import { 未分级 } from "./query-shared";

/**
 * 客户列表的常用筛选胶囊（T-0860，只有企业版摆）：套用前按这个人现在下拉里有的候选认一遍。
 * 停用的不认：渠道带「（已停用）」的、已不在选项里的旧职位、停用的分配方式（筛选下拉里它们还能选，是给老客户用的）
 */
export default function CustomerQuickChips({ f, 套, 客户范围, 进程们, 外贸, b, 能按号码筛, 候选 }: {
  f: Readonly<Record<string, string | undefined>>;
  套: (条件: 筛组) => void;
  客户范围?: { 默认: string; 选项: readonly string[] };
  进程们: readonly string[];
  外贸: boolean;
  b: { grades: readonly string[]; sources: readonly string[] };
  能按号码筛: boolean;
  候选: { 状态: readonly string[]; 类型: readonly string[]; 分配方式: readonly string[]; 来源: readonly 来源筛选组[]; 负责人: readonly { id: string }[]; 部门: readonly { value: string }[]; 国家: readonly string[] };
}) {
  const 额外条目 = 客户额外条目们({ 企业版: true, 看得到电话: 能按号码筛 }).map((x) => (x.键 === "assignway" ? { ...x, 选项: 候选.分配方式.map((v) => ({ value: v, label: v })) } : x));
  const 启用来源 = 候选.来源.flatMap((x) => ("options" in x ? x.options : [x])).filter((x) => !x.label.endsWith("（已停用）")).map((x) => x.value);
  return (
    <QuickChips 页="customers" 筛={f} 套={套} 默认={客户范围 ? { scope: 客户范围.默认 } : undefined} 认={{
      custStatus: 认选项(候选.状态, true), salesOwnerId: 认选项(候选.负责人.map((u) => u.id)), dept: 认选项(候选.部门.map((o) => o.value)),
      ...(客户范围 ? { scope: 认选项(客户范围.选项) } : {}),
      // 这几项不摆的时候（项目模式关着、三态关着、看板视图）f 里就没有这一格
      ...(f.phase !== undefined ? { phase: 认选项(阶段们), node: 认选项(进程们, true) } : {}),
      ...(f.triState !== undefined ? { triState: 认选项(三态筛选值们) } : {}),
      grade: 认选项(b.grades), level: 认选项([...级别选项().map((o) => o.value), 未分级], true), customerType: 认选项(候选.类型), archiveTier: 认选项(归档档位们),
      channelId: 认选项(启用来源, true), country: 认选项(候选.国家, true), ...(外贸 ? { source: 认选项(b.sources, true) } : {}),
      idleDays: 都认, createdFrom: 都认, createdTo: 都认,
      xf: (v) => { const 值 = 写额外筛选(解析额外筛选(v, 额外条目)); return { 值, 跳过: 值 !== v }; },
    }} />
  );
}
