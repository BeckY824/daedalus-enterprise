/**
 * 重复咨询 v1（E-850，取消挂靠改由重复咨询接住；E-853 为准：删「上级不处理转触发人」、不设「X 天没记沟通」阈值）。
 *
 * 撞号确认卡「这次是不是重复咨询」：是 → 按客户当前状态（不看项目）走三支；否 → 必填理由后新建，台账记结果（EntDupeHit.repeatChoice / repeatReason）。
 * 这个文件管：客户当前状态怎么判、台账记结果、活跃支（沟通 + 二选一待办 + 30 分钟提醒 + 90 分钟加直属上级）、
 * 同一号码 30 天内第二次新建的审批（直属上级，24 小时没处理给总管理，查人复用 attach-approval.ts）。
 * 沉睡支（收回公海 + 自动分配）、公海支在入口接，本文件只放它们共用的口径（计名额设置）。
 *
 * 活跃支只做：推一条沟通到现负责人名下 + 一条待办 + 提醒 / 超时加上级。不新建客户、不动归属、不收回、不分配；没有第二步。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 查完再写 } from "@/lib/check-then-write";
import { getSetting } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";
import { 企业版 } from "./switch";
import { 同号标题, 同号节点 } from "./same-number-mark";
import { 读组织 } from "./org";
import { notify } from "./notify";
import { 直属上级of } from "./org-core";
import { 读一位三态 } from "./tri-state-hold";
import { 挂靠下一位审批人 } from "./attach-approval";

export type 客户状态 = "活跃" | "沉睡" | "即将回收" | "公海";
export type 撞号确认结果 = "确认重复咨询" | "填理由新建";
export const 提醒间隔分钟 = 30;
export const 超时分钟 = 90;
export const 二次新建天数 = 30;
export const 二次新建超时小时 = 24;
const 分钟 = 60_000;
export const 沉睡收回原因 = "项目沉睡期重复咨询触发自动收回";
/** 入口层（首页 AI、新建线索、建档 server action 等没有确认卡的路径）撞号后走重复咨询 v1 三支的开关；没存 = 开。关了回旧「同号再次录入 + 组员邀请」 */
export const 入口走v1key = "enterprise.repeat_inquiry.entry_v1";
export async function 入口走v1(): Promise<boolean> {
  return (await getSetting<boolean>(入口走v1key)) !== false;
}
export const 否放行小时 = 24;
/**
 * 「不是同一客户」放行（E-850）：这个人 24 小时内对这几位客户点过确认卡「否」（填理由新建）= 撞的客户全在其中才放行，
 * 建档向导后面的号码查重、事务里再查都认这条，不再按号码重复拦。ids 空 = 没撞 = 不用放行（false）；只要有一位没点过否就不放行
 */
export async function 撞的都点过否(db: Pick<typeof prisma, "entDupeHit">, 我id: string, ids: readonly string[]): Promise<boolean> {
  if (!企业版() || !ids.length) return false;
  const 行们 = await db.entDupeHit.findMany({
    where: { userId: 我id, customerId: { in: [...ids] }, repeatChoice: "填理由新建", createdAt: { gte: new Date(Date.now() - 否放行小时 * 3600_000) } },
    select: { customerId: true },
  });
  const 有 = new Set(行们.map((r) => r.customerId));
  return ids.every((id) => 有.has(id));
}
export const 沉睡支算名额key = "enterprise.repeat_inquiry.sleep_assign_counted";

/**
 * 沉睡支收回公海后系统自动分配，记不记分配名额。
 * 现行代码（assign-actions.ts 分项目给：这条算数 = counted && (!p.pooledAt || 恢复算数) && !补位）：已在公海里的项目被分出去 counted=false，
 * 总表 P-转-29 ③「销售管理、总管理做公海分配不算」同；而 E-706 的 重复咨询转出（不在公海里就转）P-公海-17 照算。两条路径口径对不上，所以做成设置：
 * Setting 存 JSON true / false，没存 = false（照收回后落在公海里再分的现行代码行为：不计）。这里只读设置；真正传给分配的接线在沉睡支入口。
 */
export async function 沉睡支算名额(): Promise<boolean> {
  return (await getSetting<boolean>(沉睡支算名额key)) === true;
}

/** 客户当前状态（撞号确认卡写在「当前状态」里的那四个）；不计三态的（成交、没开三态）按活跃 */
export async function 客户当前状态(customerId: string, 现在: Date = new Date()): Promise<客户状态> {
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { pool: { select: { customerId: true } } } }));
  if (c?.pool) return "公海";
  const r = await 读一位三态(customerId, 现在);
  if (!r) return "活跃";
  return r.状态 === "沉睡" ? "沉睡" : r.状态 === "待回收" || r.状态 === "该进公海" ? "即将回收" : "活跃";
}

/** 确认卡的结果记进撞号台账：是 → 确认重复咨询；否 → 理由必填（空白拒收），填理由新建 */
export async function 记撞号确认(hitId: string, userId: string, 是重复咨询: boolean, 理由?: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const 写理由 = (理由 ?? "").trim();
  if (!是重复咨询 && !写理由) return { ok: false, error: "选「不是重复咨询」要写清「不是同一客户」的理由" };
  const n = await prisma.entDupeHit.updateMany({
    where: { id: hitId, userId },
    data: { repeatChoice: 是重复咨询 ? "确认重复咨询" : "填理由新建", repeatReason: 是重复咨询 ? null : 写理由.slice(0, 500) },
  });
  return n.count ? { ok: true } : { ok: false, error: "这条撞号记录不在了，请重新查重" };
}

export type 活跃支入参 = { 我: { id: string; name: string }; customerId: string; projectId: string; ownerId: string; 渠道?: string | null; 联系人?: string | null; 原文?: string | null; 现在?: Date };

/** 活跃支：沟通记到现负责人名下（来源「重复咨询」，带渠道、联系人、原文、时间）+ 一条二选一待办 + 通知负责人。录入人就是负责人不触发 */
export async function 活跃支重复咨询(参: 活跃支入参): Promise<{ 触发: false } | { 触发: true; todoId: string; followUpId: string }> {
  if (!企业版() || 参.我.id === 参.ownerId) return { 触发: false };
  const 现在 = 参.现在 ?? new Date();
  const 内容 = [`来源：重复咨询`, 参.渠道 ? `渠道：${参.渠道}` : null, 参.联系人 ? `联系人：${参.联系人}` : null, 参.原文?.trim() ? `原文：${参.原文.trim().slice(0, 2000)}` : null, `时间：${现在.toISOString()}`].filter(Boolean).join("\n");
  const 记 = await 看全部(() => 查完再写(async (tx) => {
    // 同一项目已有没选的待办：不重复推（10 分钟内重复点同理），只认第一条
    const 已有 = await tx.entRepeatTodo.findFirst({ where: { projectId: 参.projectId, status: "待选" }, select: { id: true, followUpId: true } });
    if (已有) return { 新: false as const, todoId: 已有.id, followUpId: 已有.followUpId ?? "" };
    const f = await tx.followUp.create({ data: { type: "OTHER", title: `${同号标题}（重复咨询）`, content: 内容, status: "已完成", occurredAt: 现在, customerId: 参.customerId, ownerId: 参.ownerId }, select: { id: true } });
    await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 参.projectId, node: 同号节点 } });
    const t = await tx.entRepeatTodo.create({
      data: { customerId: 参.customerId, projectId: 参.projectId, ownerId: 参.ownerId, triggerUserId: 参.我.id, followUpId: f.id, dueAt: new Date(现在.getTime() + 超时分钟 * 分钟), nextRemindAt: new Date(现在.getTime() + 提醒间隔分钟 * 分钟) },
      select: { id: true },
    });
    return { 新: true as const, todoId: t.id, followUpId: f.id };
  }));
  if (记.新) {
    await notify([参.ownerId], { kind: "重复咨询", title: "客户有一条重复咨询：请选「我自己继续跟」或「邀请项目组员协同」", body: "90 分钟内没选，系统会把你的直属上级加为项目组员。", link: "/projects/attach", key: `repeat-todo:${记.todoId}` });
    await recordAudit({ user: 参.我, action: "create", entity: "EntRepeatTodo", entityId: 记.todoId, summary: "重复咨询（活跃）：沟通推到现负责人名下，待办二选一", detail: { 项目: 参.projectId } });
  }
  return { 触发: true, todoId: 记.todoId, followUpId: 记.followUpId };
}

/** 负责人二选一：自己继续跟 / 邀请协同（选一位项目组员，直接加进项目组员） */
export async function 选重复咨询待办(me: { id: string }, todoId: string, 选: { 自己跟: true } | { 邀请: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const 现在 = new Date();
  return 看全部(() => 查完再写(async (tx) => {
    const t = await tx.entRepeatTodo.findUnique({ where: { id: todoId } });
    if (!t || t.ownerId !== me.id) return { ok: false as const, error: "这条待办不是给你的" };
    if (t.status !== "待选") return { ok: false as const, error: "这条待办已经选过了" };
    if ("自己跟" in 选) {
      await tx.entRepeatTodo.update({ where: { id: t.id }, data: { status: "自己继续跟", decidedAt: 现在, nextRemindAt: null } });
      return { ok: true as const };
    }
    if (!选.邀请 || 选.邀请 === me.id) return { ok: false as const, error: "请选一位项目组员" };
    await tx.projectMember.upsert({ where: { projectId_userId: { projectId: t.projectId, userId: 选.邀请 } }, create: { projectId: t.projectId, userId: 选.邀请, roleId: null, inviteStatus: "JOINED", invitedById: me.id }, update: { inviteStatus: "JOINED" } });
    await tx.entRepeatTodo.update({ where: { id: t.id }, data: { status: "邀请协同", memberUserId: 选.邀请, decidedAt: 现在, nextRemindAt: null } });
    return { ok: true as const };
  }));
}

/** 钟上每分钟一次：没选的待办每 30 分钟提醒一次；满 90 分钟把负责人的直属上级加为项目组员、待办标「超时默认协同」，到此为止（没有下一步） */
export async function 扫重复咨询待办(现在: Date = new Date()): Promise<{ 提醒: number; 超时: number }> {
  if (!企业版()) return { 提醒: 0, 超时: 0 };
  const 待们 = await prisma.entRepeatTodo.findMany({ where: { status: "待选" } });
  if (!待们.length) return { 提醒: 0, 超时: 0 };
  const org = await 读组织();
  let 提醒 = 0, 超时 = 0;
  for (const t of 待们) {
    if (现在 >= t.dueAt) {
      const 上 = 直属上级of(org, t.ownerId);
      const n = await prisma.entRepeatTodo.updateMany({ where: { id: t.id, status: "待选" }, data: { status: "超时默认协同", memberUserId: 上, decidedAt: 现在, nextRemindAt: null } });
      if (!n.count) continue;
      超时++;
      if (上) {
        await prisma.projectMember.upsert({ where: { projectId_userId: { projectId: t.projectId, userId: 上 } }, create: { projectId: t.projectId, userId: 上, roleId: null, inviteStatus: "JOINED", invitedById: null }, update: { inviteStatus: "JOINED" } });
        await notify([上, t.ownerId], { kind: "重复咨询", title: "重复咨询超时默认协同：已把直属上级加为项目组员", body: "负责人 90 分钟内没选「自己继续跟 / 邀请协同」。", link: `/projects/${t.projectId}`, key: `repeat-todo-timeout:${t.id}` });
      }
    } else if (t.nextRemindAt && 现在 >= t.nextRemindAt) {
      const n = await prisma.entRepeatTodo.updateMany({ where: { id: t.id, status: "待选", remindCount: t.remindCount }, data: { remindCount: t.remindCount + 1, nextRemindAt: new Date(t.nextRemindAt.getTime() + 提醒间隔分钟 * 分钟) } });
      if (!n.count) continue;
      提醒++;
      await notify([t.ownerId], { kind: "重复咨询", title: "提醒：重复咨询待你选「自己继续跟」或「邀请协同」", body: "", link: "/projects/attach", key: `repeat-todo-remind:${t.id}:${t.remindCount + 1}` });
    }
  }
  return { 提醒, 超时 };
}

/** 同一号码 30 天内第二次新建：这个号码上一次新建（项目创建人 = 本人之外也算，按号码的联系人）的时刻；没有 = null */
export type 二次新建判定 = { 拦: false } | { 拦: true; 上次: Date; 已批准?: true };

export async function 判二次新建(号码值: string, 新建人: string, 现在: Date = new Date()): Promise<二次新建判定> {
  if (!企业版()) return { 拦: false };
  const 起 = new Date(现在.getTime() - 二次新建天数 * 24 * 60 * 60_000);
  // 上一次新建 = 同号码的联系人所在客户下最近建的项目（不含已删）；每个号码一条记录靠联系人的 phone
  const 上 = await 看全部(() => prisma.project.findFirst({ where: { deletedAt: null, createdAt: { gte: 起 }, customer: { OR: [{ phone: 号码值 }, { contacts: { some: { phone: 号码值 } } }] } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }));
  if (!上) return { 拦: false };
  const 批 = await prisma.entRepeatCreateGate.findFirst({ where: { numberValue: 号码值, userId: 新建人, status: "已批准", decidedAt: { gte: 起 } }, select: { id: true } });
  return 批 ? { 拦: false } : { 拦: true, 上次: 上.createdAt };
}

/** 拦下后转新建人的直属上级审批（没有上级直接给总管理）；同一人同一号码已有待审批的不重复建 */
export async function 提二次新建审批(新建人: { id: string; name: string }, 号码值: string, 上次: Date, payload: unknown): Promise<{ id: string; approverId: string | null }> {
  const 已有 = await prisma.entRepeatCreateGate.findFirst({ where: { numberValue: 号码值, userId: 新建人.id, status: "待审批" }, select: { id: true, approverId: true } });
  if (已有) return 已有;
  const org = await 读组织();
  const 上级 = 直属上级of(org, 新建人.id) ?? 挂靠下一位审批人(org, 新建人.id);
  const g = await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码值, userId: 新建人.id, payload: JSON.stringify(payload ?? {}).slice(0, 20000), prevAt: 上次, approverId: 上级 }, select: { id: true } });
  await notify([上级], { kind: "重复咨询", title: `${新建人.name} 30 天内再次新建同一号码，等你审批`, body: "", link: "/projects/attach", key: `repeat-create-gate:${g.id}` });
  return { id: g.id, approverId: 上级 };
}

/** 审批人（或到点后的总管理）批准 / 拒绝 */
export async function 审二次新建(me: { id: string }, gateId: string, 批: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const n = await prisma.entRepeatCreateGate.updateMany({ where: { id: gateId, approverId: me.id, status: "待审批" }, data: { status: 批 ? "已批准" : "已拒绝", decidedById: me.id, decidedAt: new Date() } });
  if (!n.count) return { ok: false, error: "这条审批不是给你的，或已经处理过了" };
  const g = await prisma.entRepeatCreateGate.findUnique({ where: { id: gateId }, select: { userId: true } });
  if (g) await notify([g.userId], { kind: "重复咨询", title: `30 天内再次新建同一号码的申请${批 ? "已批准，可以重新提交新建" : "被拒绝"}`, body: "", link: "/projects/new", key: `repeat-create-gate-done:${gateId}` });
  return { ok: true };
}

/** 钟上：待审批满 24 小时（从上次转的时刻算）往上转一级，到总管理为止（复用 挂靠下一位审批人） */
export async function 扫二次新建超时(现在: Date = new Date()): Promise<number> {
  if (!企业版()) return 0;
  const 们 = await prisma.entRepeatCreateGate.findMany({ where: { status: "待审批" } });
  if (!们.length) return 0;
  const org = await 读组织();
  let 转 = 0;
  for (const g of 们) {
    const 起 = g.escalatedAt ?? g.createdAt;
    if (现在.getTime() - 起.getTime() < 二次新建超时小时 * 60 * 分钟) continue;
    const 下 = 挂靠下一位审批人(org, g.approverId);
    if (!下 || 下 === g.approverId) continue;
    const n = await prisma.entRepeatCreateGate.updateMany({ where: { id: g.id, status: "待审批", approverId: g.approverId, escalatedAt: g.escalatedAt }, data: { approverId: 下, escalatedAt: 现在 } });
    if (!n.count) continue;
    转++;
    await notify([下], { kind: "重复咨询", title: "同一号码 30 天内再次新建的申请转给你审批（上一位 24 小时没处理）", body: "", link: "/projects/attach", key: `repeat-create-gate-up:${g.id}:${下}` });
  }
  return 转;
}
