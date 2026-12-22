/**
 * 「我的 AI 用量」（T-0765，客户 E-1105）：设置 › 个人资料里，每个人只看自己用了几次 AI。
 * 数据是操作日志里的 action=ai_use（同 lib/ai-usage.ts），只取功能键和时刻：不带点数、token、模型、费用，也不带别人的。
 * 只有服务端取数（SettingsBody）调它，没有接口收「看谁的」。天和月都按北京算，现在由调用方注入。
 */
import { prisma } from "@/lib/prisma";
import { AI_FEATURES, 简报名, type AiFeature } from "@/lib/ai-usage";
import { beijingDay } from "@/lib/business-clock";
import { 看全部 } from "@/lib/team-scope";

const 日毫秒 = 86_400_000;
export const 近几天 = 14;
/** 没用到我们的模型、不算次数的：截图识字是服务器自己的 OCR（一张长图切多块、每块一条），外部助手取数用的是对方的模型 */
const 不算次数 = new Set(["shot", "mcp"]);

export type 我的用量 = {
  本月: number;
  /** 本月用过的功能，次数多的在前；0 次的不列 */
  功能: { 名: string; 次: number }[];
  /** 最近 14 个北京日（含今天），今天在最后；没用的天是 0 */
  每天: { 日: string; 次: number }[];
};

function 功能名(键: string | null): string {
  if (键 === "brief") return 简报名();
  return 键 && Object.hasOwn(AI_FEATURES, 键) ? AI_FEATURES[键 as AiFeature] : "其他";
}

/**
 * 只要这一个人的 ai_use。人写成 NOT(≠) 而不是直接等于：直接等于会被 SQLite 带去走 userId 索引，把这个人的全部日志翻一遍
 * （合成 10 万条、本人 4 万条时约慢 10 倍）；这样写走现成的部分索引 AuditLog_ai_use_at_idx。计划由 tests/ent-my-ai-usage.test.ts 钉着
 */
export function 用量条件(人: string, 起: Date, 止: Date) {
  return { action: "ai_use", at: { gte: 起, lte: 止 }, NOT: { userId: { not: 人 } } };
}

/**
 * 切换视图时 me 是被看的人、视图由 是真实登录的人（lib/auth.ts）：用量认真实登录的人，不给看被看那个人的。
 * 查询用 看全部 绕开数据范围层：那一层按被看的人 / 业务角色再收一道，切换视图的管理员、没设业务角色的人会恒为 0。
 * 放不宽：条件里写死了这一个人的编号
 */
export async function 我的AI用量(me: { id: string; 视图由?: { id: string } }, 现在: Date): Promise<我的用量> {
  const 天们 = Array.from({ length: 近几天 }, (_, i) => beijingDay(new Date(现在.getTime() - (近几天 - 1 - i) * 日毫秒)));
  const 本月 = beijingDay(现在).slice(0, 7);
  const 月初 = `${本月}-01`;
  const 起 = new Date(`${天们[0] < 月初 ? 天们[0] : 月初}T00:00:00+08:00`);
  const 行们 = await 看全部(() => prisma.auditLog.findMany({
    where: 用量条件(me.视图由?.id ?? me.id, 起, 现在),
    select: { entityId: true, at: true },
  }));
  const 按功能 = new Map<string, number>();
  const 按天 = new Map(天们.map((d) => [d, 0]));
  let 共 = 0;
  for (const r of 行们) {
    if (r.entityId && 不算次数.has(r.entityId)) continue;
    const 日 = beijingDay(r.at);
    if (按天.has(日)) 按天.set(日, 按天.get(日)! + 1);
    if (!日.startsWith(本月)) continue;
    共 += 1;
    const 名 = 功能名(r.entityId);
    按功能.set(名, (按功能.get(名) ?? 0) + 1);
  }
  return {
    本月: 共,
    功能: [...按功能].map(([名, 次]) => ({ 名, 次 })).sort((a, b) => b.次 - a.次 || a.名.localeCompare(b.名, "zh")),
    每天: 天们.map((日) => ({ 日, 次: 按天.get(日)! })),
  };
}
