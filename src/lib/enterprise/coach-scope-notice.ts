/**
 * 点进教练范围外的项目 / 客户（E-1220 第二部分：详情、直链、数据页 / 首页明细点进去同一套）：
 * 只对「收窄中的教练、记录真存在、不收窄时他本来能看」出提示页「不在你负责的范围」，不带任何名字；真不存在、本来就看不到的仍 404。
 * 判定：统计按未收窄范围算 里按他原来的范围再查一遍（数据层限定 + 能看项目 用去掉名单的组织），不改任何写入和列表。
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "./switch";
import { 权限组织 } from "./org";
import { 教练收窄中 } from "./coach-scope";
import { 统计按未收窄范围算 } from "./coach-scope-stats";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "./permissions";

/** 点进去的是项目 */
export async function 项目在教练范围外(me: 谁, projectId: string): Promise<boolean> {
  if (!企业版()) return false;
  const org = await 权限组织();
  if (!org || !教练收窄中(org, me.id)) return false;
  const p = await 统计按未收窄范围算(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ...权限项目选 } }));
  // 公海的收窄教练本来就看得到，进不去是别的原因（回避等），不算范围外
  if (!p || p.pooledAt) return false;
  return 能看项目(me, 带已加入(p), { ...org, 教练范围: undefined });
}

/** 点进去的是客户 */
export async function 客户在教练范围外(me: 谁, customerId: string): Promise<boolean> {
  if (!企业版()) return false;
  const org = await 权限组织();
  if (!org || !教练收窄中(org, me.id)) return false;
  const c = await 统计按未收窄范围算(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, pool: { select: { customerId: true } } } }));
  return !!c && !c.pool;
}
