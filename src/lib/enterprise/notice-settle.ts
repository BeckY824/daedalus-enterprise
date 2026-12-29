/**
 * 事情办成时，把相关人收到的、说这件事的未读消息标已读（12-29 联动）。按去重键认（键式同 notice-live.ts）。
 * 放在业务事务提交之后调；这里任何错都只记日志，绝不让原动作失败。只碰 EntNotice 的 readAt。
 * 只认「等你办」的键：结果类消息（apply-r:、legacy-transfer-done:、share-confirm:ok: 等）不动。
 * 反过来，办过的事被撤销、又要办了：同一件事那条清回未读（分不出是本人读的还是联动标的，一律恢复）。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 企业版 } from "./switch";
import { 合并行键前缀, 到期下一步了结 } from "./due-notice";
import { calendarDay } from "@/lib/schedule-date";
import { 看全部 } from "@/lib/team-scope";
import { 到期记号键前缀 } from "./notify";
import { 消息现况们, 查状态, 放回批段, 放回还等 } from "./notice-live";

export type 消息匹配 = { 键?: readonly string[]; 前缀?: readonly string[]; 人?: string };

async function 不连累(做: () => Promise<unknown>): Promise<void> {
  if (!企业版()) return;
  try {
    await 做();
  } catch (e) {
    console.warn("[消息联动] 标已读没做成：", e instanceof Error ? e.message : e);
  }
}

/** 批量更新，回标了几条；键和前缀都空就什么都不做（不能变成「全部标已读」） */
export async function 标这些已读(m: 消息匹配): Promise<number> {
  const 前缀条件 = (m.前缀 ?? []).map((p) => ({ dedupeKey: { startsWith: p } }));
  let 标了 = 0;
  const 写 = (where: Prisma.EntNoticeWhereInput) => prisma.entNotice.updateMany({ where: { readAt: null, ...(m.人 ? { userId: m.人 } : {}), ...where }, data: { readAt: new Date() } });
  await 不连累(async () => {
    标了 += (await 分段写(m.键 ?? [], (段) => 写({ dedupeKey: { in: 段 } }))).count;
    if (前缀条件.length) 标了 += (await 写({ OR: 前缀条件 })).count;
  });
  return 标了;
}

/** 分段更新把读过的清回未读；键空就什么都不做 */
export async function 恢复未读(键: readonly string[]): Promise<void> {
  if (!键.length) return;
  await 不连累(() => 分段写(键, (段) => prisma.entNotice.updateMany({ where: { readAt: { not: null }, dedupeKey: { in: 段 } }, data: { readAt: null } })));
}
/** 撤销退款确认 / 撤销结算把单恢复成待确认 */
export const 退款恢复 = (ids: readonly string[]) => 恢复未读(ids.map((x) => `refund-new:${x}`));
/** 发票作废，开票申请回到待开 */
export const 开票恢复 = (ids: readonly string[]) => 恢复未读(ids.map((x) => `invoice-ask:${x}`));

export const 邀请办结 = (项目: string, 人: string) => 标这些已读({ 前缀: [`invite:${项目}:${人}:`], 人 });
export const 入组办结 = (项目: string, 申请人: string) => 标这些已读({ 前缀: [`apply:${项目}:${申请人}:`] });
/** 办掉的行按批找：整批没有待审批的了才标（消息挂在首行上，批里哪一行的键都试） */
export async function 放回办结(ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await 不连累(async () => {
    const 状 = await 查状态([放回批段([...ids])]);
    const 键 = ids.flatMap((id) => { const 批 = 状("release", id); return 放回还等(批) ? [] : 批.map((r) => `release-cap:${r.x}`); });
    await 标这些已读({ 键: [...new Set(键)] });
  });
}
export const 划转办结 = (ids: readonly string[]) => 标这些已读({ 键: ids.map((x) => `legacy-transfer:${x}`) });
export const 开票办结 = (id: string) => 标这些已读({ 键: [`invoice-ask:${id}`] });
/** 重提了：这个项目以前退回的那几条（T-1557） */
export const 退回开票办结 = (项目: string) => 不连累(async () => {
  const 们 = await prisma.entInvoiceRequest.findMany({ where: { projectId: 项目, status: "已退回" }, select: { id: true } });
  await 标这些已读({ 键: 们.map((x) => `invoice-ask-return:${x.id}`) });
});
export const 退款办结 = (id: string) => 标这些已读({ 键: [`refund-new:${id}`] });
export const 重复办结 = (id: string) => 标这些已读({ 键: [`repeat-todo:${id}`], 前缀: [`repeat-todo-remind:${id}:`] });
/** 裁定：催裁定的那些。手工退回做完：连「请系统管理员手工退回」一起 */
export const 异议办结 = (ids: readonly string[], 含手工 = false) => 标这些已读({
  键: ids.flatMap((x) => [`objection:${x}`, ...(含手工 ? [`objection-hand:${x}`] : [])]),
  前缀: ids.map((x) => `objection-remind:${x}:`),
});
/** 合并申请：给了人 = 他自己同意了；没给 = 整张结束。只标「要你同意」那条，升级、结束是告知不动 */
export const 合并办结 = (id: string, 人?: string) => 标这些已读({ 键: [`merge-req:${id}:收到`], 人 });
/** 只标要他回的（发起、追问）；关闭、回复等本人看 */
export const 主题办结 = (主题: string, 人: string) => 标这些已读({ 键: [`coach-topic:${主题}:发起`], 前缀: [`coach-topic:${主题}:发起:`, `coach-topic:${主题}:追问:`], 人 });
/** 分给我的这条线索处理掉了（豁免） */
export const 线索办结 = (项目: string, 人: string) => 标这些已读({ 前缀: [`assign:auto:${项目}:`, `assign:manual:${项目}:`, `project-assign:${项目}:`], 人 });
export const 认领办结 = (项目: string) => 标这些已读({ 前缀: [`verify:${项目}:销售认领:`] });

/** 删除申请：一条消息管一批，整批都不在「待处理」了才标（和哪几条刚处理无关，一查一改） */
export async function 删除办结(): Promise<void> {
  await 不连累(async () => {
    const 未读 = await prisma.entNotice.findMany({ where: { readAt: null, dedupeKey: { startsWith: "delete-request:" } }, select: { dedupeKey: true } });
    if (!未读.length) return;
    const 批们 = [...new Set(未读.map((r) => r.dedupeKey.slice("delete-request:".length)))];
    const 还等 = await 分段查(批们, (段) => prisma.entDeleteRequest.findMany({ where: { batchId: { in: 段 }, status: "待处理" }, select: { batchId: true } }));
    const 等 = new Set(还等.map((r) => r.batchId));
    await 标这些已读({ 键: 批们.filter((b) => !等.has(b)).map((b) => `delete-request:${b}`) });
  });
}

/** 分错业务线：处理完（同意、退回、撤回、作废）的，催确认的在所有人那里都标已读（T-0435） */
export async function 分错线办结(): Promise<void> {
  await 不连累(async () => {
    const 未读 = await prisma.entNotice.findMany({ where: { readAt: null, OR: [{ dedupeKey: { startsWith: "line-fix:" } }, { dedupeKey: { startsWith: "line-fix-remind:" } }] }, select: { dedupeKey: true } });
    if (!未读.length) return;
    const 号 = (k: string) => k.slice(k.indexOf(":") + 1);
    const 还等 = new Set((await 分段查([...new Set(未读.map((r) => 号(r.dedupeKey)))], (段) => prisma.entLineFix.findMany({ where: { id: { in: 段 }, OR: [{ status: "待确认" }, { status: "处理中" }] }, select: { id: true } }))).map((r) => r.id));
    await 标这些已读({ 键: [...new Set(未读.map((r) => r.dedupeKey))].filter((k) => !还等.has(号(k))) });
  });
}

/** 共享确认：这个项目没有待确认的了，催确认的全标；还有别人没确认，只标办的这位 */
export async function 共享办结(项目: string, 人?: string): Promise<void> {
  await 不连累(async () => {
    const 还等 = await prisma.entShareConfirm.count({ where: { projectId: 项目, state: "待确认" } });
    if (!还等) await 标这些已读({ 键: [`share-confirm:remind:${项目}`], 前缀: [`share-confirm:ask:${项目}:`] });
    else if (人) await 标这些已读({ 键: [`share-confirm:ask:${项目}:${人}`] });
  });
}

/** 改计划时只有日期变了才算改期（只改主题、钟点不动提醒） */
export const 计划日期变了 = (原: { plannedOn: string | null; plannedAt: Date }, 新: { on: string | null; at: Date }) =>
  (原.plannedOn ?? calendarDay(原.plannedAt)) !== (新.on ?? calendarDay(新.at));

/** 项目下一步改期 / 清掉 / 项目结束：已经不是现在这件事的下一步提醒标已读（和消息现况同一份判定）。按项目现在的 nextStepAt 算，多调不误标 */
export async function 下一步办结(项目ids: readonly string[]): Promise<void> {
  if (!项目ids.length) return;
  await 不连累(async () => {
    const 前缀 = 项目ids.flatMap((id) => [`due:next:${id}:`, `overdue:next:${id}:`]);
    if (!前缀.length) return;
    const 未读 = await prisma.entNotice.findMany({ where: { readAt: null, OR: 前缀.map((p) => ({ dedupeKey: { startsWith: p } })) }, select: { dedupeKey: true } });
    if (!未读.length) return;
    const 项目 = await 看全部(() => 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, result: true, nextStepAt: true } })));
    const 键 = 未读.map((r) => r.dedupeKey).filter((k) => {
      const [, , id, 日] = k.split(":");
      const p = 项目.find((x) => x.id === id);
      return p && 到期下一步了结(p, 日);
    });
    await 标这些已读({ 键: [...new Set(键)] });
  });
}

/** 记号行的时刻 = 并进哪天那行合并提醒 */
const 合并键 = (建: Date) => `${合并行键前缀}${calendarDay(建)}`;

/** 跟进计划完成 / 改期 / 删掉：单条提醒按键标；按天合并的那行，看主人那天名下是不是都了结了（和消息现况同一份判定） */
export async function 计划办结(计划ids: readonly string[], 现在: Date = new Date()): Promise<void> {
  if (!计划ids.length) return;
  await 标这些已读({ 前缀: 计划ids.flatMap((id) => [`due:plan:${id}:`, `overdue:plan:${id}:`]) });
  await 不连累(async () => {
    // 删掉的计划查不到主人：按单条记号行认这条计划提醒过谁、并进了哪几天，只判那几天
    const 记号前缀 = 计划ids.flatMap((id) => [`dueitem:due:plan:${id}:`, `dueitem:overdue:plan:${id}:`]);
    if (!记号前缀.length) return;
    const 记 = await prisma.entNotice.findMany({ where: { OR: 记号前缀.map((p) => ({ dedupeKey: { startsWith: p } })) }, select: { userId: true, createdAt: true } });
    for (const userId of new Set(记.map((r) => r.userId))) {
      const 那几天 = [...new Set(记.filter((r) => r.userId === userId).map((r) => 合并键(r.createdAt)))];
      const 行 = await 分段查(那几天, (段) => prisma.entNotice.findMany({ where: { userId, readAt: null, dedupeKey: { in: 段 } }, select: { id: true, createdAt: true } }));
      if (!行.length) continue;
      const 况 = await 消息现况们({ id: userId, role: "" }, 行, 现在);
      // 带上判之前读到的 createdAt：判完到写之间又并进一条新到期（顶新 createdAt、重标未读）就不盖
      const 了 = 行.filter((r) => 况[r.id]?.态 === "已办").map((r) => ({ id: r.id, createdAt: r.createdAt }));
      if (了.length) await prisma.entNotice.updateMany({ where: { OR: 了, readAt: null }, data: { readAt: new Date() } });
    }
  });
}

/** 撤销完成、改期改回去：计划现在这个日子提醒过的那几条（单条和当天合并行）清回未读；没提醒过的日子什么都不动 */
export async function 计划恢复(计划ids: readonly string[]): Promise<void> {
  if (!计划ids.length) return;
  await 不连累(async () => {
    const 们 = await 看全部(() => 分段查(计划ids, (段) => prisma.followPlan.findMany({ where: { id: { in: 段 }, done: false }, select: { id: true, plannedOn: true, plannedAt: true } })));
    const 键 = 们.flatMap((p) => {
      const 日 = p.plannedOn ?? calendarDay(p.plannedAt);
      return [`due:plan:${p.id}:${日}`, `overdue:plan:${p.id}:${日}`];
    });
    if (!键.length) return;
    await 恢复未读(键);
    const 记 = await 分段查(键.map((k) => `${到期记号键前缀}${k}`), (段) => prisma.entNotice.findMany({ where: { dedupeKey: { in: 段 } }, select: { userId: true, createdAt: true } }));
    if (记.length) await prisma.entNotice.updateMany({ where: { readAt: { not: null }, OR: 记.map((r) => ({ userId: r.userId, dedupeKey: 合并键(r.createdAt) })) }, data: { readAt: null } });
  });
}
