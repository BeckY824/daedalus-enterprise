/**
 * 项目「进行中有下一步」给 AI 读的一份（T-0561 联动-B，F-085 延伸）：get_my_plans、get_watchlist、客户页智能总结共用，别各写各的。
 * 口径与日程页 / 红数一致：条件 = 进行中有下一步；北京今天 00:00 起按时间升序在前、逾期按时间降序在后；北京 00:00 的老数据显示按 08:30，
 * 「逾期」= 早于北京今天零点（北京 00:00–08:30 的老数据不算逾期，和红数同日历日口径）。
 * 看得到哪些项目：走带限定的 prisma（团队范围 / 软删由它补），再剔掉市场进不了详情的；非企业版一律空。
 * 读量：每段 findMany 最多「上限」行（默认 10）+ 两个 count，再一次可见性查询；不读全表。
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 北京今天零点 } from "@/lib/roster-week";
import { 市场进不了详情的 } from "@/lib/enterprise/market-view-db";
import { 进行中有下一步, 下一步墙钟 } from "./next-step-time";

export const AI项目下一步每段上限 = 10;

export type AI项目下一步 = { projectId: string; 项目: string; customerId: string; when: string; 下一步: string | null; overdue: boolean };
export type AI项目下一步结果 = { 今起: AI项目下一步[]; 逾期: AI项目下一步[]; 今起数: number; 逾期数: number };

const 空: AI项目下一步结果 = { 今起: [], 逾期: [], 今起数: 0, 逾期数: 0 };

export async function 取AI项目下一步(a: { 我: string; now: Date; ownerId?: string; customerId?: string; 只逾期?: boolean; 上限?: number; 脱敏?: (s: string | null) => string | null }): Promise<AI项目下一步结果> {
  if (!企业版()) return 空;
  const 零点 = 北京今天零点(a.now);
  const 上限 = a.上限 ?? AI项目下一步每段上限;
  // 个人视角（给了 ownerId：「我的」计划 / 盯盘我名下）：客户在公海的项目不算（P-看-03，与 F-085 customer.pool is null 同口径）；待确认的共享项目借软删存在（EntShareConfirm），带限定的 prisma 已挡，这里再明写 deletedAt: null，在看已删时也不漏进来
  const 底 = { ...进行中有下一步, deletedAt: null, ...(a.ownerId ? { ownerId: a.ownerId, customer: { pool: { is: null } } } : {}), ...(a.customerId ? { customerId: a.customerId } : {}) };
  const 取段 = (时间: object, 序: "asc" | "desc") => prisma.project.findMany({
    where: { ...底, ...时间 }, orderBy: [{ nextStepAt: 序 }, { id: 序 }], take: 上限,
    select: { id: true, name: true, customerId: true, nextStepAt: true, nextStepText: true },
  });
  const [今起行, 逾期行, 今起数, 逾期数] = await Promise.all([
    a.只逾期 ? [] : 取段({ nextStepAt: { gte: 零点 } }, "asc"),
    取段({ nextStepAt: { lt: 零点 } }, "desc"),
    a.只逾期 ? 0 : prisma.project.count({ where: { ...底, nextStepAt: { gte: 零点 } } }),
    prisma.project.count({ where: { ...底, nextStepAt: { lt: 零点 } } }),
  ]);
  const 进不了 = await 市场进不了详情的(a.我, [...今起行, ...逾期行].map((r) => r.id));
  const 转 = (r: (typeof 今起行)[number], overdue: boolean): AI项目下一步 => ({
    projectId: r.id, 项目: r.name, customerId: r.customerId, when: (下一步墙钟(r.nextStepAt) ?? "").slice(5),
    下一步: a.脱敏 ? a.脱敏(r.nextStepText) : r.nextStepText, overdue,
  });
  return { 今起: 今起行.filter((r) => !进不了.has(r.id)).map((r) => 转(r, false)), 逾期: 逾期行.filter((r) => !进不了.has(r.id)).map((r) => 转(r, true)), 今起数, 逾期数 };
}

/** 摆给 AI 的顺序同日程页：今起升序在前，逾期降序在后 */
export const 项目下一步合起来 = (r: AI项目下一步结果): AI项目下一步[] => [...r.今起, ...r.逾期];
