import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 认领范围, 待认领老订单 } from "@/lib/enterprise/orphan-order-claim";
import OrphanClaimView from "./OrphanClaimView";

export const dynamic = "force-dynamic";

/**
 * 「项目 → 待认领老订单」（E-560 第 4 项）：负责人是占位账号「（无负责人）」的订单阶段老项目，销售管理 / 条线总管理按业务归属认领。
 * 只列本人业务线的；系统管理员、普通销售、只读角色没有这一页（直接打网址也 404）。没人认的原样挂着，这里不做作废
 */
export default async function OrphanClaimPage() {
  const me = await requireUser();
  if (!企业版()) notFound();
  if (!认领范围(me, await 权限组织())) notFound();
  const { 行, 候选 } = await 待认领老订单(me);
  return <OrphanClaimView 行们={行} 候选={候选} 我={me.id} />;
}
