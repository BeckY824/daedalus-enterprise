import { cache } from "react";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/biz-core/org";

/** 成员 id → 姓名（AI 面板把地址栏里的负责人 id 说成人名用）。只企业版给，别的版本空表；范围同客户页负责人下拉（负责人候选，同一次渲染共用 cache），不在其中的显示「已停用成员」 */
export const 在职成员名 = cache(async (): Promise<Record<string, string>> => {
  const org = await 权限组织();
  if (!org) return {};
  const 们 = await 负责人候选();
  return Object.fromEntries(们.map((u) => [u.id, u.name]));
});

/** 按成员 id 一次取名字（停用的也给，查不到的不在里面）。功能包要写人名时用这一处，不自己查成员表 */
export async function 按编号取人名(ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const 要 = [...new Set(ids.filter((x): x is string => !!x))];
  return new Map((await 分段查(要, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
}
