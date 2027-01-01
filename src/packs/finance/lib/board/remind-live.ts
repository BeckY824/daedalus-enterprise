/**
 * 财务提醒的铃铛合并行进不进「要处理」（T-1467）：当天并进这一行的「过了预计发货日还没发」里，
 * 有此刻停在待放行、预计发货日没改过、本人是能放行的财务的单，才算要办；其余提醒和其余收件人只是告知。按单子现在的状态判，放行、改期后自动退出。
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/enterprise/org";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 到期记号键前缀 } from "@/lib/enterprise/notify";
import { 能看的财务 } from "@/packs/finance/lib/board/finance-send";
import { 在走的项目 } from "@/packs/finance/lib/board/still-going";

const prisma = 包库("财务");

/** 铃铛合并行的键（due-remind.ts 财务合并键前缀 + 北京日）；finance-required-db.ts 的 fin-remind:项目:… 不算 */
export const 财务合并行式 = /^fin-remind:(\d{4}-\d{2}-\d{2})$/;
const 天 = 86_400_000;

/** 回要办的那几条消息 id */
export async function 财务要办的提醒(me: { id: string }, 行们: readonly { 消息: string; 日: string }[]): Promise<string[]> {
  if (!行们.length) return [];
  const 迟发记号 = `${到期记号键前缀}fin:ship-late:`; // 用时才拼：模块顶上拼会撞上循环引用，前缀还没值
  const org = await 读组织();
  if (!指定人们("财务", org).includes(me.id) || !能办("财务", { id: me.id, role: "" }, org)) return [];
  const 零点 = (日: string) => new Date(`${日}T00:00:00+08:00`).getTime();
  const 记 = await 查通知("财务", prisma, {
    where: { userId: me.id, dedupeKey: { startsWith: 迟发记号 }, OR: 行们.map((x) => ({ createdAt: { gte: new Date(零点(x.日)), lt: new Date(零点(x.日) + 天) } })) },
    select: { dedupeKey: true, createdAt: true },
  });
  /** 记号里的「单号:预计发货日」（due-remind.ts 拼的）。日子改过的那条对不上，不算 */
  const 哪单 = (k: string) => k.slice(迟发记号.length);
  const 单们 = await 看全部(() => 分段查([...new Set(记.map((r) => 哪单(r.dedupeKey).split(":")[0]))], (段) => prisma.entShipment.findMany({ where: { id: { in: 段 }, status: "待放行" }, select: { id: true, projectId: true, expectedAt: true } })));
  // 提醒发出后丢单、取消、退回商机、进了公海：放行会被拒，不算要办
  const 走着 = await 看全部(() => 在走的项目(单们.map((s) => s.projectId)));
  const 等我 = new Set<string>();
  for (const s of 单们) if (s.expectedAt && 走着.get(s.projectId)?.pooledAt === null && (await 能看的财务(org, [me.id], s.projectId)).length) 等我.add(`${s.id}:${北京日(s.expectedAt)}`);
  return 行们.filter((x) => 记.some((r) => r.createdAt.getTime() >= 零点(x.日) && r.createdAt.getTime() < 零点(x.日) + 天 && 等我.has(哪单(r.dedupeKey)))).map((x) => x.消息);
}
