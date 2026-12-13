/**
 * 冷项目满 180 天「负责人三选一」（1213A-cold180；M-公海-22 / 26；客户 E-908、E-989、E-1139 五）：结束项目 / 放回线索公海 / 继续跟。
 * 每一步依据（口径打架时以最晚的 Even 原话为准）：
 *   - 三选一的天数 = 组织规则 冷项目.三选一（默认 180，按项目没动静天数数，天数起点已含起算挪天 / 老项目摊开 0–9 天，见 读冷项目；不叠加）：E-908 一、E-1139 五（12-10）
 *   - 继续跟：下一次三选一推 30 天、最多 3 次：E-908 二（12-06）、E-982 二（12-07）；选继续跟不清冷标：M-公海-22
 *   - 3 次用完：卡只剩「结束项目 / 放回公海」，同时抄条线总管理：E-989 二（12-07，晚于 E-908「用完交条线总管理」）；原第 210 天推总管理那步取消：E-989 三
 *     （既有的 210 天推总管理提醒是 12-10 已上线的提醒部分，本件不动它，是否同步取消见交回「待问」）
 *   - 放回公海：直接进公海、不限量、不要审批：E-990 二（12-07）。本件不改放回规则，走现有 放回项目公海（现有额度 / 审批照旧），不一致处列「待问」
 *   - 结束：走现有手动结束规则（原因必填照旧）：E-908 一
 *   - 只有项目负责人本人能选，直属上级只读看见、不能代选；换人跟用项目转让：E-908 四
 *   - 选完结果只通知直属上级、并进当天一条汇总、不单发：E-908 三、M-公海-26
 * 开关：新功能开着(冷项目三选一开关)，没设 = 关。关着：读三选一卡直接回 null、不查库；动作直接拒。
 * 「继续跟」次数按冷一轮计：EntProjectCold.coldDay 和当前这轮冷日一致才认 deferCount；记沟通清冷后再冷是新一轮、从 0 起（口径没覆盖，列「待问」，建议如此）。
 */
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { recordAudit } from "@/lib/audit";
import { 新功能开着 } from "@/lib/capability";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { 能管项目 } from "@/lib/project/db";
import { 权限组织, 读组织 } from "./org";
import { 正在切换视图, 视图只读错误 } from "./view-as";
import { 项目跨线问题 } from "./owner-same-line";
import { 本人在职 } from "./tri-state-people";
import { 读冷项目 } from "./tri-state-detail";
import { 通知里的客户名 } from "./notice-mask";
import { 看全部 } from "@/lib/team-scope";

/** 开关键（模块常量，不进 能力表：进表现状模式永远关，见 capability-new-key-guard） */
export const 冷项目三选一开关 = "cold-choice-180";
export const 顺延天数 = 30;
export const 顺延上限 = 3;
export const 三选一审计前缀 = "冷项目三选一：";
export const 能再顺延 = (n: number): boolean => n < 顺延上限;

export const 冷档 = (规则: 组织规则) => 规则.三态.冷项目 ?? 默认三态规则.冷项目;
/** 第 n 次（已顺延 n 次）三选一卡出现的没动静天数 */
export const 三选一天 = (档: { 三选一?: number }, n: number): number => (档.三选一 ?? 默认三态规则.冷项目.三选一) + 顺延天数 * n;
/** 当前这一轮冷的起始日：现在往前推「没动静天数」（和 EntProjectCold.coldDay 同一把尺） */
export const 冷日of = (天: number, 现在: Date): string => beijingDay(new Date(现在.getTime() - 天 * 86400000));

export type 三选一卡 = {
  天: number; 已顺延: number;
  /** 还能不能点「继续跟」：用满 3 次后只剩结束 / 放回 */
  能继续跟: boolean;
  /** 继续跟还剩几次（卡上显示；客户端组件不直接引本文件的常量，免得把服务端代码打进浏览器包） */
  还剩: number;
  /** 用满 3 次：同时抄条线总管理（E-989 二） */
  抄总管理: boolean;
  /** 负责人本人才能点；上级 / 别人只读 */
  能选: boolean;
};

export async function 读顺延次数(projectId: string, 天: number, 现在: Date): Promise<number> {
  const 行 = await prisma.entProjectCold.findUnique({ where: { projectId }, select: { coldDay: true, deferCount: true } });
  return 行 && 行.coldDay === 冷日of(天, 现在) ? 行.deferCount : 0;
}

/**
 * 这个项目现在要不要出三选一卡（项目页 / 冷项目列表用）；不在条件内 = null。现在可注入。
 * 条件：开关开、线索 / 商机、没结局、不在公海、没删、客户没删 / 不在公海 / 活跃、有负责人且负责人在职（停用的由原直属上级安排，不出卡）、冷天数 >= 本次三选一天
 */
export async function 读三选一卡(projectId: string, 我: string, 现在: Date = new Date()): Promise<三选一卡 | null> {
  if (!新功能开着(冷项目三选一开关)) return null;
  const p = await prisma.project.findFirst({
    where: { id: String(projectId ?? ""), phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" }, customer: { deletedAt: null, pool: { is: null }, poolInvalidAt: null, entClock: { is: { state: "活跃" } } } },
    select: { id: true, ownerId: true },
  });
  if (!p) return null;
  if (!本人在职(await 读组织(), p.ownerId)) return null;
  const 天 = (await 读冷项目([p.id], 现在))[p.id];
  if (天 === undefined) return null;
  const n = await 读顺延次数(p.id, 天, 现在);
  if (n > 顺延上限 || 天 < 三选一天(冷档(await 生效组织规则()), n)) return null;
  return { 天, 已顺延: n, 能继续跟: 能再顺延(n), 还剩: Math.max(0, 顺延上限 - n), 抄总管理: !能再顺延(n), 能选: p.ownerId === 我 };
}

export type 继续跟结果 = { ok: true; 已顺延: number } | { ok: false; error: string };

/** 「继续跟」：开关开、非切换视图、只项目负责人本人（能管项目 = 非只读角色）、同线、卡出着；次数 +1，不清冷标；并发只算一次 */
export async function 冷项目继续跟(me: Parameters<typeof 能管项目>[0], projectId: string, 现在: Date = new Date()): Promise<继续跟结果> {
  if (!新功能开着(冷项目三选一开关)) return { ok: false, error: "冷项目三选一还没有开通" };
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { ownerId: true, pooledAt: true } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (p.ownerId !== me.id || !能管项目(me, p, await 权限组织())) return { ok: false, error: "只有项目负责人能选，换人跟请用项目转让" };
  const 跨线 = await 项目跨线问题(p.ownerId, [projectId], prisma);
  if (跨线) return { ok: false, error: 跨线 };
  const 卡 = await 读三选一卡(projectId, me.id, 现在);
  if (!卡) return { ok: false, error: "这个项目现在不用三选一，刷新看看" };
  if (!卡.能继续跟) return { ok: false, error: "已经顺延满 3 次，不能再继续跟，请选结束项目或放回公海" };
  const 冷日 = 冷日of(卡.天, 现在);
  const 新 = 卡.已顺延 + 1;
  const 已选过 = { ok: false as const, error: "刚刚已经选过了，刷新看看" };
  // 并发安全：只在「旧 coldDay + 旧次数」都没变时写一次，双击只算一次；轮次变了用旧 coldDay 做条件写新 coldDay + 次数 1
  const 行 = await prisma.entProjectCold.findUnique({ where: { projectId } });
  if (!行) { try { await prisma.entProjectCold.create({ data: { projectId, coldDay: 冷日, deferCount: 新 } }); } catch { return 已选过; } }
  else if (行.coldDay !== 冷日) { if ((await prisma.entProjectCold.updateMany({ where: { projectId, coldDay: 行.coldDay }, data: { coldDay: 冷日, deferCount: 1 } })).count !== 1) return 已选过; }
  else if ((await prisma.entProjectCold.updateMany({ where: { projectId, coldDay: 冷日, deferCount: 卡.已顺延 }, data: { deferCount: 新 } })).count !== 1) return 已选过;
  await 记三选一(me, projectId, "继续跟", `（第 ${新} 次，顺延 ${顺延天数} 天）`);
  return { ok: true, 已顺延: 新 };
}

/** 三选一审计（三个动作都记，次日汇总读它通知直属上级）。detail 带负责人 / 线 / 客户名 */
export async function 记三选一(me: Parameters<typeof 能管项目>[0], projectId: string, 选: "结束项目" | "放回公海" | "继续跟" | "放回公海（待上级审批）", 附 = ""): Promise<void> {
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customer: { select: { name: true, shortName: true, customerNo: true, bizLine: true } } } }));
  await recordAudit({
    user: me as never, action: "update", entity: "Project", entityId: projectId,
    summary: `${三选一审计前缀}项目「${p?.name ?? ""}」选了${选}${附}`,
    detail: { 三选一: 选, 负责人: me.id, 线: p?.customer.bizLine ?? null, 客户名: p ? 通知里的客户名(p.customer) : "" },
  });
}
