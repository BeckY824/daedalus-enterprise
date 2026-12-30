/** 客户页「转让」框要的几样：能不能自动分、指定分配的定向、同线可选人（从 page.tsx 拆出） */
import type { requireUser } from "@/lib/auth";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 页面可自动分配 } from "@/lib/enterprise/cust-auto-assign";
import { 要按方向指定, 指定方向候选表, 指定方向暂停灰显表 } from "@/lib/enterprise/assign-direction-pick";
import { 客户默认分配方向 } from "@/lib/enterprise/assign-direction-db";
import { 刚放回过 } from "@/lib/enterprise/pool-just-released";
import { 两线可选人 } from "@/lib/enterprise/owner-same-line-pick";
import { 跨线预看 } from "@/lib/enterprise/cross-line-preview";

export async function 转让框料(
  me: Awaited<ReturnType<typeof requireUser>>,
  customer: { id: string; salesOwnerId: string | null; bizLine: string | null; pool: unknown },
  企: boolean,
) {
  // 客户转让框里「指定分配 / 自动分配」的选择（客户 11-17）：市场成员 + 暂不分配的客户才摆，判定和服务端 客户自动分配 同一份
  const 能自动分 = 企 && !customer.pool && !!customer.salesOwnerId && (await 页面可自动分配(me, { id: customer.id, salesOwnerId: customer.salesOwnerId, bizLine: customer.bizLine, pool: null }));
  // 市场成员指定分配也先定方向（P-转-26，11-18）：判定同服务端 assignSalesOwner 那道（assign-direction-pick.ts）
  const 定向项目 = 企 && !customer.pool && !!customer.salesOwnerId
    ? await 要按方向指定(me, (await 权限组织())!, { id: customer.id, salesOwnerId: customer.salesOwnerId, bizLine: customer.bizLine, pool: null })
    : null;
  const 指定定向 = 定向项目
    ? { 候选表: await 指定方向候选表(await 读组织()), 暂停候选表: await 指定方向暂停灰显表(await 读组织()), 默认方向: await 客户默认分配方向(await 读组织(), customer.id, me.id, 定向项目) }
    : undefined;
  // T-1752：转让框两条线的人都列（服务端算好下发）；跨线的在框里做「业务线确认」
  const 转让同线 = 企 && !customer.pool
    ? { ...(await 两线可选人({ 客户: [customer.id] }, customer)), 放回过: await 刚放回过(me, [customer.id], [], new Date(), true, customer.salesOwnerId ? [{ id: customer.id, salesOwnerId: customer.salesOwnerId, pool: null }] : undefined).catch((e) => { console.warn("[转让框] 刚收回提示没查到：", e instanceof Error ? e.message : e); return {}; }) }
    : undefined;
  return { 能自动分, 指定定向, 转让同线, 转让两样: { 转让同线, 跨线预看: 转让同线 ? 跨线预看 : undefined } };
}
