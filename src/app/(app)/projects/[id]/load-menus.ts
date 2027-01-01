// 项目详情「并进 / 跨负责人合并 / 已并入」三项（从 load.ts 挪出，代码不变，T-0747）
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import type { SessionUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 是系统管理员, 只读角色, 只看的人 } from "@/lib/enterprise/permissions";
import { 合并异议of } from "@/lib/enterprise/objection";
import { 可能是确认人, 算确认人 } from "@/lib/enterprise/project-merge-request";
import { 有并进的候选, 能并的阶段, 签了合同, 已签合同的项目不能合并, 项目的合并单, 项目合并撤回过期话 } from "@/lib/enterprise/project-merge";
import { 单名打过码 } from "@/lib/enterprise/name-mask";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import type { 项目详情 } from "./ProjectDetail";
import { 已开票不能合并 } from "@/lib/project-core/invoiced-words";
import { 项目页口 } from "@/packs/project-page";

/** 这个项目并进了别的项目、合并单没撤回：那一张（能撤 和历史变更同一个预判；过了撤回期限照样写已并入，不带撤回、写明「合并已超过 N 天，不能撤回」——
 *  谁看都一样，系统管理员也不能代撤。没权的其他原因（不是合并的人、转给了别人……）照旧不写） */
export async function 已并入of(me: SessionUser, projectId: string): Promise<项目详情["已并入"]> {
  const m = (await 项目的合并单(prisma, projectId, me)).find((x) => x.方向 === "并出去" && x.status === "已合并");
  if (!m) return null;
  // 跨负责人合并：被并走项目的原负责人（本人）有异议入口 / 异议时，那一行再带一句（只读自己的，别人拿到 null）
  const 异议 = await 合并异议of(me.id, m.id).catch(() => null);
  return { mergeId: m.id, 到id: m.到id, 到: await 单名打过码(m.到, m.到id, me.id), at: m.at, 谁: m.谁, 能撤: m.能撤, ...(m.过期 ? { 过期话: 项目合并撤回过期话 } : {}), ...(异议 ? { 异议 } : {}) };
}

/** 「并进另一个项目」那一项：null = 不摆；灰 = 摆着灰、悬停写原因（候选同 能并进的项目：同客户、同负责人、在推的；灰着列的候选也算有，框里写原因） */
export async function 并进菜单(
  me: SessionUser, org: Awaited<ReturnType<typeof 权限组织>>,
  p: { id: string; customerId: string; ownerId: string | null; phase: string; result: string | null; pooledAt: Date | null; awaitAssignAt: Date | null; contractStatus: string | null; name: string; invoiced: boolean; invoicedAmount?: number | null; customer?: { pool?: unknown } },
): Promise<{ 灰?: string } | null> {
  if (!org || 只读角色(me, org) || 只看的人(org, me.id) || p.pooledAt || p.awaitAssignAt) return null;
  if (!是系统管理员(me, org) && p.ownerId !== me.id) return null;
  if (p.result) return { 灰: `项目已经结束（${p.result}），不能再并` };
  if (!能并的阶段.并掉.includes(p.phase)) return { 灰: `在${p.phase}阶段，只有${能并的阶段.并掉.join("、")}阶段的项目能并进另一个项目` };
  if (签了合同(p)) return { 灰: 已签合同的项目不能合并 };
  if (项目页口.已开票了((await 项目页口.改写已开票列([p]))[0], 项目页口.开票按金额开着())) return { 灰: 已开票不能合并(公海名打码(p.name, !!p.customer?.pool)) };
  return (await 有并进的候选(prisma, { id: p.id, customerId: p.customerId, ownerId: p.ownerId ?? "" })) ? {} : { 灰: "这位客户名下没有同一位负责人在推的别的项目" };
}

/** 「把同事的项目并进来」那一项：null = 不摆；没有候选 / 结束了 / 不在线索阶段不摆。摆给留下项目的负责人本人、系统管理员、和任一候选的确认人（上级从下属的项目页也能发直接并，审查建议 S2，服务端发起前判本来就认）；候选 = 同客户别人负责、线索阶段在推的 */
export async function 跨并菜单(
  me: SessionUser, org: Awaited<ReturnType<typeof 权限组织>>,
  p: { id: string; customerId: string; ownerId: string | null; phase: string; result: string | null; pooledAt: Date | null; awaitAssignAt: Date | null },
): Promise<{ 灰?: string } | null> {
  if (!org || 只读角色(me, org) || 只看的人(org, me.id) || p.pooledAt || p.awaitAssignAt || !p.ownerId) return null;
  // 结束了、不在线索阶段、客户名下没有同事在推的线索项目：不摆（跟「并进另一个项目」不同，这一项多数人用不上，灰着摆只会添乱）
  if (p.result || !能并的阶段.留下.includes(p.phase)) return null;
  // 我既不是留下的负责人、也不可能是任何人的确认人（不是系统管理员 / 条线总管理 / 谁的上级）：不用查候选（省一句）
  if (p.ownerId !== me.id && !可能是确认人(org, me.id)) return null;
  const 主 = p.ownerId;
  const 候选们 = await 看全部(() => prisma.project.findMany({
    where: { customerId: p.customerId, id: { not: p.id }, ownerId: { not: 主, notIn: [""] }, deletedAt: null, result: null, pooledAt: null, awaitAssignAt: null, phase: "线索" },
    select: { ownerId: true, bizLine: true }, take: 30,
  }));
  const 我能发 = 是系统管理员(me, org) || p.ownerId === me.id
    ? 候选们.length > 0
    : 候选们.some((b) => b.ownerId && 算确认人(org, { ownerId: b.ownerId, bizLine: b.bizLine }).some((x) => x.userId === me.id));
  return 我能发 ? {} : null;
}
