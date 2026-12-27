/** 一键建培育项目能不能走（从 customers/[id]/project-actions.ts 抽出，动作仍在那边） */
import { 新建时不在公海 } from "@/lib/project/pool-cond";
import { 可记沟通项目们, 能往项目记沟通 } from "@/lib/project/follow-needs-project";
import { 市场管理一键话, 要判市场一键话, 要确认一键话 } from "@/lib/project/follow-needs-project-text";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { prisma, defaultClient } from "@/lib/prisma";
import { 建给自己的分配方式 } from "@/lib/project/self-assign-mode";
import { 系统分配方式 } from "@/lib/project/proj-fields";
import { 我能用的分配方式 } from "@/lib/enterprise/dict";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 同事的客户, 教练可建项目 } from "@/lib/team-scope";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 只看的人, 能给客户建项目 } from "@/lib/enterprise/permissions";
import { 要待确认 } from "@/lib/enterprise/share-confirm";
import { 要判市场 } from "@/lib/enterprise/market-judge-entry";

/** 建在自己名下以后记不记得了沟通：市场管理这类角色在自己名下的项目上也记不了，一键建出来接不上，不建 */
export const 建了能记 = (me: { id: string; role: string }, org: Awaited<ReturnType<typeof 权限组织>>) => 能往项目记沟通(me, { ownerId: me.id, ...新建时不在公海, awaitAssignAt: null }, org, null);
export const 建了记不了话 = "你的角色建了项目也不能在上面记沟通，请联系负责人先建项目";
/** 这个人不能走一键的那一句（按钮处和服务端拒绝同一句）；能 = null。客户负责人要不要确认看客户，另判 */
export async function 一键不行话(me: { id: string; role: string }, org: Awaited<ReturnType<typeof 权限组织>>): Promise<string | null> {
  if (!建了能记(me, org)) return !只看的人(org, me.id) && org?.成员.get(me.id)?.角色们.includes("marketing_mgr") ? 市场管理一键话 : 建了记不了话;
  return (await 要判市场(me.id)) ? 要判市场一键话 : null;
}

/** 建给自己记哪种分配方式：市场成员 = 暂不分配，别人 = 个人自持；这个人用不了那种就换另一种（谁能用由 定分配方式 再判） */
export async function 一键分配方式(me: Awaited<ReturnType<typeof requireUser>>): Promise<number> {
  const 想 = (await 建给自己的分配方式(prisma, me.id)) === 系统分配方式.个人自持 ? 4 : 3;
  const 能用 = (await 我能用的分配方式(me)).map((x) => x.i as number);
  return 能用.includes(想) ? 想 : [4, 3].find((i) => 能用.includes(i)) ?? 想;
}

export type 能一键 = { 能: true } | { 能: false; 原因?: string };

/**
 * 记沟通那几处摆不摆「建一个培育项目」（T-0763）：能给这位客户新建项目、客户不在公海、名下一个在推项目都没有（同事的也算）。
 * 市场管理、要先判合格 / 不合格的市场成员、要客户负责人确认的不摆，带回 原因（写在按钮的位置）；别的不能不说原因。只管摆不摆，能不能建以 一键建培育项目 为准
 */
export async function 查能一键建培育(customerId: string): Promise<能一键> {
  const 不能: 能一键 = { 能: false };
  const me = await requireUser();
  try {
    if (!企业版() || (await getBusiness()).projectMode !== true || typeof customerId !== "string" || !customerId) return 不能;
    if (await 正在切换视图()) return 不能;
    if (!(await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) return 不能;
    const org = await 权限组织();
    if (!能给客户建项目(me, org, (await 同事的客户(defaultClient, customerId)) && !(await 教练可建项目(defaultClient, customerId)))) return 不能;
    const [池, 们] = await Promise.all([prisma.customerPool.findUnique({ where: { customerId }, select: { customerId: true } }), 可记沟通项目们(me, customerId)]);
    if (池 || 们.在推数 > 0) return 不能;
    const 不行 = await 一键不行话(me, org);
    if (不行) return 不行 === 建了记不了话 ? 不能 : { 能: false, 原因: 不行 };
    // 一键分配方式 只会是暂不分配 / 个人自持，两种都算自建、结论一样：这里不去算它（它绕过缓存重读整张组织，客户详情每次打开都走这里，30 人同时开慢 170 毫秒）
    const 待 = await 要待确认({ 我: me.id, 项目负责人: me.id, 客户id: customerId, 分配方式: 4, 定时: false, 指定给别人: false });
    return 待.待 ? { 能: false, 原因: 要确认一键话 } : { 能: true };
  } catch {
    return 不能;
  }
}
