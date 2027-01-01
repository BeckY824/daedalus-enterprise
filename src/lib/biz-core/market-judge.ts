/** 市场判定（E-951）的库读写：开关、起算时刻、记一行判定。口径见 market-judge-core.ts */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getSetting, setSetting } from "@/lib/settings";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 市场判定开关key, 市场判定起点key, 市场判定步, 起算后的判定, type 认好的判定 } from "@/lib/biz-core/market-judge-core";

export async function 市场判定开着(): Promise<boolean> {
  return (await getSetting<boolean>(市场判定开关key)) === true;
}

/** 起算时刻；开着但没记（不应出现）= null = 不起算 */
export async function 读市场判定起点(): Promise<Date | null> {
  const v = await getSetting<string>(市场判定起点key);
  const d = typeof v === "string" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** 拨开关：打开时记下此刻（调用方传时钟），关掉不动起点（再打开会重记）。调用方先做权限和操作日志 */
export async function 写市场判定开关(on: boolean, 现在: Date): Promise<void> {
  if (on) await setSetting(市场判定起点key, 现在.toISOString());
  await setSetting(市场判定开关key, on);
}

/** 建线索那笔事务里记一行判定（谁判的、何时、合格 / 不合格、不合格后的去向） */
export async function 记市场判定(tx: Pick<Prisma.TransactionClient, "entLeadVerifyLog">, a: { projectId: string; userId: string; 判: 认好的判定; at: Date }): Promise<void> {
  await tx.entLeadVerifyLog.create({ data: { projectId: a.projectId, step: 市场判定步, verdict: a.判.结论, reason: a.判.去向, userId: a.userId, at: a.at } });
}

/** 渠道页用：这批项目里起算时刻之后市场判过的（项目 id → 合格 / 不合格）；没起点 = 空；开关由调用方先查（channel-dash-db 已查，这里不再重复查库） */
export async function 读市场判定们(项目ids: string[]) {
  if (!项目ids.length) return new Map();
  const 起 = await 读市场判定起点();
  if (!起) return new Map();
  const 行 = await 分段查(项目ids, (段) => 看全部(() => prisma.entLeadVerifyLog.findMany({ where: { projectId: { in: 段 }, step: 市场判定步, at: { gte: 起 } }, select: { projectId: true, verdict: true, at: true } })));
  return 起算后的判定(行, 起);
}
