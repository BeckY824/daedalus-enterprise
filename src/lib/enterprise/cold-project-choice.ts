/**
 * 冷项目 180 天「负责人三选一」（M-公海-22 / 26，客户 E-908）：结束项目 / 放回线索公海 / 继续跟。
 *   - 第 n 次（n=0..3）三选一卡在「三选一天 + 30n」天出，推条线总管理在「推总管理天 + 30n」天；选「继续跟」n+1，选完卡立刻消失；n=3 用满不再出卡，直接到 300 天交总管理
 *   - 结束 / 放回走现有的 终止项目进程 / 放回项目公海（权限、额度 E-612、必填原因都在那边），这里只管卡该不该出、继续跟的次数、结果留痕
 *   - 放回被挂待上级审批 = 算已选（卡改成「已选放回，等上级审批」，不推总管）；驳回后挂起行没了，卡恢复
 *   - 只有项目负责人能选；直属上级只读看见，不能代选（换人走项目转让）；随冷项目三态同一开关（三态没开读冷项目返回空）
 *   - 三选一结果只通知直属上级、并进当天汇总：由审计行（summary 前缀 {@link 三选一审计前缀}）现读，没有自己的通知
 */
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { 通知里的客户名 } from "./notice-mask";
import { 读冷项目 } from "./tri-state-detail";
import { 待审批的项目ids } from "./release-cap";
import { recordAudit } from "@/lib/audit";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 成交条件满足, type 三态项目 } from "./tri-state";
import { 是仅记录用 } from "@/lib/project/system-created";

export const 顺延天数 = 30;
export const 顺延上限 = 3;
export const 三选一审计前缀 = "冷项目三选一：";

type 档 = { 标冷: number; 抄上级: number; 三选一?: number; 推总管理: number };
export const 三选一天 = (档: 档, n: number): number => (档.三选一 ?? 默认三态规则.冷项目.三选一) + 顺延天数 * n;
export const 总管理天 = (档: 档, n: number): number => 档.推总管理 + 顺延天数 * n;
export const 能再顺延 = (n: number): boolean => n < 顺延上限;
export const 冷档 = (规则: 组织规则) => 规则.三态.冷项目 ?? 默认三态规则.冷项目;

/** 当前这一轮冷的起始日：现在往前推「没动静天数」（和 EntProjectCold.coldDay 同一把尺） */
export const 冷日of = (天: number, 现在: Date): string => beijingDay(new Date(现在.getTime() - 天 * 86400000));

/**
 * 已顺延几次，按「冷一轮」计：表里 coldDay 和当前这轮冷日一致才认 deferCount；记沟通清冷后再冷是新一轮，次数从 0 起。
 * 天们 = 读冷项目 的结果（项目 id → 没动静天数），没在里面的项目不查
 */
export async function 读顺延次数(天们: Record<string, number>, 现在: Date): Promise<Map<string, number>> {
  const ids = Object.keys(天们);
  const 行们 = await 分段查(ids, (段) => prisma.entProjectCold.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, coldDay: true, deferCount: true } }));
  return new Map(行们.filter((r) => r.coldDay === 冷日of(天们[r.projectId], 现在)).map((r) => [r.projectId, r.deferCount]));
}

export type 三选一卡 = {
  /** 出卡：没动静天数、已顺延几次、第几次三选一 */
  天: number; 已顺延: number; 能继续跟: boolean;
  /** 已选放回、等上级审批（卡只读文字） */
  等审批: boolean;
  /** 负责人本人才能点；上级只读 */
  能选: boolean;
  /** 结束的是名下最后一个项目、且满足成交条件：客户改走成交 365 天的钟（卡上提示） */
  走成交365: boolean;
  推总管理天: number;
};

/** 这个项目现在要不要出三选一卡（页面用）；不在条件内 = null。现在可注入 */
export async function 读三选一卡(projectId: string, 我: string, 现在: Date = new Date()): Promise<三选一卡 | null> {
  const p = await prisma.project.findFirst({
    where: { id: projectId, phase: { in: ["线索", "商机"] }, result: null, pooledAt: null, deletedAt: null, customer: { deletedAt: null, pool: { is: null }, entClock: { is: { state: "活跃" } } } },
    select: { id: true, ownerId: true, customerId: true },
  });
  if (!p || !p.ownerId) return null;
  const 天 = (await 读冷项目([p.id], 现在))[p.id];
  if (天 === undefined) return null;
  const 档 = 冷档(await 生效组织规则());
  const n = (await 读顺延次数({ [p.id]: 天 }, 现在)).get(p.id) ?? 0;
  if (!能再顺延(n) || 天 < 三选一天(档, n)) return null;
  const 等审批 = (await 待审批的项目ids(prisma)).includes(p.id);
  if (!等审批 && 天 >= 总管理天(档, n)) return null; // 已过推总管理日：交条线总管理，不再给负责人选
  return { 天, 已顺延: n, 能继续跟: 能再顺延(n), 等审批, 能选: p.ownerId === 我, 走成交365: await 结束后满足成交条件(p.customerId, p.id), 推总管理天: 总管理天(档, n) };
}

/**
 * 把这个项目结束掉以后，客户名下项目满不满足「成交条件」（tri-state.ts 成交条件满足，卡上提示用）：
 * 直接复用那一个函数，不近似判断；这里只把客户名下未删项目转成它要的形状，被结束的这个按「已结束」算（它是线索 / 商机，不会是订单）。
 * 业务线 / 结束日对这条判断没用，填占位
 */
async function 结束后满足成交条件(customerId: string, 将结束: string): Promise<boolean> {
  const ps = await prisma.project.findMany({ where: { customerId, deletedAt: null }, select: { id: true, phase: true, node: true, source: true, result: true } });
  return 成交条件满足(ps.map((x) => {
    const 基 = { 阶段: x.phase as 三态项目["阶段"], 业务线: "内贸" as 三态项目["业务线"], ...(是仅记录用(x) ? { 仅记录用: true } : {}) };
    return x.result || x.id === 将结束 ? { ...基, 结束: true as const, 结束日: "" } : { ...基, 结束: false as const };
  }));
}

export type 继续跟结果 = { ok: true; 已顺延: number } | { ok: false; error: string };

/** 「继续跟」：只负责人本人；卡出着才行；次数 +1，不清冷标。审计带负责人 / 线 / 客户名，供次日汇总通知直属上级 */
export async function 冷项目继续跟(me: { id: string; name?: string | null }, projectId: string, 现在: Date = new Date()): Promise<继续跟结果> {
  const 卡 = await 读三选一卡(projectId, me.id, 现在);
  if (!卡) return { ok: false, error: "这个项目现在不用三选一，刷新看看" };
  if (!卡.能选) return { ok: false, error: "只有项目负责人能选，换人跟请用项目转让" };
  if (卡.等审批) return { ok: false, error: "已选放回，等上级审批" };
  if (!卡.能继续跟) return { ok: false, error: "已经顺延满 3 次，不能再继续跟" };
  const 冷日 = 冷日of(卡.天, 现在);
  const 新 = 卡.已顺延 + 1;
  // deferCount 跟项目走（转让 / 换负责人不清零，总控 12-06），但按「冷一轮」计：记沟通清冷后再冷是新一轮，从 0 起（总控 12-06 定）；这张表只有这里写
  // 并发安全：只在「旧 coldDay + 旧次数」都没变时写一次，双击只算一次；轮次变了（旧 coldDay ≠ 当前冷日）用旧 coldDay 做条件写新 coldDay + 次数 1
  const 行 = await prisma.entProjectCold.findUnique({ where: { projectId } });
  const 已选过 = { ok: false as const, error: "刚刚已经选过了，刷新看看" };
  if (!行) { try { await prisma.entProjectCold.create({ data: { projectId, coldDay: 冷日, deferCount: 新 } }); } catch { return 已选过; } }
  else if (行.coldDay !== 冷日) { if ((await prisma.entProjectCold.updateMany({ where: { projectId, coldDay: 行.coldDay }, data: { coldDay: 冷日, deferCount: 1 } })).count !== 1) return 已选过; }
  else if ((await prisma.entProjectCold.updateMany({ where: { projectId, coldDay: 冷日, deferCount: 卡.已顺延 }, data: { deferCount: 新 } })).count !== 1) return 已选过;
  await 记三选一(me, projectId, "继续跟", `（第 ${新} 次，顺延 ${顺延天数} 天）`);
  return { ok: true, 已顺延: 新 };
}

/** 三选一审计（三个动作都记，次日汇总读它通知直属上级）。detail 带负责人 / 线 / 客户名，不依赖事后再查 */
export async function 记三选一(me: { id: string; name?: string | null }, projectId: string, 选: "结束项目" | "放回公海" | "继续跟" | "放回公海（待上级审批）", 附 = ""): Promise<void> {
  // 放回之后原负责人看不到这个项目了（原负责人回避），名字 / 线要绕开限定读
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true, ownerId: true, customer: { select: { name: true, shortName: true, customerNo: true, bizLine: true } } } }));
  await recordAudit({
    user: me as never, action: "update", entity: "Project", entityId: projectId,
    summary: `${三选一审计前缀}项目「${p?.name ?? ""}」选了${选}${附}`,
    detail: { 三选一: 选, 负责人: me.id, 线: p?.customer.bizLine ?? null, 客户名: p ? 通知里的客户名(p.customer) : "" },
  });
}

export type 读到的结果 = { 客户名: string; 负责人: string; 线: string | null; 选择: string };
/** 过去 24 小时的三选一结果（当天汇总用，只发直属上级） */
export async function 读三选一结果(现在: Date): Promise<读到的结果[]> {
  const 行们 = await prisma.auditLog.findMany({ where: { entity: "Project", summary: { startsWith: 三选一审计前缀 }, at: { gt: new Date(现在.getTime() - 86400000), lte: 现在 } }, select: { detail: true } });
  const 出: 读到的结果[] = [];
  for (const r of 行们) {
    try {
      const d = JSON.parse(r.detail ?? "{}") as { 三选一?: string; 负责人?: string; 线?: string | null; 客户名?: string };
      if (d.三选一 && d.负责人) 出.push({ 客户名: d.客户名 ?? "", 负责人: d.负责人, 线: d.线 ?? null, 选择: d.三选一 });
    } catch { /* 坏 detail 跳过 */ }
  }
  return 出;
}
