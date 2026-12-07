import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "./org";

/** 在职成员的 id → 姓名（AI 面板把地址栏里的负责人 id 说成人名用）。只企业版给，别的版本空表；只含在职，查不到的显示「—」 */
export const 在职成员名 = cache(async (): Promise<Record<string, string>> => {
  const org = await 权限组织();
  if (!org) return {};
  const 们 = await prisma.user.findMany({ where: { active: true }, select: { id: true, name: true } });
  return Object.fromEntries(们.filter((u) => org.成员.has(u.id)).map((u) => [u.id, u.name]));
});
