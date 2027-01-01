/**
 * 项目「进行中有下一步」给 AI 读的一份（T-0561 联动-B，F-085 延伸）：get_my_plans、get_watchlist、客户页智能总结共用，别各写各的。
 * 口径与日程页 / 红数一致：条件 = 进行中有下一步；北京今天 00:00 起按时间升序在前、逾期按时间降序在后；北京 00:00 的老数据显示按 08:30，
 * 「逾期」= 早于北京今天零点（北京 00:00–08:30 的老数据不算逾期，和红数同日历日口径）。
 * 看得到哪些项目：走带限定的 prisma（团队范围 / 软删由它补），再按战前速览同一套挡（市场进不了详情的 ∪ 被遮项目们 ∪ 能看项目不过的 ∪ 创建人只读看带豁免）；公海客户的项目名与下一步文字一律先过公海打码；非企业版一律空。
 * 读量：每段 findMany 最多「上限」行（默认 10）+ 两个 count，再一次可见性查询；不读全表。
 */
import { 给AI日期 } from "@/lib/ai-date";
import { 读离职交接批, 带交接痕 } from "@/lib/biz-core/offboard-trace";
import { prisma } from "@/lib/prisma";
import { 北京今天零点 } from "@/lib/roster-week";
import { 被遮项目们 } from "@/lib/biz-core/market-view-db"; import { 市场进不了详情的 } from "@/lib/biz-core/market-detail-db";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能看项目, 带已加入, 权限项目选 } from "@/lib/biz-core/permissions";
import { 创建人只读看带豁免 } from "@/lib/biz-core/pool-owner";
import { 抹联系方式 } from "@/lib/biz-core/scrub-contact";
import { 分段查 } from "@/lib/sql-chunk";
import { 开AI口 } from "@/lib/biz-core/pool-line-gate";
import { 进行中有下一步, 下一步墙钟 } from "@/lib/project-core/next-step-time";

export const AI项目下一步每段上限 = 10;

export type AI项目下一步 = { projectId: string; 项目: string; customerId: string; when: string; 下一步: string | null; overdue: boolean };
export type AI项目下一步结果 = { 今起: AI项目下一步[]; 逾期: AI项目下一步[]; 今起数: number; 逾期数: number };

const 空: AI项目下一步结果 = { 今起: [], 逾期: [], 今起数: 0, 逾期数: 0 };

export async function 取AI项目下一步(a: { 我: { id: string; role?: string | null }; now: Date; ownerId?: string; customerId?: string; 只逾期?: boolean; 上限?: number; 脱敏?: (s: string | null) => string | null }): Promise<AI项目下一步结果> {
  const 零点 = 北京今天零点(a.now);
  const 上限 = a.上限 ?? AI项目下一步每段上限;
  // 个人视角（给了 ownerId：「我的」计划 / 盯盘我名下）：客户在公海的项目不算（P-看-03，与 F-085 customer.pool is null 同口径）；待确认的共享项目借软删存在（EntShareConfirm），带限定的 prisma 已挡，这里再明写 deletedAt: null，在看已删时也不漏进来
  const 底 = { ...进行中有下一步, deletedAt: null, ...(a.ownerId ? { ownerId: a.ownerId, customer: { pool: { is: null } } } : {}), ...(a.customerId ? { customerId: a.customerId } : {}) };
  const 口 = await 开AI口(a.我); // 别线公海项目的下一步不取、不数（T-0803）
  const 取段 = (时间: object, 序: "asc" | "desc") => prisma.project.findMany({
    where: 口.项目({ ...底, ...时间 }), orderBy: [{ nextStepAt: 序 }, { id: 序 }], take: 上限,
    select: { id: true, name: true, customerId: true, nextStepAt: true, nextStepText: true, customer: { select: { pool: { select: { customerId: true } } } } },
  });
  const [今起行, 逾期行, 今起数, 逾期数] = await Promise.all([
    a.只逾期 ? [] : 取段({ nextStepAt: { gte: 零点 } }, "asc"),
    取段({ nextStepAt: { lt: 零点 } }, "desc"),
    a.只逾期 ? 0 : prisma.project.count({ where: 口.项目({ ...底, nextStepAt: { gte: 零点 } }) }),
    prisma.project.count({ where: 口.项目({ ...底, nextStepAt: { lt: 零点 } }) }),
  ]);
  const 行们 = [...今起行, ...逾期行];
  const ids = 行们.map((r) => r.id);
  // 同战前速览（prebrief.ts）的一套挡：部门市场成员 / 创建人只读 / 兼角色隔级建的项目，客户页上不当页签，也不送 AI
  const 进不了 = new Set<string>([...(await 市场进不了详情的(a.我.id, ids)), ...(await 被遮项目们(a.我, ids))]);
  if (ids.length) {
    const 权限行们 = await 分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, poolPrevOwnerId: true, ...权限项目选 } }));
    const 组织 = await 权限组织();
    const 权限行ids = new Set(权限行们.map((r) => r.id));
    for (const id of ids) if (!权限行ids.has(id)) 进不了.add(id);
    const 痕 = await 读离职交接批(组织, a.我.id, 权限行们); // T-0643
    for (const r of 权限行们) {
      const 行 = 带交接痕(带已加入(r), 痕);
      if (!能看项目(a.我, 行, 组织) || (await 创建人只读看带豁免(prisma, a.我, 行, 组织))) 进不了.add(r.id);
    }
  }
  // 公海客户的项目（团队范围会带出来）：项目名、下一步文字先过公海打码，外面传的脱敏再叠一层
  const 短 = (墙钟: string | null) => (墙钟 ? 给AI日期(墙钟, { 钟点: true, 今: a.now }) : "");
  const 转 = (r: (typeof 今起行)[number], overdue: boolean): AI项目下一步 => {
    const 公 = !!r.customer.pool;
    const 下一步 = 公海文字打码(r.nextStepText, 公);
    return { projectId: r.id, 项目: 公海文字打码(r.name, 公), customerId: r.customerId, when: 短(下一步墙钟(r.nextStepAt)), 下一步: a.脱敏 ? a.脱敏(下一步) : 下一步, overdue };
  };
  return { 今起: 今起行.filter((r) => !进不了.has(r.id)).map((r) => 转(r, false)), 逾期: 逾期行.filter((r) => !进不了.has(r.id)).map((r) => 转(r, true)), 今起数, 逾期数 };
}

/** 摆给 AI 的顺序同日程页：今起升序在前，逾期降序在后 */
export const 项目下一步合起来 = (r: AI项目下一步结果): AI项目下一步[] => [...r.今起, ...r.逾期];

/** 智能总结提示词里的「项目下一步」段：项目名与下一步文字再抹一道联系方式（同战前速览的「净」）；没有项目时给空串 */
export function 项目下一步提示段(项目们: readonly AI项目下一步[]): string {
  if (!项目们.length) return "";
  return `【项目下一步（项目上填的，北京时间）】\n${项目们.map((p) => `- ${抹联系方式(p.项目)}：${抹联系方式(p.下一步) ?? "（没写内容）"}（${p.when}${p.overdue ? "，已逾期" : ""}）`).join("\n")}\n\n`;
}
