/** 组织规则「读最新 → 合 → 存」（只在服务端用）：三步在同一个事务里，两个人同时存也不会后存的盖掉先存的（T-1581） */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import type { 时限范围 } from "@/lib/enterprise/edit-perm-table";
import type { 组织规则, 规则改动 } from "@/lib/project-core/org-rules";
import { 算组织规则, type 撞格, type 看到的规则 } from "./org-rules-merge";
import { 事务里读组织规则, 条件存组织规则, 读组织规则 } from "@/lib/project-core/org-rules-store";

async function 撞话(撞: 撞格[]): Promise<string> {
  const ids = 撞.flatMap((x) => ("人" in x ? [x.人] : []));
  const 人们 = await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  return `${撞.map((x) => ("人" in x ? `「${名.get(x.人) ?? "已不在的人"}」` : x.叫)).join("、")}刚被别人改过，没存上。刷新后再改`;
}

type 参 = { 改: 规则改动; 看到的?: 看到的规则 | null; 范围: 时限范围; 选项: { 冷新口径开?: boolean } };

/** 只算不存（保存前先数会收回几个）：和真存走同一份合法 */
export async function 试算组织规则({ 改, 看到的, 范围, 选项 }: 参): Promise<{ 新: 组织规则 } | { error: string }> {
  const r = 算组织规则(await 读组织规则(), 改, 看到的, 范围, 选项);
  return "撞" in r ? { error: await 撞话(r.撞) } : r;
}

export async function 合着存组织规则({ 改, 看到的, 范围, 选项 }: 参): Promise<{ 旧: 组织规则; 新: 组织规则 } | { error: string }> {
  const r = await 查完再写(async (tx) => {
    const 旧 = await 事务里读组织规则(tx);
    const 算 = 算组织规则(旧, 改, 看到的, 范围, 选项);
    if (!("新" in 算)) return 算;
    if (!(await 条件存组织规则(tx, 旧, 算.新))) return { error: "刚刚有人改过设置，没存上。刷新后再改" };
    return { 旧, 新: 算.新 };
  });
  invalidateSettingsCache(); // 提交前别人可能又把旧值读进缓存（条件存组织规则 约定调用方再清一次）
  return "撞" in r ? { error: await 撞话(r.撞) } : r;
}
