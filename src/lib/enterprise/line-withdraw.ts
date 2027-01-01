/**
 * 条线总管理撤回本线同事发起的客户转让（P-转-59，E-881 二）。
 *
 *   - 谁能：条线总管理（设了业务线的 director），且发起这次转让的人在他这条线；别线、非条线总管理不行
 *   - 理由必填（空白不算）；留操作日志（理由、操作人身份），通知发起人和接手方（文案带理由）
 *   - 转让已生效、接手方转让之后记过一条有效沟通（口径同 M-公海-42，是有效沟通：任务提醒、同号留痕、空的占位的不算）→ 不许撤，只能反向再转一次
 *   - 撤成之后次数和钟照 M-公海-48（删被撤的换负责人记录 → 记撤销转让，含 7 天「转—撤—转」护栏）
 *   - 条线总管理本人发起的转让不走这个入口（提示请用撤销），免得绕开发起人自撤的时限
 *   - 发起人自己撤销（撤销改负责人）不动：是否也受有效沟通约束没定（X-188）
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 算市场转客户 } from "./market-transfer";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 能力 } from "@/lib/capability";
import { 权限组织 } from "@/lib/biz-core/org";
import { 条线的线 } from "@/lib/biz-core/line-viewer";
import { 是有效沟通 } from "@/lib/biz-core/effective-follow";
import { 读沟通附件们 } from "./tri-state-db"; import { 读占位词 } from "@/lib/biz-core/judge-words";

export const 理由上限 = 200;
export const 自发起话 = "自己发起的转让请用撤销";
export const 非同事转让话 = "不是同事发起的转让";
export const 市场转客户话 = "市场转客户的转让请反向再转";
export const 原负责人停用话 = "原负责人已停用，不能撤回；请直接再转";
export const 接手方在跟进话 = "接手方已在跟进，不能撤回，可反向再转";

export type 撤回判定 =
  | { ok: true; 记录id: string; 原负责人: string; 接手方: string; 发起人: string; 转让时刻: Date }
  | { ok: false; error: string; 自发起?: true };

/** 发起人在哪条线：在职读成员表，停用的读 EntMember.line（转让已生效、待生效交接共用一套判法） */
export async function 发起人的线(org: NonNullable<Awaited<ReturnType<typeof 权限组织>>>, userId: string): Promise<string | null> {
  if (org.成员.has(userId)) return org.成员.get(userId)?.line ?? null;
  return org.停用的?.has(userId) ? ((await prisma.entMember.findUnique({ where: { userId }, select: { line: true } }))?.line ?? null) : null;
}

/** 本线已停用的成员 id（待确认的交接列表把他们发起的也算进来） */
export async function 本线停用成员(org: NonNullable<Awaited<ReturnType<typeof 权限组织>>>, 线: string): Promise<string[]> {
  if (!org.停用的?.size) return [];
  return (await prisma.entMember.findMany({ where: { line: 线 }, select: { userId: true } })).map((m) => m.userId).filter((id) => org.停用的!.has(id));
}

/** 这位客户最近那条换负责人记录若是「转让」且客户还归接手方：返回它；否则说原因 */
export async function 能撤回的转让(me: { id: string }, customerId: string, 理由?: string | null, 现在: Date = new Date()): Promise<撤回判定> {
  const org = await 权限组织();
  const 我的线 = org ? 条线的线(org, me.id) : null;
  if (!org || !我的线) return { ok: false, error: "只有条线总管理能撤回本线同事发起的转让" };
  const 客 = await 看全部(() => prisma.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } }));
  if (!客) return { ok: false, error: "找不到这位客户" };
  const 最近 = await 看全部(() => prisma.customerOwnerLog.findFirst({ where: { customerId }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, kind: true, userId: true, fromOwnerId: true, toOwnerId: true, at: true } }));
  if (!最近 || 最近.kind !== "assign" || !最近.fromOwnerId || !最近.toOwnerId) return { ok: false, error: "最近一次换负责人不是转让，没有可撤回的转让" };
  if (客.pool || 客.salesOwnerId !== 最近.toOwnerId) return { ok: false, error: "这位客户的负责人之后又变过，不能撤回；请直接再转" };
  if (最近.userId === me.id) return { ok: false, error: 自发起话, 自发起: true };
  // 发起人已停用也照样能撤：成员表只收在职的，停用的人按他成员行上的业务线算
  const 发起线 = await 发起人的线(org, 最近.userId);
  if (发起线 !== 我的线) return { ok: false, error: "这次转让不是本线同事发起的，不能撤回" };
  // 市场转客户（原负责人是市场、接手方是销售）：转让时项目状态（待分配时刻、分配方式、推进的节点）也动过，这里不重建，只能反向再转
  if (算市场转客户(org, { salesOwnerId: 最近.fromOwnerId, pool: null }, 最近.toOwnerId)) return { ok: false, error: 市场转客户话 };
  const 回 = await prisma.user.findFirst({ where: { id: 最近.fromOwnerId }, select: { active: true, email: true } });
  // 原负责人是「无负责人占位」账号（公海里的客户被领 / 分走）：不是同事发起的转让，不撤
  if (回?.email === 无负责人占位邮箱) return { ok: false, error: 非同事转让话 };
  if (!回?.active) return { ok: false, error: 原负责人停用话 };
  if (理由 !== undefined && !(理由 ?? "").trim()) return { ok: false, error: "撤回要写理由" };
  if (await 接手方已有效沟通(customerId, 最近.toOwnerId, 最近.at, 现在)) return { ok: false, error: 接手方在跟进话 };
  return { ok: true, 记录id: 最近.id, 原负责人: 最近.fromOwnerId, 接手方: 最近.toOwnerId, 发起人: 最近.userId, 转让时刻: 最近.at };
}

/** 接手方在转让之后（晚于转让那一刻、不晚于现在）记过有效沟通：跟 负责人跟过的 同一把尺（是有效沟通） */
export async function 接手方已有效沟通(customerId: string, 接手方: string, 转让时刻: Date, 现在: Date, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<boolean> {
  const 们 = await db.followUp.findMany({
    where: { customerId, ownerId: 接手方, deletedAt: null, createdAt: { gt: 转让时刻, lte: 现在 } },
    select: { id: true, type: true, title: true, content: true, createdAt: true, dup: { select: { followUpId: true } }, projectNode: { select: { node: true } } },
  });
  if (!们.length) return false;
  const 词 = await 读占位词(db);
  const 附件们 = await 读沟通附件们(们.map((f) => f.id), 词, db);
  return 们.some((f) => 是有效沟通({ ...f, 附件: 附件们.get(f.id) }, f.projectNode?.node, 词));
}

/** 条线总管理能不能撤回这笔待生效的转让交接：转让类、发起人在他这条线（别线、离职交接不行）。回 null = 能，否则是原因 */
export async function 线撤交接不能(me: { id: string }, h: { kind: string; byUserId: string }): Promise<string | null> {
  const org = await 权限组织();
  const 我的线 = org ? 条线的线(org, me.id) : null;
  if (!org || !我的线 || h.kind !== "转让") return "只有发起人或总管理能撤回";
  if (h.byUserId === me.id) return 自发起话;
  return (await 发起人的线(org, h.byUserId)) === 我的线 ? null : "这笔交接不是本线同事发起的，不能撤回";
}

/**
 * 客户详情页「变更记录」里「撤回」入口的判定（P-转-59 三）：页面服务端调，结果经 prop 传给界面。
 *   - 不是条线总管理、或最近一次换负责人不是转让（assign）→ null，界面什么都不摆（销售、销售管理、发起人、接手方都是 null）
 *   - 条线总管理：可撤 { 可撤: true }；不可撤 { 可撤: false, 原因 }（原因用 能撤回的转让 的话，不另写一套）
 */
export async function 详情页撤回入口(me: { id: string }, customerId: string, 最近kind: string | undefined, 现在: Date = new Date()): Promise<{ 可撤: boolean; 原因?: string } | null> {
  if (最近kind !== "assign") return null;
  if (!能力("customer-pool")) return null; // 与动作 条线撤回转让 同一判断：能力关时不摆入口
  const org = await 权限组织();
  if (!org || !条线的线(org, me.id)) return null;
  const 判 = await 能撤回的转让(me, customerId, undefined, 现在);
  if (!判.ok && 判.自发起) return null;
  return 判.ok ? { 可撤: true } : { 可撤: false, 原因: 判.error };
}
