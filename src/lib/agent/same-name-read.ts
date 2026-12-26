/** X³ 读数里「同名客户分开认」要在查的时候多做的两步（tools.ts 调用） */
import { 记客户 } from "@/lib/enterprise/name-mask";
import { 空值归一组 } from "@/lib/enterprise/same-name";
import { 企业版 } from "@/lib/enterprise/switch";
import type { 找人结果 } from "./find-name";
import type { ToolContext } from "./tool-context";
import type { Tool } from "./tools";

/** 项目模式（企业版）：按名字找时项目名也比（find-project.ts、下面查线索共用） */
export const 比项目名 = (ctx: ToolContext) => ctx.b.projectMode === true && 企业版();

/** 线索在项目模式下是「线索」阶段的项目：按线索名问归属，顺带查自己看得到的（查项目 = list_projects，同它的可见范围） */
export async function 补线索阶段项目(r: 找人结果, name: string, ctx: ToolContext, 查项目: Tool) {
  if (!r.号码 && !r.号码藏着 && (!r.命中.length || r.模糊) && 比项目名(ctx)) {
    const 项 = (await 查项目.run({ keyword: name, phase: "线索", result: "全部" }, ctx)).data as { 项目?: Record<string, unknown>[] };
    const 记录 = (项.项目 ?? []).filter((p) => p.customerId).map((p) => 记客户({ 项目: p.名称, 项目id: p.id, 客户: p.客户, 阶段: p.阶段, 节点: p.节点, 结局: p.结局, 负责人: p.负责人 }, p.customerId));
    if (记录.length) r.命中.push({ 表: "线索阶段项目" as (typeof r.命中)[number]["表"], 条数: 记录.length, 记录, 怎么查: `list_projects（keyword="${name}"，phase=线索）` });
  }
  return r;
}

type 分组行 = Record<string, unknown> & { _count?: unknown };

/**
 * query_records 的分组计数。按客户名分组要按客户编号分：两位同名的客户不并成一组；简称等别的字段照按值分。
 * 名字没填的归一组、不认客户。记 = 给拼好的那一组记上是哪位客户。
 */
export async function 分组计数(表: { groupBy: (参: never) => PromiseLike<unknown> }, 按客户: boolean, 列: string, 主键: string, where: unknown) {
  const g = 空值归一组((await 表.groupBy({ by: 按客户 ? [列, 主键] : [列], where, _count: { _all: true } } as never)) as 分组行[], 列);
  const 记 = <T extends object>(组: T, r: 分组行): T => (按客户 && r[列] ? 记客户(组, r[主键]) : 组);
  return { g, 记 };
}
