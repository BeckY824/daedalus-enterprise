/**
 * 客户在公海、这个人记不了沟通时说哪一句（T-0893）：保存沟通（客户页、首页 AI 卡）和飞书卡都从这里取，
 * 和客户页沟通卡同一个 公海记沟通话，条件同客户页 page.tsx 递的 能领 / 别线 / 原负责人领不回 / 恢复无效 四样。只说话，不判能不能记
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 公海记沟通话 } from "@/lib/project/follow-needs-project-text";
import { 我放出去的公海客户 } from "@/lib/owner-log-db";
import { 权限组织 } from "./org";
import { 能恢复, 能领公海, type 谁 } from "./permissions";
import { 公海别线的, 公海领取按线拦 } from "./pool-line-guard";
import { 拦原负责人 } from "./pool-rules";

/** 这个人领这位公海客户会不会按业务线被拦：和领取时同一处判（公海领取按线拦；开关关着、没设线、判不出线 = 不拦），只要是否，不带出客户名 */
export async function 领取会按线拦(me: 谁, customerId: string): Promise<boolean> {
  return !!(await 公海领取按线拦(prisma, me, await 权限组织(), { 客户: [customerId] }));
}

/** 客户不在公海（或不在了）回 null。不在客户页 = 页面上没有「领取」「恢复」的入口（首页 AI 卡、飞书卡），说「先到客户页点」 */
export async function 这人公海记沟通话(me: 谁, customerId: string, 不在客户页 = false): Promise<string | null> {
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, poolInvalidAt: true, pool: { select: { customerId: true } } } }));
  if (!c?.pool) return null;
  const org = await 权限组织();
  const 无效 = !!c.poolInvalidAt;
  return 公海记沟通话({
    无效,
    能恢复: 无效 && 能恢复(me, org) && !(await 公海别线的(prisma, me, org, { 客户: [customerId] })).客户.length,
    能领: 能领公海(me, org),
    别线: !无效 && await 领取会按线拦(me, customerId),
    原负责人领不回: !无效 && 拦原负责人() && (await 我放出去的公海客户([{ id: customerId, 在公海: true, salesOwnerId: c.salesOwnerId ?? "" }], me.id)).length > 0,
    不在客户页,
  });
}
