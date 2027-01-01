/**
 * 设置页「一页连续」用到的两个纯函数（12-07 设置页改版）。客户端组件也用，别 import 服务端的东西。
 */
import { 部门树, type 组织部门 } from "@/lib/project-core/org-tree";

/** 带上级路径的部门名：外贸事业部 / 销售部。成环、断链时走到重复就停 */
export function 部门路径(部门: readonly 组织部门[], id: string): string {
  const 表 = new Map(部门.map((d) => [d.id, d]));
  const 名们: string[] = [];
  const 见 = new Set<string>();
  for (let d = 表.get(id); d && !见.has(d.id); d = d.parentId ? 表.get(d.parentId) : undefined) {
    见.add(d.id);
    名们.unshift(d.name);
  }
  return 名们.join(" / ");
}

export const 未分部门 = "未分部门";

export type 部门组<T> = { 键: string; 标题: string; 成员: T[] };

/**
 * 全员角色按部门分组（只改显示，不改数据）：
 *   - 组顺序跟部门树（先父后子、同级按 sort）；没有成员的部门不出组
 *   - 部门名全公司唯一时标题就是部门名，同名的（内贸、外贸下各有「销售部」）带上级路径
 *   - 没有部门（或部门已不存在）的归「未分部门」，放最后
 *   - 组内成员保持传入顺序
 */
export function 按部门分组<T extends { deptId: string | null }>(成员: readonly T[], 部门: readonly 组织部门[]): 部门组<T>[] {
  const 出现 = new Map<string, number>();
  for (const d of 部门) 出现.set(d.name, (出现.get(d.name) ?? 0) + 1);
  const 有 = new Set(部门.map((d) => d.id));
  const 组们: 部门组<T>[] = [];
  for (const { d } of 部门树(部门)) {
    const 人 = 成员.filter((m) => m.deptId === d.id);
    if (人.length === 0) continue;
    组们.push({ 键: d.id, 标题: (出现.get(d.name) ?? 0) > 1 ? 部门路径(部门, d.id) : d.name, 成员: [...人] });
  }
  const 没部门 = 成员.filter((m) => !m.deptId || !有.has(m.deptId));
  if (没部门.length) 组们.push({ 键: "__无", 标题: 未分部门, 成员: [...没部门] });
  return 组们;
}

/** ?tab=<key> 落到哪一段：key 在这个身份看得到的段里就是它，否则 null（不滚，停在页顶） */
export function 落到哪一段(tab: string | null | undefined, 段们: readonly string[]): string | null {
  return tab && 段们.includes(tab) ? tab : null;
}
