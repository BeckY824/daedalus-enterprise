/** 公海名单的候选与条件、阶段条件（从 project/list.ts 搬来，T-1798） */
import type { 阶段 } from "@/lib/project-core/nodes";
import { 分片 } from "@/lib/sql-chunk";
import { 字典of, 阶段们, 归阶段的结局, type 阶段字典 } from "@/lib/project-core/stage-dict";
import type { Prisma } from "@/generated/prisma";
import { 创建时间段 } from "@/lib/custom-date-range";
import { 不算补建, 不进统计 } from "@/lib/project-core/system-created";
import { 读批次, 批次条件 } from "@/lib/project-core/import-batch";
import { 非别线公海项目条件 } from "@/lib/biz-core/pool-line-view";
import { 项目在公海 } from "@/lib/project-core/pool-cond";
import { 露客户条件 } from "@/lib/project-core/list";

/** 只按阶段 + open=1 筛（不看进程，同步；公海名单候选用）。阶段进程条件 先走这一段 */
export function 阶段条件(sp: { phase?: string; open?: string; node?: string }, 字典: 阶段字典): { 阶段: 阶段 | ""; where: Prisma.ProjectWhereInput[] } {
  const 阶段 = (阶段们 as readonly string[]).includes(sp.phase ?? "") ? (sp.phase as 阶段) : "";
  const where: Prisma.ProjectWhereInput[] = [];
  if (阶段) {
    // 和渠道统计同一句（stage-dict.ts 项目在阶段）：没结局看 phase，有结局看结局归哪个阶段
    where.push({ OR: [{ phase: 阶段, result: null }, { result: { in: 归阶段的结局(字典, 阶段) } }] });
  }
  // 渠道页「关联线索」点进来（open=1）：只看没结局的。open=mine = 看板阶段卡点进来、只列卡上数到的人（列表条件 再加负责人）；异常状态卡本身是有结局的，不加这句
  if (sp.open === "1" || (sp.open === "mine" && sp.node !== "异常状态")) where.push({ result: null });
  return { 阶段, where };
}

/**
 * 渠道页「另 M 条在公海」（11-11）：一批候选项目里，在公海、并且会出现在公海页「渠道名单」里的那些（P-看-03 公海只在公海页出现，不放进项目列表）。
 * 和项目列表按渠道筛同一条归属规则：项目自己选了来源的照算；没选、跟客户来源算的，客户要露（露客户条件；公海里的项目只认客户看不看得到）。
 * 公海按业务线开着、限线的人：别线的不算（非别线公海项目条件）。可见范围（含原负责人回避）由限定层管，这里不另放宽。公海页渠道名单（unified-pool-db.ts 读公海页 的 名单）用同一句，条数对得上。不按线：调用方自己在客户上加按线条件（公海名单客户条件）
 */
export async function 公海名单条件(me: { id: string }, 候选: Prisma.ProjectWhereInput, 不按线 = false): Promise<Prisma.ProjectWhereInput> {
  const [露, 非别] = await Promise.all([露客户条件(me), 不按线 ? null : 非别线公海项目条件(me)]);
  return { AND: [候选, { ...项目在公海 }, ...(露 ? [{ OR: [{ channelId: { not: null } }, 露] }] : []), ...(非别 ? [非别] : [])] };
}

/** 公海页按项目一条一行时的筛选（地址栏 projChannel / phase / createdFrom / createdTo / batch / open）；空的那项不筛 */
export type 公海名单筛 = { channelId?: string; phase?: string; createdFrom?: string; createdTo?: string; /** 同 项目筛选.onlyNew */ onlyNew?: string; /** 同 项目筛选.open */ open?: string;
  /** 同 项目筛选.batch（数据页「线索池」点进来带的，11-19）：只看 / 排掉某一批；带了也按项目一条一行 */
  batch?: string;
  /** 同 项目筛选.ss（数据页「公海里还有 N 个」点进来，启用了数据核算起始时间时带）：读公海页 另套统计起算条件 */
  ss?: string };

/**
 * 公海页渠道名单的候选：这个渠道（项目来源优先，没填跟客户来源）+ 同口径的阶段（阶段进程条件）+ 项目创建时间段
 * （北京日，和项目列表 createdFrom / createdTo 同一个 创建时间段）。哪项都没有 = null（不按名单列）
 */
export function 公海名单候选(f: 公海名单筛): Prisma.ProjectWhereInput | null {
  const 建于 = 创建时间段(f.createdFrom, f.createdTo);
  const 批 = 读批次(f.batch);
  const 渠道们 = [...new Set((f.channelId ?? "").split(",").map((x) => x.trim()).filter((x) => /^[\w-]{1,40}$/.test(x)))].slice(0, 150);
  const 渠道支: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片(渠道们, 400)) 渠道支.push({ channelId: { in: 段 } }, { channelId: null, customer: { channelId: { in: 段 } } });
  const 并: Prisma.ProjectWhereInput[] = [
    // 渠道名单不列历史分析回填的、仅记录用的（渠道页数的 渠道项目条件 不算它们，点进来条数要对得上；X-147 不进统计）
    // channelId 可带逗号分隔的一批（渠道页漏斗「另 M 条在公海」，最多 150 个）；给了但一个都没通过格式校验 = 匹配 0 条（不丢掉条件退回整个公海）
    ...(渠道们.length ? [{ OR: 渠道支, ...不进统计 }] : f.channelId?.trim() ? [{ id: { in: [] as string[] } }] : []),
    ...(建于 ? [{ createdAt: 建于, ...(f.onlyNew === "1" ? 不算补建 : {}) }] : []),
    // 导入批次：数据页的线索池数不算历史分析回填的，点进来同样排掉，条数对得上
    ...(批 ? [批次条件(批)!, 不进统计] : []),
    // 只带 open=1（数据页没选导入批次时「公海里还有 N 个 ›」点进来，3703 实操）：公海里没结局的项目一个一行，
    // 同 项目现在 的「公海」那个数——不算历史分析回填的，条数对得上；open 跟着渠道 / 时间段 / 批次来的照旧只是附加条件
    ...(f.open === "1" && !渠道们.length && !建于 && !批 ? [不进统计] : []),
  ];
  if (!并.length) return null;
  return { AND: [...并, ...(f.phase || f.open ? 阶段条件({ phase: f.phase, open: f.open }, 字典of(true)).where : [])] };
}
