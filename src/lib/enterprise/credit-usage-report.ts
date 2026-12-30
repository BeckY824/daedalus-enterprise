/**
 * AI 用量报表（T-0208，二阶段 11.4 D）：人 × 功能 × 天。
 * 数据来自结算行（EntCreditSettle）：点数、token、模型名；天按北京日，现在由调用方注入（不读真实今天）。
 * token 三列只在回包带 usage 时才有：老行（上线前）、转写、按字符估过的都是空——空 token 的行只计次、不计量，不估算、不回填。
 * 报表从这些列上线那天起才有 token 数。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";

const 日毫秒 = 86_400_000;
const 八时 = 8 * 3_600_000;

/** 北京日（YYYY-MM-DD）：北京固定 UTC+8，不看宿主时区 */
export function 北京日(t: Date): string {
  return new Date(t.getTime() + 八时).toISOString().slice(0, 10);
}

/** 入口名 → 功能中文名（不认识的原样显示） */
export const 入口名: Record<string, string> = {
  "ai-paste": "粘成表格",
  "ai-parse": "跟进速记",
  "ai-brief": "智能总结",
  "ai-wakeup": "盯盘话术",
  "ai-reply": "建议回复",
  "ai-invite": "转介绍邀请",
  "ai-research": "联网背调",
  "ai-profile-suggest": "客户画像建议",
  "ai-coach-rec": "录音点评整理",
  "ai-follow-rec": "沟通纪要整理",
  "ai-ask": "问数据",
  asr: "录音转写",
  "ai-prebrief": "会前简报",
  "ai-review-card": "复盘卡",
};

export type 用量行 = {
  日: string;
  用户id: string;
  用户名: string;
  入口: string;
  功能: string;
  次数: number;
  点数: number;
  /** 有 token 的那几次的合计；一次都没有时为 null（界面显示「—」） */
  token: number | null;
  /** 其中有 token 的次数；次数 − 有token次数 = 只计次的行 */
  有token次数: number;
  模型: string[];
};

/** 从「现在」往前数 天数 个北京日（含今天）的结算行，按 日 × 用户 × 入口 汇总；新的日在前 */
export async function 用量报表(现在: Date, 天数 = 14, 只看用户?: string): Promise<用量行[]> {
  const 今日零点 = new Date(Math.floor((现在.getTime() + 八时) / 日毫秒) * 日毫秒 - 八时);
  const 起 = new Date(今日零点.getTime() - (天数 - 1) * 日毫秒);
  const rows = await prisma.entCreditSettle.findMany({
    where: { createdAt: { gte: 起 }, ...(只看用户 ? { userId: 只看用户 } : {}) },
    select: { userId: true, entry: true, points: true, tokens: true, model: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const ids = [...new Set(rows.map((r) => r.userId))];
  const 人 = await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 名 = new Map(人.map((u) => [u.id, u.name]));
  const 汇 = new Map<string, 用量行>();
  for (const r of rows) {
    const 日 = 北京日(r.createdAt);
    const k = `${日}|${r.userId}|${r.entry}`;
    let x = 汇.get(k);
    if (!x) {
      x = { 日, 用户id: r.userId, 用户名: 名.get(r.userId) ?? "（已删除成员）", 入口: r.entry, 功能: 入口名[r.entry] ?? r.entry, 次数: 0, 点数: 0, token: null, 有token次数: 0, 模型: [] };
      汇.set(k, x);
    }
    x.次数 += 1;
    x.点数 += r.points;
    if (r.tokens !== null && r.tokens !== undefined) {
      x.token = (x.token ?? 0) + r.tokens;
      x.有token次数 += 1;
    }
    for (const m of (r.model ?? "").split(",")) if (m && !x.模型.includes(m)) x.模型.push(m);
  }
  return [...汇.values()].sort((a, b) => (a.日 < b.日 ? 1 : a.日 > b.日 ? -1 : a.用户名.localeCompare(b.用户名, "zh") || a.入口.localeCompare(b.入口)));
}
