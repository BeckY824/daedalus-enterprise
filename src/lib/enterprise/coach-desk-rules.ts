/**
 * 主管工作台「本周要不要教练」的触发规则（二阶段 6.3，Even E-1201 第二条）：纯函数，不碰库，时钟由调用方注入。
 *
 * 五条触发，每条单独开关 + 天数可改（设置里存，系统管理员改，不写死在判定里）：
 *   noContact     项目 N 天没沟通            默认开，7 天
 *   nextOverdue   下一步过期 N 天            默认开，1 天
 *   nodeStuck     同一节点停 N 天            默认开，14 天
 *   topicNoReply  教练主题 N 天没回           默认关，3 天
 *   blockerOver   未解决卡点超解决时限 N 天    默认关，0 天（0 = 一过时限就算）
 * 「天」按取数时刻往回滚满 24 小时算，不按日历日；「本周」也不按日历周（方案终审第 5 条）。
 * 默认值只在设置键不存在 / 某条缺失时补，改了的人不会被覆盖。
 */
export const 触发键们 = ["noContact", "nextOverdue", "nodeStuck", "topicNoReply", "blockerOver"] as const;
export type 触发键 = (typeof 触发键们)[number];
export type 触发设置 = { 开: boolean; 天数: number };
export type 触发配置 = Record<触发键, 触发设置>;

export const 触发名: Record<触发键, string> = {
  noContact: "没沟通",
  nextOverdue: "下一步过期",
  nodeStuck: "同节点停滞",
  topicNoReply: "教练主题没回",
  blockerOver: "卡点超时限",
};
/** 设置页上每条的说明；{n} 换成当前天数 */
export const 触发说明: Record<触发键, string> = {
  noContact: "项目超过 N 天没有沟通记录",
  nextOverdue: "项目的下一步时间已过期 N 天",
  nodeStuck: "项目在同一个节点停了 N 天",
  topicNoReply: "发出的教练主题超过 N 天没有回复",
  blockerOver: "未解决的卡点超过解决时限 N 天（0 = 一过时限就算）",
};
export const 默认触发配置: Readonly<触发配置> = {
  noContact: { 开: true, 天数: 7 },
  nextOverdue: { 开: true, 天数: 1 },
  nodeStuck: { 开: true, 天数: 14 },
  topicNoReply: { 开: false, 天数: 3 },
  blockerOver: { 开: false, 天数: 0 },
};
/** 天数范围：除卡点超时限可填 0 以外都从 1 起；上限一年 */
export const 天数最小: Record<触发键, number> = { noContact: 1, nextOverdue: 1, nodeStuck: 1, topicNoReply: 1, blockerOver: 0 };
export const 天数最大 = 365;
export const 配置键 = "coach.desk.rules.v1";
/** 功能开关 = 能力 key（库里存成 Setting「enterprise.cap.coach-desk」，见 capability-store） */
export const 开关键 = "coach-desk";

const 天毫秒 = 24 * 3600 * 1000;

export const 复制默认 = (): 触发配置 => Object.fromEntries(触发键们.map((k) => [k, { ...默认触发配置[k] }])) as 触发配置;

/** 单条合不合格：开是布尔、天数是范围内整数 */
export function 单条合格(k: 触发键, x: unknown): x is 触发设置 {
  const o = x as { 开?: unknown; 天数?: unknown } | null;
  return !!o && typeof o === "object" && typeof o.开 === "boolean" && typeof o.天数 === "number" && Number.isInteger(o.天数) && o.天数 >= 天数最小[k] && o.天数 <= 天数最大;
}

/** 读存的值：没存 / 缺哪条补哪条默认；某条不合格的只那一条回默认（并报告 坏 里列出来），不连累别的 */
export function 解读配置(存: unknown): { 配置: 触发配置; 坏: 触发键[] } {
  const 配置 = 复制默认();
  const 坏: 触发键[] = [];
  if (存 == null) return { 配置, 坏 };
  if (typeof 存 !== "object" || Array.isArray(存)) return { 配置, 坏: [...触发键们] };
  for (const k of 触发键们) {
    const v = (存 as Record<string, unknown>)[k];
    if (v === undefined) continue;
    if (单条合格(k, v)) 配置[k] = { 开: v.开, 天数: v.天数 };
    else 坏.push(k);
  }
  return { 配置, 坏 };
}

/** 存之前整份校验：五条都要有、都合格；不合格回第一句错话 */
export function 规整整份(交来: unknown): { ok: true; 配置: 触发配置 } | { ok: false; error: string } {
  if (!交来 || typeof 交来 !== "object" || Array.isArray(交来)) return { ok: false, error: "设置格式不对" };
  const 配置 = 复制默认();
  for (const k of 触发键们) {
    const v = (交来 as Record<string, unknown>)[k];
    if (!单条合格(k, v)) return { ok: false, error: `「${触发名[k]}」的天数要填 ${天数最小[k]}–${天数最大} 的整数` };
    配置[k] = { 开: v.开, 天数: v.天数 };
  }
  return { ok: true, 配置 };
}

export type 项目事实 = {
  id: string;
  name: string;
  node: string;
  /** 进入当前节点的时刻（节点变更日志里最近一次到这个节点；没有就用建档时刻） */
  节点起: Date;
  /** 最近一条沟通的生效时刻；没有 = null（按建档时刻起算） */
  最近沟通: Date | null;
  建档: Date;
  nextStepAt: Date | null;
  nextStepText: string | null;
};
export type 卡点事实 = { projectId: string; title: string; type: string; dueAt: Date };
export type 主题事实 = { projectId: string; title: string; createdAt: Date };
export type 命中 = { 键: 触发键; 理由: string };

const 满天 = (从: Date, 现在: Date) => Math.floor((现在.getTime() - 从.getTime()) / 天毫秒);

/** 判一个项目命中哪几条；全是现算、不落库。关着的规则一条也不看 */
export function 判项目(p: 项目事实, 卡点们: readonly 卡点事实[], 主题们: readonly 主题事实[], 配置: 触发配置, 现在: Date): 命中[] {
  const 出: 命中[] = [];
  const c = 配置;
  if (c.noContact.开) {
    const 天 = 满天(p.最近沟通 ?? p.建档, 现在);
    if (天 >= c.noContact.天数) 出.push({ 键: "noContact", 理由: `${p.最近沟通 ? "" : "还没沟通过，建档起"}${天} 天没沟通（设定 ${c.noContact.天数} 天）` });
  }
  if (c.nextOverdue.开 && p.nextStepAt) {
    const 天 = 满天(p.nextStepAt, 现在);
    if (天 >= c.nextOverdue.天数) 出.push({ 键: "nextOverdue", 理由: `下一步过期 ${天} 天（设定 ${c.nextOverdue.天数} 天）` });
  }
  if (c.nodeStuck.开) {
    const 天 = 满天(p.节点起, 现在);
    if (天 >= c.nodeStuck.天数) 出.push({ 键: "nodeStuck", 理由: `在「${p.node}」停了 ${天} 天（设定 ${c.nodeStuck.天数} 天）` });
  }
  if (c.topicNoReply.开) {
    for (const t of 主题们) {
      if (t.projectId !== p.id) continue;
      const 天 = 满天(t.createdAt, 现在);
      if (天 >= c.topicNoReply.天数) 出.push({ 键: "topicNoReply", 理由: `教练主题「${t.title}」${天} 天没回（设定 ${c.topicNoReply.天数} 天）` });
    }
  }
  if (c.blockerOver.开) {
    for (const b of 卡点们) {
      if (b.projectId !== p.id) continue;
      const 过 = 现在.getTime() - b.dueAt.getTime();
      if (过 >= c.blockerOver.天数 * 天毫秒 && 过 >= 0) {
        const 天 = Math.floor(过 / 天毫秒);
        出.push({ 键: "blockerOver", 理由: `卡点「${b.title || b.type}」超解决时限 ${天} 天` });
      }
    }
  }
  return 出;
}
