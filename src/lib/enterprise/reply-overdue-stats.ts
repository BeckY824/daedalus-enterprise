/**
 * 超时转链表 EntReplyOverdue 的统计信息保鲜（E-577c，11-30）。
 *
 * 为什么：c2 备份里该表 sqlite_stat1 只记 1 行，SQLite 选了「每个项目整表扫一遍链表」的计划，链表 8,978 行时历史候选那句 4.6 秒、整遍 20–23 秒；
 * 对该表 ANALYZE 后整遍 0.13–0.18 秒。链涨到几万行统计不会自己更新，每分钟一遍会叠。
 *
 * 只 ANALYZE 这一张表（整库 ANALYZE 会把搜索、列表拖慢，见 soft-delete-core.ts 按主键取没删的 的说明）。
 * 触发：启动后第一遍扫描一次；扫描里发现行数涨到上次分析时的 2 倍以上（且 ≥ 500 行）；夜间每天一次。
 * 行数和上次值存在内存里，多进程各自跑无害。失败只记日志，不影响扫描。
 */
import { prisma } from "@/lib/prisma"; import { 记夜扫结果 } from "@/lib/telemetry/job-error";
import { 换读通道 } from "@/lib/read-pool";

export const 分析最少行数 = 500;
export const 分析涨几倍 = 2;

const 记: { 上次行数: number | null; 夜里那天: string | null } = { 上次行数: null, 夜里那天: null };

/** 单测用：忘掉内存里的记号 */
export function 忘掉链表分析记号(): void {
  记.上次行数 = null;
  记.夜里那天 = null;
}

/** 纯判断：要不要这一遍分析。上次 = null 表示进程里还没分析过（启动那一次，不看行数） */
export function 该分析链表吗(现行数: number, 上次: number | null): boolean {
  if (上次 === null) return true;
  return 现行数 >= 分析最少行数 && 现行数 >= Math.max(上次, 1) * 分析涨几倍;
}

async function 分析一次(出错了?: (e: unknown) => void): Promise<number | null> {
  try {
    await prisma.$executeRawUnsafe(`ANALYZE "EntReplyOverdue"`);
    // ANALYZE 只刷新主连接的统计；只读通道的连接在建好时读了旧统计（链表 1 行），之后慢语句都跑在它上面 → 换新通道（旧的延后断开）
    换读通道();
    const r = await prisma.$queryRawUnsafe<{ n: bigint | number }[]>(`SELECT COUNT(*) AS n FROM "EntReplyOverdue"`);
    return Number(r[0]?.n ?? 0);
  } catch (e) {
    console.error("[超时自动转] 链表统计分析失败（不影响扫描）", e); 出错了?.(e);
    return null;
  }
}

/** 扫描里调：行数 vs 上次分析时的行数，够条件才 ANALYZE。从不抛，回是否跑了 */
export async function 链表统计保鲜(): Promise<boolean> {
  try {
    const r = await prisma.$queryRawUnsafe<{ n: bigint | number }[]>(`SELECT COUNT(*) AS n FROM "EntReplyOverdue"`);
    const 现 = Number(r[0]?.n ?? 0);
    if (!该分析链表吗(现, 记.上次行数)) return false;
    const 分析后 = await 分析一次();
    if (分析后 === null) return false;
    记.上次行数 = 分析后;
    return true;
  } catch (e) {
    console.error("[超时自动转] 链表统计保鲜出错（不影响扫描）", e);
    return false;
  }
}

/** 夜间任务调：每天（按传入时刻的本地日）一次，不看行数。从不抛 */
export async function 夜里分析链表(现在: Date): Promise<boolean> {
  const 天 = `${现在.getFullYear()}-${现在.getMonth() + 1}-${现在.getDate()}`;
  if (记.夜里那天 === 天) return false;
  const 行数 = await 分析一次((e) => 记夜扫结果("链表统计", { e }, 0)); // 里面吞了错，自己记一条
  if (行数 === null) return false;
  记.夜里那天 = 天;
  记.上次行数 = 行数;
  return true;
}
