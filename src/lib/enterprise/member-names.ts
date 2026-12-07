import { cache } from "react";
import { 负责人候选 } from "@/lib/owners";
import { 权限组织 } from "./org";

/** 成员 id → 姓名（AI 面板把地址栏里的负责人 id 说成人名用）。只企业版给，别的版本空表；范围同客户页负责人下拉（负责人候选，同一次渲染共用 cache），不在其中的显示「已停用成员」 */
export const 在职成员名 = cache(async (): Promise<Record<string, string>> => {
  const org = await 权限组织();
  if (!org) return {};
  const 们 = await 负责人候选();
  return Object.fromEntries(们.map((u) => [u.id, u.name]));
});
