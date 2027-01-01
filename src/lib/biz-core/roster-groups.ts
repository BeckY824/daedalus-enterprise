/**
 * 记录页窄名单的「按跟进状态分组」（CustomerRoster.tsx），抽成纯函数好钉测试（2026-10-04 L-072）。
 *
 * 规矩只有一条：**一个人都不能从分组视图里消失**。分组时名单上没有别的入口，
 * 哪个人没进任何一组，用户就只能搜出来，会以为客户丢了。
 * - 预设状态按预设顺序排；
 * - 预设外的（老库里的、导入时自己填的）各自成组，按出现先后接在后面，组名就是它自己（dcb680f 修过，原来没测试）；
 * - 空串 / 只有空格 / null 归到「未填写」——原来空串自己成一组，组头一片空白，看着像渲染坏了；
 *   导入时拿 "-" 占位的也算没填（11-01，lib/empty-value.ts），不单成一个「-」组；
 * - 前后带空格的按去掉空格后的认，「 跟进中」不另起一个看着一模一样的组。
 */
import { FOLLOW_STATUSES } from "@/lib/constants";
import { 阶段们 } from "@/lib/project-core/stage-dict";
import { 去空 } from "@/lib/empty-value";

export const 未填写组 = "未填写";

export function 名单分组<T extends { followStatus: string | null }>(rows: T[]): { s: string; rows: T[] }[] {
  return 按预设分组(rows, (r) => r.followStatus, FOLLOW_STATUSES);
}

/**
 * 项目详情页中栏名单（ProjectRoster.tsx）按「当前阶段」分组（P11）：线索 / 商机 / 订单，按三大阶段的顺序。
 * 规矩和上面同一条——一个项目都不能消失：字典外的阶段单独成组接在后面，空的归「未填写」
 */
export function 项目名单分组<T extends { 阶段: string | null }>(rows: T[]): { s: string; rows: T[] }[] {
  return 按预设分组(rows, (r) => r.阶段, 阶段们);
}

/**
 * 企业版客户中栏按「客户状态」分组（10-29 用户：「应该是按客户状态来设置。而不是待跟进，跟进中，意向较高，已签约」）。
 * 顺序 = 字典 custStatus 里启用的几项、按字典排序（服务端传进来）；停用了但还有人挂着的、字典外的接在后面，空的归「未填写」。
 */
export function 客户状态分组<T extends { custStatus?: string | null }>(rows: T[], 顺序: readonly string[]): { s: string; rows: T[] }[] {
  return 按预设分组(rows, (r) => r.custStatus, 顺序);
}

function 按预设分组<T>(rows: T[], 取: (r: T) => string | null | undefined, 预设们: readonly string[]): { s: string; rows: T[] }[] {
  const 组名 = (r: T) => 去空(取(r)) ?? 未填写组;
  const 预设 = new Set<string>(预设们);
  const 其余 = [...new Set(rows.map(组名).filter((s) => !预设.has(s)))];
  // 「未填写」放最后：它不是一种状态，是缺了状态
  const 顺序 = [...预设们, ...其余.filter((s) => s !== 未填写组), ...(其余.includes(未填写组) ? [未填写组] : [])];
  return 顺序.map((s) => ({ s, rows: rows.filter((r) => 组名(r) === s) })).filter((g) => g.rows.length > 0);
}

/**
 * 企业版客户中栏按「该做什么」分组（12-25 界面改版第 13 条，替掉上面按客户状态那一版）。
 * 摆的先后就是这个数组（最急的在最上），和归组的先后一致：一位客户只进一组。
 * 组和组里的数都在服务端按全量算（app/(app)/@pane/roster-group.ts），不拿名单上这几十位凑
 */
export const 跟进组们 = ["3 天内回公海", "重点推进", "还没聊上", "其他"] as const;
export type 跟进组 = (typeof 跟进组们)[number];

export function 归组(id: string, 回收: ReadonlySet<string>, 重点: ReadonlySet<string>, 没聊: ReadonlySet<string>): 跟进组 {
  return 回收.has(id) ? "3 天内回公海" : 重点.has(id) ? "重点推进" : 没聊.has(id) ? "还没聊上" : "其他";
}
