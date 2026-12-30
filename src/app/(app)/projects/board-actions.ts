"use server";
/**
 * 项目页看板（/projects、市场角色客户页「我分出去的」）列底「再看 20 个」（11-12）：这一列接着往后取一段。
 * 只读：条件和首屏同一份——地址栏经 page-query.ts 项目页筛选（同 board-page.tsx 项目页），再进 lib/project/list.ts 列表条件
 * （可见范围、市场范围、原负责人回避、pool / recycled / f 首页卡都在里面），并上这一列的节点条件；列键白名单、偏移 / 条数上限在 读看板一列 里。
 * 看板列里恒按最近改过在前（同改动前的看板），地址栏的 sort 只管列表，不带进来。切换视图（只读预览）里照样能用（不写库）
 */
import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { getBusiness } from "@/lib/business";
import { 读看板一列, 列表在用标签, 每列条数 } from "@/lib/project/list";
import type { 项目行 } from "@/lib/project/board";
import { 电话筛选失效, 筛选变了话 } from "@/lib/enterprise/stale-phone-filter";
import { 项目页筛选 } from "./page-query";
import { 可选项 } from "@/lib/enterprise/dict";
import { 其他项 } from "@/lib/enterprise/dict-kinds";
import { 补停用字 } from "@/lib/enterprise/old-options";

/**
 * 项目列表「项目标签」筛选的候选（F-项目-14）：启用 = 字典 projTag 里启用着的（「其他」要另写一句，筛选里不摆）；
 * 停用 = 停用或改名前的字、我看得到的项目还用着的（T-1504）。
 * 点开下拉才取，不放进首屏（/projects 首屏查询条数钉在 tests/ent-customer-list-queries.test.ts）。只读；企业版、项目模式开着才给
 */
export async function 项目标签筛选项(): Promise<{ 启用: string[]; 停用: string[] }> {
  const me = await requireUser();
  if (!有规矩("项目") || !(await getBusiness()).projectMode) return { 启用: [], 停用: [] };
  const [启用, 用着的] = await Promise.all([可选项("projTag"), 列表在用标签(me)]);
  return { 启用: 启用.filter((x) => x !== 其他项), 停用: 补停用字(用着的, 启用) };
}

export type 项目页再看结果 = { ok: true; 行: 项目行[]; 总: number } | { ok: false; error: string };

/** 地址栏 = 这一页现在的查询串（界面原样给 location.search）；列 = 看板一列.列；偏移 = 这一列已经摆了几张 */
export async function 再看项目页一列(地址栏: unknown, 列: unknown, 偏移: unknown, 条数: unknown = 每列条数): Promise<项目页再看结果> {
  const me = await requireUser();
  // 项目模式关着时项目页不存在（projects/page.tsx 404），这里也不给
  if (!(await getBusiness()).projectMode) return { ok: false, error: "项目看板没开" };
  if (typeof 地址栏 !== "string" || typeof 列 !== "string" || typeof 偏移 !== "number" || typeof 条数 !== "number") return { ok: false, error: "参数不对" };
  // 查询串里的值都是字符串；同名参数出现两次及以上直接拒（首屏那头会收成数组、当没筛，两边口径对不上）
  const 值 = new Map<string, string>();
  for (const [k, v] of new URLSearchParams(地址栏)) {
    if (值.has(k)) return { ok: false, error: "参数不对" };
    值.set(k, v);
  }
  const { sp } = 项目页筛选(Object.fromEntries(值) as Record<string, string>);
  // 企业版 ?pool=1 首屏转去 /pool（board-page.tsx），这里没有看板
  if (有规矩("项目") && sp.pool === "1") return { ok: false, error: "这里没有看板" };
  if (await 电话筛选失效(sp, me.id)) return { ok: false, error: 筛选变了话 };
  const r = await 读看板一列(me, { ...sp, sort: undefined }, 列, 偏移, 条数);
  if (!r) return { ok: false, error: "参数不对" };
  return { ok: true, 行: r.行, 总: r.总 };
}
