/**
 * 客户在公海、这个人记不了沟通时说哪一句（T-0893）：保存沟通（客户页、首页 AI 卡）和飞书卡都从这里取，
 * 和客户页沟通卡同一个 公海记沟通话，条件同客户页 page.tsx 递的 能领 / 别线 / 原负责人领不回 / 恢复无效 四样。只说话，不判能不能记
 */
import { prisma } from "@/lib/prisma";
import { 无效说明 } from "@/lib/enterprise/pool-invalid-why";
import { 看全部 } from "@/lib/team-scope";
import { 公海记沟通话 } from "@/lib/project-core/follow-needs-project-text";
import { 我放出去的公海客户 } from "@/lib/biz-core/owner-log-db";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能恢复, 能领公海, 只读角色, 只读话of, 没设业务角色, 没业务角色不能领话, type 谁 } from "@/lib/biz-core/permissions";
import { 公海别线的, 公海领取按线拦 } from "@/lib/biz-core/pool-line-guard";
import { 公海按线开着 } from "@/lib/pool-by-line-switch";
import { 没在推的话, type 可记沟通项目们 } from "@/lib/biz-core/follow-needs-project";
import { 项目在公海 } from "@/lib/pool-cond";
import { 拦原负责人 } from "@/lib/project-core/pool-rules";
import { 客户分出后只能销售 } from "@/lib/biz-core/owner-sales-only";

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
  const 话 = 公海记沟通话({
    无效,
    能恢复: 无效 && 能恢复(me, org) && !(await 公海别线的(prisma, me, org, { 客户: [customerId] })).客户.length,
    能领: 能领公海(me, org),
    别线: !无效 && await 领取会按线拦(me, customerId),
    原负责人领不回: !无效 && 拦原负责人() && (await 我放出去的公海客户([{ id: customerId, 在公海: true, salesOwnerId: c.salesOwnerId ?? "" }], me.id)).length > 0,
    不在客户页,
    不能当负责人: !无效 && !!(await 客户分出后只能销售(me.id, [customerId], prisma, org, true)),
  });
  return 无效 && 话 ? 接无效说明(customerId, 话) : 话;
}

/** 无效客户记沟通被拒的那句：后面接哪天标的、原因（T-1889，写法同 T-1882），没有记录原样返回 */
export async function 接无效说明(customerId: string, 话: string): Promise<string> {
  const 说 = await 无效说明(customerId);
  return 说 ? `${话}；${说}` : 话;
}

/**
 * X³ 记沟通卡上一个能记的项目都没有时那一句（T-0849 / T-0893，1222B-3 合成时并成一处）；没有 = 卡上照旧说「还没有项目」。
 * 客户在公海：和点保存时同一句，都从 这人公海记沟通话 取（角色不能领、别的业务线、标了无效、能领各说各的）；
 * 客户没进公海、只有项目在公海：没在推的话，项目自己领不了的（角色不能领、全是别的业务线）只说新建，不叫他去领。
 * 按本人范围查不到这位客户的回空，和「没有这位客户」一样，不透露客户、项目在哪
 */
export async function 记沟通卡没项目话(me: 谁, customerId: string, 们: Awaited<ReturnType<typeof 可记沟通项目们>>, 能建项目: boolean): Promise<string | undefined> {
  if (们.可记.length || !(await prisma.customer.findFirst({ where: { id: customerId }, select: { id: true } }))) return undefined;
  const org = await 权限组织();
  // 在推的全是自己占着待分配的：保存时说待分配那句，不说公海
  const 公海话 = 们.占位数 > 0 && 们.占位数 === 们.在推数 ? null : await 这人公海记沟通话(me, customerId, true);
  if (公海话) return 没设业务角色(org, me.id) ? 没业务角色不能领话 : 只读角色(me, org) ? 只读话of(me, org) : 公海话;
  const 领不了 = 们.公海数 > 0 && !们.在推数 && (!能领公海(me, org) || await 公海项目全是别线(me, customerId));
  return 没在推的话(customerId, 领不了 ? { ...们, 领不回数: 们.公海数 } : 们, 能建项目);
}

/** 这位客户在公海的项目是不是全会被「公海按业务线」拦下（同 公海领取按线拦；开关关着 = 不拦） */
async function 公海项目全是别线(me: 谁, customerId: string): Promise<boolean> {
  if (!(await 公海按线开着())) return false;
  const 海 = (await 看全部(() => prisma.project.findMany({ where: { customerId, ...项目在公海 }, select: { id: true, result: true }, take: 200 }))).filter((p) => !p.result);
  return 海.length > 0 && (await 公海别线的(prisma, me, await 权限组织(), { 项目: 海.map((p) => p.id) })).项目.length === 海.length;
}
