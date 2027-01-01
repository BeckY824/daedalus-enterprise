/**
 * 列表默认显示列：读库、按人算（纯数据和校验在 list-cols-table.ts）。
 *
 * 走设置缓存（getSetting，不另查库）；没人设过 = 立刻回 {}，不读组织、不查字段权限，列表一字不差。
 * 回给布局的是「这个人在每个列表页（DataList 的 页 键）上的那一套」：
 * 按角色优先挑一套（选一套），再去掉这个人的字段权限是「看不到」的那几列（不出现，也不提示有这一列）。
 */
import { getSetting } from "@/lib/settings";
import { 列表默认列key, 列表目录, 列表ids, 读列表默认列, 选一套 } from "./list-cols-table";

export async function 读列表默认列配置() {
  return 读列表默认列(await getSetting<unknown>(列表默认列key));
}

/** { DataList 页 键: 默认显示的列键清单 }，没设的页不在里面 */
export async function 我的列表默认列(userId: string): Promise<Record<string, string[]>> {
  const 配置 = await 读列表默认列配置();
  if (!Object.keys(配置).length) return {};
  const { 读组织 } = await import("@/lib/biz-core/org");
  const { 字段权限of } = await import("@/lib/biz-core/field-perm");
  const [org, 级别] = await Promise.all([读组织(), 字段权限of(userId)]);
  const 角色们 = org.成员.get(userId)?.角色们 ?? [];
  const 出: Record<string, string[]> = {};
  for (const id of 列表ids) {
    const 一套 = 选一套(配置, id, 角色们);
    if (!一套) continue;
    const 目录 = 列表目录[id];
    const 藏 = new Set(目录.列.filter((c) => c.字段 && 级别(c.字段) === "藏").map((c) => c.键));
    const 留 = 一套.filter((k) => !藏.has(k));
    // 去掉看不到的列之后一列不剩：当没设（不然列表只剩常驻列）
    if (!留.length) continue;
    for (const 页 of 目录.页) 出[页] = 留;
  }
  return 出;
}
