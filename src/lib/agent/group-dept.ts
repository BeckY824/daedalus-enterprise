/**
 * 1217n 首页 AI 按「人」分组时顺带按部门汇总（从 tools.ts 挪出，tools.ts / query.ts 都在行数红线上）。
 * 纯逻辑 + 读组织；不碰业务表。
 */
import { 权限组织 } from "@/lib/biz-core/org";
import { 组织范围of } from "@/lib/biz-core/visibility";
import { 部门含下级 } from "./coach-people";

/** 按「人」分组的上限：覆盖全公司；一行约 30 字，200 行留在工具结果 12000 字内（records-reply.ts） */
export const 分组人数上限 = 200;
/** 这两列存的是「上级」，按它分组不是按负责人归部门，不做部门汇总 */
const 上级列 = new Set(["managerId", "dottedManagerId"]);
export type 部门汇总行 = { 部门: string; 条数: number; 含下级条数: number };
export const 部门汇总说明 = "按本次分组那一列的人所在部门（当前部门）合计；人换过部门的，历史记录跟着人走。条数 = 该部门成员直属合计（含全部人，不受分组行数影响），含下级条数 = 连同下级部门；问各部门 / 战队多少直接用它";

/**
 * 按人分组的结果 → 按部门汇总（直属条数 + 含下级条数）。
 * 没部门归「（无部门）」，没有负责人「（无负责人）」，停用账号「（已停用账号）」；教练有可见名单时名单外一律「（名单外）」。
 * 出现过的部门的祖先也列出（直属 0），但只列调用人范围内看得到的部门。上级列 / 不是企业版 = null
 */
export async function 按部门汇总(列: string, 组们: { 人: string | null; 条数: number }[], 调用人: string, 可见?: readonly string[]): Promise<部门汇总行[] | null> {
  const org = await 权限组织();
  if (!org || 上级列.has(列)) return null;
  const 直 = new Map<string, number>();
  for (const { 人, 条数 } of 组们) {
    const d = 人 ? org.成员.get(人)?.deptId : null;
    const 键 = !人 ? "（无负责人）" : 可见 && !可见.includes(人) ? "（名单外）" : org.停用的?.has(人) ? "（已停用账号）" : d && org.部门.has(d) ? d : "（无部门）";
    直.set(键, (直.get(键) ?? 0) + 条数);
  }
  const 范围 = 组织范围of(org, null, 调用人);
  const 看得到 = (id: string) => !范围 || (可见 ? [...可见, 调用人] : [...(范围.读 ?? 范围.写), 调用人]).some((x) => org.成员.get(x)?.deptId === id);
  for (const 键 of [...直.keys()]) {
    const 见 = new Set([键]);
    for (let p = org.部门.get(键)?.parentId; p && !见.has(p) && org.部门.has(p); p = org.部门.get(p)?.parentId) {
      见.add(p);
      if (!直.has(p) && 看得到(p)) 直.set(p, 0);
    }
  }
  return [...直].map(([键, 条数]) => ({
    部门: org.部门.get(键)?.name ?? 键,
    条数,
    含下级条数: org.部门.has(键) ? 部门含下级(org, [键]).reduce((a, x) => a + (直.get(x) ?? 0), 0) : 条数,
  })).sort((a, b) => b.条数 - a.条数);
}
