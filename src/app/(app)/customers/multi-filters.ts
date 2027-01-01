/**
 * 客户列表可多选的几项（T-0795）：状态 custStatus、客户来源 channelId、来源 source、级别 level、国家 country、进程 node。
 * 地址栏写法见 lib/multi-value.ts；同一项里几个值是「或」，不同项照旧「且」。query.ts、页面、跨页全选、导出都从这里认值
 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 认来源筛选 } from "@/lib/enterprise/customer-source-filter";
import { 认进程 } from "@/lib/project-core/node-filter";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 写多选, 或起来, 读多选 } from "@/lib/multi-value";
import { 未分级 } from "@/lib/project-core/query-shared";

/** 每一项认哪些值。状态、国家、来源是开放的（库里没有的值筛出 0 条，不会多出人来），不挑 */
const 认: Record<string, (v: string) => boolean> = {
  custStatus: () => true, country: () => true, source: () => true,
  channelId: (v) => !!认来源筛选(v),
  level: (v) => v === 未分级 || /^[SABCD]$/.test(v),
  node: (v) => !有规矩("客户") || !!认进程(v, 字典of(true)),
};
export const 多选键们 = Object.keys(认);

/** 一项只留认得的值，写回地址栏的写法；老的单值链接原样 */
export const 规整多选 = (键: string, raw: unknown): string => 写多选(读多选(raw).filter(认[键]));

/** 整份条件里的多选项都规整一遍：页面回显、列表、全选用同一份。没写的键不添 */
export function 规整多选条件<T extends object>(sp: T): T {
  const 出 = { ...sp } as Record<string, unknown>;
  for (const k of 多选键们) if (出[k] !== undefined) 出[k] = 规整多选(k, 出[k]);
  return 出 as T;
}

export const 多选条件 = (字段: "custStatus" | "addrCountry", raw: unknown): Prisma.CustomerWhereInput | null =>
  或起来<Prisma.CustomerWhereInput>(读多选(raw).map((v) => ({ [字段]: v })));

/** 等级筛选：A–D 按字母筛；「未分级」= 没有档案行或等级空着的。别的值不筛（地址栏手改的） */
export function 等级条件(raw: unknown): Prisma.CustomerWhereInput | null {
  const 们 = 读多选(raw).filter(认.level);
  // 企业版级别多一档 S（定稿 P5 第 23 条）；C 连带还没改过来的 D 一起筛（启动时会把 D 改成 C，这里兜底）
  const 字母 = [...new Set(们.filter((v) => v !== 未分级).flatMap((v) => (v === "C" && 有规矩("客户") ? ["C", "D"] : [v])))];
  const 档 = 或起来<Prisma.CustomerExtraWhereInput>(字母.map((level) => ({ level })));
  return 或起来<Prisma.CustomerWhereInput>([
    ...(档 ? [{ extra: { is: 档 } }] : []),
    ...(们.includes(未分级) ? [{ extra: { is: null } }, { extra: { is: { level: null } } }] : []),
  ]);
}

/** 外贸档案里的国家、来源（企业版国家走客户地址，不传 国家） */
export function 档案条件(国家: unknown, 来源: unknown): Prisma.CustomerWhereInput | null {
  const 们 = [或起来(读多选(国家).map((country) => ({ country }))), 或起来(读多选(来源).map((source) => ({ source })))].filter((x) => x !== null);
  return 们.length ? { extra: { is: 们.length > 1 ? { AND: 们 } : 们[0] } } : null;
}
