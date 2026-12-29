"use client";

import QuickChips, { SaveChip } from "@/components/QuickChips";
import { 归档档位们 } from "@/lib/enterprise/archive-tier";
import { 级别选项 } from "@/lib/enterprise/customer-v2";
import type { 来源筛选组 } from "@/lib/enterprise/customer-source-filter";
import { 三态筛选值们 } from "@/lib/enterprise/tri-state-label";
import { 写额外筛选, 解析额外筛选 } from "@/lib/extra-filters";
import { 久未跟进顺带, 认选项, 都认, type 筛组 } from "@/lib/quick-chips";
import { 阶段们 } from "@/lib/project/stage-dict";
import { 客户额外条目们 } from "./extra-filters";
import { 未分级 } from "./query-shared";
import type { 停用筛选 } from "@/lib/enterprise/old-options";
import { 读多选 } from "@/lib/multi-value";

/**
 * 客户列表的常用筛选（T-0860，只有企业版摆）：胶囊那一行；带 存 = 筛选行里的「存为常用」，两处同一份候选。
 * 候选和筛选下拉同源：下拉里还能选的停用渠道、旧职位、停用的分配方式都认。只有负责人收窄到本人看得到的
 */
export default function CustomerQuickChips({ 存 = false, f, 套, 客户范围, 进程们, 外贸, b, 能按号码筛, 候选, 取停用 }: {
  存?: boolean;
  f: Readonly<Record<string, string | undefined>>;
  套: (条件: 筛组) => void;
  客户范围?: { 默认: string; 选项: readonly string[] };
  进程们: readonly string[];
  外贸: boolean;
  b: { grades: readonly string[]; sources: readonly string[] };
  能按号码筛: boolean;
  /** 存过的条件里有停用或改名前的状态、类型时先取一次再认（T-1504）；没取到照现有的认 */
  取停用: () => Promise<停用筛选 | null>;
  候选: { 状态: readonly string[]; 类型: readonly string[]; 旧职位: readonly string[]; 分配方式: readonly string[]; 来源: readonly 来源筛选组[]; 负责人: readonly string[]; 部门: readonly { value: string }[]; 国家: readonly string[] };
}) {
  const 额外条目 = 客户额外条目们({ 企业版: true, 看得到电话: 能按号码筛, 分配方式名们: 候选.分配方式 });
  const 来源 = 候选.来源.flatMap((x) => ("options" in x ? x.options : [x])).map((x) => x.value);
  const 块 = 存 ? SaveChip : QuickChips;
  return (
    <块 页="customers" 筛={f} 套={(x) => 套({ ...x, ...久未跟进顺带(x.idleDays, f.sort) })} 默认={客户范围 ? { scope: 客户范围.默认 } : undefined} 认={{
      custStatus: 认选项(候选.状态, true), salesOwnerId: 认选项(候选.负责人), dept: 认选项(候选.部门.map((o) => o.value)),
      ...(客户范围 ? { scope: 认选项(客户范围.选项) } : {}),
      // 这几项不摆的时候（项目模式关着、三态关着、看板视图）f 里就没有这一格
      ...(f.phase !== undefined ? { phase: 认选项(阶段们), node: 认选项(进程们, true) } : {}),
      ...(f.triState !== undefined ? { triState: 认选项(三态筛选值们) } : {}),
      grade: 认选项([...b.grades, ...候选.旧职位]), level: 认选项([...级别选项().map((o) => o.value), 未分级], true), customerType: 认选项(候选.类型), archiveTier: 认选项(归档档位们),
      channelId: 认选项(来源, true), country: 认选项(候选.国家, true), ...(外贸 ? { source: 认选项(b.sources, true) } : {}),
      idleDays: 都认, createdFrom: 都认, createdTo: 都认,
      xf: (v) => { const 值 = 写额外筛选(解析额外筛选(v, 额外条目)); return { 值, 跳过: 值 !== v }; },
    }}
      先取={async (x) => {
        if (读多选(x.custStatus).every((s) => 候选.状态.includes(s)) && (!x.customerType || 候选.类型.includes(x.customerType))) return null;
        const r = await 取停用();
        return r && { custStatus: 认选项([...候选.状态, ...r.custStatus], true), customerType: 认选项([...候选.类型, ...r.customerType]) };
      }} />
  );
}
