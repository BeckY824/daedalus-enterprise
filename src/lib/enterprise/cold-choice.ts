/**
 * 冷项目满 43 天「负责人三选一」（1214A-cold-21-43，E-1275 2B 改回 21 到 43 天，取代 1213A 的 180 天；M-公海-22 / 26；客户 E-908、E-989、E-1139 五）：结束项目 / 放回线索公海 / 继续跟。
 * 每一步依据（口径打架时以最晚的 Even 原话为准）：
 *   - 三选一的天数 = cold-days.ts 的 冷项目新天数.三选一（43，按项目没动静天数数，起点 = 客户回收起点，见 读冷项目；开关没开 = 整件事关着，不读组织规则里的 180）：E-908 一、E-1139 五（12-10）
 *   - 继续跟：从「选的那天」起推满 30 天（下次出卡的没动静天数 = 选那天的没动静天数 + 30，存在 EntProjectCold.deferNext）、最多 3 次：E-908 二（12-06）、E-982 二（12-07）；选继续跟不清冷标：M-公海-22。
 *     第 215 天选 → 第 244 天不出、第 245 天出；第 300 天选只扣 1 次。卡 / 列表 / 汇总三处共用 本轮三选一（一个函数）
 *   - 推的那 30 天里负责人和直属上级都不再收这个项目的冷项目提醒（总控 12-13）；换负责人：次数接着算（按项目存，不按人）；驻场暂缓、离职交接中的客户：卡、列表、汇总同一判断不出
 *   - 3 次用完：卡只剩「结束项目 / 放回公海」，同时抄条线总管理：E-989 二（12-07，晚于 E-908「用完交条线总管理」）；原推总管理那步取消：E-989 三
 *     （开关开着时推总管理那档不再发，用满 3 次那一行抄条线总管理；开关关着照旧）
 *   - 第 43 天客户同日进公海的，项目跟客户一起进，不出卡（E-1279 1A，见 cold-same-day.ts）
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
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 默认三态规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 权限组织, 读组织 } from "@/lib/biz-core/org";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 正在切换视图, 视图只读错误 } from "@/lib/biz-core/view-as";
import { 项目跨线问题 } from "@/lib/biz-core/owner-same-line";
import { 催办线, 本人在职 } from "@/lib/biz-core/tri-state-people";
import { 读驻场暂缓, 客户在暂缓, 现在暂缓中们 } from "./tri-state-onsite";
import { 离职交接中的 } from "./tri-state-db";
import { 成交条件满足, type 三态项目 } from "@/lib/biz-core/tri-state";
import { 是仅记录用 } from "@/lib/project-core/system-created";
import { 读冷项目们 } from "./tri-state-detail";
import { 通知里的客户名 } from "@/lib/biz-core/notice-mask";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 等复核的 } from "@/lib/project-core/lead-verify-guard";
import { 冷档of, 冷项目新口径开关, 冷项目客户条件 } from "./cold-days";
import { 同日进公海的项目们, 到档起日 } from "./cold-same-day";

/** 开关键（已登记能力表，T-0818） */
export const 冷项目三选一开关 = 冷项目新口径开关;
export const 顺延天数 = 30;
export const 顺延上限 = 3;
export const 三选一审计前缀 = "冷项目三选一：";
/** 客户名对看不到这家客户的人的写法：冷项目列表和每日汇总同一个（列表原来写空、画「—」） */
export const 看不到客户写法 = "—";
export const 能再顺延 = (n: number): boolean => n < 顺延上限;

export const 冷档 = (规则: 组织规则) => 冷档of(规则);
/** 当前这一轮冷的起始日：现在往前推「没动静天数」（和 EntProjectCold.coldDay 同一把尺） */
export const 冷日of = (天: number, 现在: Date): string => beijingDay(new Date(现在.getTime() - 天 * 86400000));

/** 旁表一行里三选一要用的三个字段 */
export type 冷轮 = { coldDay: string; deferCount: number; deferNext: number | null };
/**
 * 卡 / 列表 / 汇总三处共用的唯一一个算法：这个项目（现在没动静 天 天）这一轮冷已经选过几次继续跟（n），下一次三选一卡从没动静第几天出（起）。
 * 没选过 / 旧轮的次数不认（coldDay 对不上当前这轮冷日 = 新一轮、从 0 起、起 = 组织规则的三选一天数）；选过 = 起 = 选那天记下的 deferNext（选那天的没动静天数 + 30）。
 * 老行没有 deferNext（不会出现：迁移没上线前没有数据）按 档 + 30 × n 兜底。
 */
export function 本轮三选一(档: { 三选一?: number }, 轮: 冷轮 | null | undefined, 天: number, 现在: Date, 动静日?: string): { n: number; 起: number } {
  const 底 = 档.三选一 ?? 默认三态规则.冷项目.三选一;
  // 新口径认轮次按项目自己最近一次动静日（暂缓顺延、改起算、客户合并换起点都不挪它；换负责人归零、公海领取会挪它 = 次数从 0 起）；没传 = 老算法
  if (!轮 || 轮.coldDay !== (动静日 ?? 冷日of(天, 现在)) || 轮.deferCount <= 0) return { n: 0, 起: 底 };
  return { n: 轮.deferCount, 起: 轮.deferNext ?? 底 + 顺延天数 * 轮.deferCount };
}
/** 选继续跟之后，下次出卡的没动静天数：从选的那天起推满 30 天 */
export const 顺延后起 = (选那天的天: number): number => 选那天的天 + 顺延天数;

/**
 * 卡、列表、汇总同一个「这个客户的冷项目暂时不出」判断（驻场暂缓中、离职交接中，同冷项目分档 E-671）。
 * 驻场暂缓看客户负责人（不是项目负责人）。回：不出的客户 id 集合。关着时间一次只读一遍存档，没有暂缓也没有交接不多查
 */
export async function 暂不出的客户们(项目们: readonly { customerId: string; customer: { salesOwnerId: string | null } }[], 现在: Date): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!项目们.length) return 出;
  const 客户ids = [...new Set(项目们.map((p) => p.customerId))];
  for (const id of await 离职交接中的(prisma, 客户ids)) 出.add(id);
  const 存 = await 读驻场暂缓();
  const 今 = beijingDay(现在);
  if (现在暂缓中们(存, 今).length > 0) for (const p of 项目们) if (客户在暂缓(存, 今, p.customer.salesOwnerId, p.customerId)) 出.add(p.customerId);
  return 出;
}

/**
 * 卡、列表、汇总同一个「线索验证没走完」判断（T-0884）：等复核（市场复核 / 总管理终判）、复核有结果等负责人处理（销售终验 / 认领）时，
 * 结束和放回都被 等复核拦 拦着，三选一没得选，先不出；验证走完（pending 清空）项目还冷的照常出。回 项目 id → 列表「现在哪个节点」那句
 */
export async function 验证中的项目们(ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const 行 = await 分段查([...ids], (段) => 看全部(() => prisma.entLeadVerify.findMany({ where: { projectId: { in: 段 }, pending: { not: null } }, select: { projectId: true, pending: true } })));
  return new Map(行.map((v) => [v.projectId, (等复核的 as readonly string[]).includes(v.pending!) ? "已送复核，等复核结果" : "复核有结果了，等负责人在「线索验证」里处理"]));
}

/**
 * 结束这个项目后这家客户会不会按成交客户算（E-909）：结束的是名下最后一个没结束的项目、客户又曾有订单做完。
 * 判断复用现有成交条件（成交条件满足，M-公海-21 / M-公海-22）；客户钟已经记过成交（dealDay）的不再提示。回 N = 组织规则「成交 · 活跃段」（N 天没动静才进沉睡待定），不满足回 null
 */
export async function 结束后成交天(projectId: string, 规则: 组织规则): Promise<number | null> {
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true, customer: { select: { entClock: { select: { dealDay: true } } } } } }));
  if (!p || p.customer.entClock?.dealDay) return null;
  const 们 = await 看全部(() => prisma.project.findMany({ where: { customerId: p.customerId, deletedAt: null, pooledAt: null }, select: { id: true, phase: true, result: true, source: true, node: true } }));
  const 假设: 三态项目[] = 们.map((x) => {
    const 基 = { 阶段: x.phase as 三态项目["阶段"], 业务线: null as never, ...(是仅记录用(x) ? { 仅记录用: true as const } : {}) };
    return x.id === projectId || x.result ? { ...基, 结束: true as const, 结束日: "" } : { ...基, 结束: false as const };
  });
  return 成交条件满足(假设) ? 规则.三态.成交.活跃段 : null;
}

export type 三选一卡 = {
  天: number; 已顺延: number;
  /** 还能不能点「继续跟」：用满 3 次后只剩结束 / 放回 */
  能继续跟: boolean;
  /** 继续跟还剩几次（卡上显示；客户端组件不直接引本文件的常量，免得把服务端代码打进浏览器包） */
  还剩: number;
  /** 用满 3 次：同时抄条线总管理（E-989 二） */
  抄总管理: boolean;
  /** 这一轮的标记（项目自己的动静日），继续跟存它认轮次 */
  轮日: string;
  /** 负责人本人才能点；上级 / 别人只读 */
  能选: boolean;
  /** 能选但现在点不了的原因（切换视图只读、只读角色正好是负责人）：三个按钮变灰、旁边写这一句；null = 能点 */
  不能点原因: string | null;
  /** 结束这个项目后这家客户按成交客户算、N 天没动静才进沉睡待定（E-909）；不适用 null */
  结束后成交天: number | null;
};

export async function 读本轮(projectId: string, 天: number, 现在: Date, 档: { 三选一?: number }, 动静日?: string): Promise<{ n: number; 起: number; 轮: 冷轮 | null }> {
  const 轮 = await prisma.entProjectCold.findUnique({ where: { projectId }, select: { coldDay: true, deferCount: true, deferNext: true } });
  return { ...本轮三选一(档, 轮, 天, 现在, 动静日), 轮 };
}

/**
 * 这个项目现在要不要出三选一卡（项目页 / 冷项目列表用）；不在条件内 = null。现在可注入。
 * 条件：开关开、线索 / 商机、没结局、不在公海、没删、客户没删 / 不在公海 / 活跃、有负责人且负责人在职（停用的由原直属上级安排，不出卡）、客户不在驻场暂缓 / 离职交接中、线索验证没在走、冷天数 >= 本次出卡天数
 */
export async function 读三选一卡(projectId: string, 我: string, 现在: Date = new Date()): Promise<三选一卡 | null> {
  if (!新功能开着(冷项目三选一开关)) return null;
  const p = await prisma.project.findFirst({
    where: { id: String(projectId ?? ""), phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" }, customer: 冷项目客户条件() },
    select: { id: true, ownerId: true, customerId: true, pooledAt: true, customer: { select: { salesOwnerId: true } } },
  });
  if (!p) return null;
  if (!本人在职(await 读组织(), p.ownerId)) return null;
  if ((await 暂不出的客户们([p], 现在)).has(p.customerId)) return null;
  const 冷 = (await 读冷项目们([p.id], 现在))[p.id];
  if (!冷) return null;
  const 天 = 冷.天;
  const 规则 = await 生效组织规则();
  const { n, 起 } = await 读本轮(p.id, 天, 现在, 冷档(规则), 冷.动静日);
  if (n > 顺延上限 || 天 < 起) return null;
  if ((await 验证中的项目们([p.id])).has(p.id)) return null;
  // 客户同一天进公海的，项目跟客户一起进，不用选（E-1279 1A）
  if ((await 同日进公海的项目们([{ id: p.id, customerId: p.customerId, 起日: 到档起日(beijingDay(现在), 天, 起) }], 现在)).has(p.id)) return null;
  const 能选 = p.ownerId === 我;
  let 不能点原因: string | null = null;
  if (能选) {
    if (await 正在切换视图()) 不能点原因 = new 视图只读错误().message;
    else {
      const me = await prisma.user.findUnique({ where: { id: 我 } });
      if (!me || !能管项目(me, p, await 权限组织())) 不能点原因 = 只看换话(await 权限组织(), 我, "你的角色是只读，不能操作冷项目");
    }
  }
  return { 天, 已顺延: n, 轮日: 冷.动静日, 能继续跟: 能再顺延(n), 还剩: Math.max(0, 顺延上限 - n), 抄总管理: !能再顺延(n), 能选, 不能点原因, 结束后成交天: await 结束后成交天(p.id, 规则) };
}

export type 继续跟结果 = { ok: true; 已顺延: number } | { ok: false; error: string };
const 已选过 = { ok: false as const, error: "刚刚已经选过了，刷新看看" };

/**
 * 「继续跟」：开关开、非切换视图、只项目负责人本人（能管项目 = 非只读角色）、同线、卡出着；次数 +1、下次出卡 = 选那天的没动静天数 + 30，不清冷标；并发只算一次。
 * 另一个标签页已经选过（卡因此不出了）回「刚刚已经选过了」，不回「不用三选一」
 */
export async function 冷项目继续跟(me: Parameters<typeof 能管项目>[0], projectId: string, 现在: Date = new Date()): Promise<继续跟结果> {
  if (!新功能开着(冷项目三选一开关)) return { ok: false, error: "冷项目三选一还没有开通" };
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { ownerId: true, pooledAt: true } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (p.ownerId !== me.id || !能管项目(me, p, await 权限组织())) return { ok: false, error: 只看换话(await 权限组织(), me.id, "只有项目负责人能选，换人跟请用项目转让") };
  const 跨线 = await 项目跨线问题(p.ownerId, [projectId], prisma);
  if (跨线) return { ok: false, error: 跨线 };
  const 卡 = await 读三选一卡(projectId, me.id, 现在);
  if (!卡) {
    // 卡不出了：如果是刚被另一个标签页选过（这一轮已顺延、下次出卡还没到），说「刚选过」
    const 冷 = (await 读冷项目们([projectId], 现在))[projectId];
    if (冷) { const 本 = await 读本轮(projectId, 冷.天, 现在, 冷档(await 生效组织规则()), 冷.动静日); if (本.n > 0 && 冷.天 < 本.起) return 已选过; }
    return { ok: false, error: "这个项目现在不用三选一，刷新看看" };
  }
  if (!卡.能继续跟) return { ok: false, error: "已经顺延满 3 次，不能再继续跟，请选结束项目或退回公海" };
  const 冷日 = 卡.轮日;
  const 新 = 卡.已顺延 + 1;
  const 下次 = 顺延后起(卡.天);
  // 并发安全：只在「旧 coldDay + 旧次数」都没变时写一次，双击只算一次；轮次变了用旧 coldDay 做条件写新 coldDay + 次数 1
  const 行 = await prisma.entProjectCold.findUnique({ where: { projectId } });
  if (!行) { try { await prisma.entProjectCold.create({ data: { projectId, coldDay: 冷日, deferCount: 新, deferNext: 下次 } }); } catch { return 已选过; } }
  else if (行.coldDay !== 冷日) { if ((await prisma.entProjectCold.updateMany({ where: { projectId, coldDay: 行.coldDay }, data: { coldDay: 冷日, deferCount: 1, deferNext: 下次 } })).count !== 1) return 已选过; }
  else if ((await prisma.entProjectCold.updateMany({ where: { projectId, coldDay: 冷日, deferCount: 卡.已顺延 }, data: { deferCount: 新, deferNext: 下次 } })).count !== 1) return 已选过;
  await 记三选一(me, projectId, "继续跟", `（第 ${新} 次，顺延 ${顺延天数} 天）`);
  return { ok: true, 已顺延: 新 };
}

/** 选了「结束项目」记成哪一种：只是送了复核的（终止项目进程 回里带 送复核 = 送给谁）照实写，当场结束的才写「结束项目」 */
export type 三选一结束写法 = "结束项目" | "结束项目（待管理员复核）" | "结束项目（待管理员最终确认）";
export const 结束写法of = (送复核?: "市场复核" | "总管理终判"): 三选一结束写法 =>
  !送复核 ? "结束项目" : 送复核 === "总管理终判" ? "结束项目（待管理员最终确认）" : "结束项目（待管理员复核）";

/** 三选一审计（三个动作都记，次日汇总读它通知直属上级）。detail 带负责人 / 线 / 客户名 */
export async function 记三选一(me: Parameters<typeof 能管项目>[0], projectId: string, 选: 三选一结束写法 | "放回公海" | "继续跟" | "放回公海（待上级审批）", 附 = ""): Promise<void> {
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, bizLine: true, customer: { select: { id: true, salesOwnerId: true, name: true, shortName: true, customerNo: true, bizLine: true } } } }));
  await recordAudit({
    user: me as never, action: "update", entity: "Project", entityId: projectId,
    summary: `${三选一审计前缀}项目「${p?.name ?? ""}」选了${选}${附}`,
    detail: { 三选一: 选, 负责人: me.id, 线: p ? 催办线(p.bizLine, p.customer.bizLine) : null, 客户名: p ? 通知里的客户名(p.customer) : "", ...(p ? { 客户id: p.customer.id, 客户主: p.customer.salesOwnerId } : {}) },
  });
}
