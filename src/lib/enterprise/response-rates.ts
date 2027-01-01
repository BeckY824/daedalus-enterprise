/**
 * 按人三个率（T-0865，只展示、不挂配额、不排名）：首通响应率、有效沟通响应率、转化率。只读现算，不写库。
 *
 * 样本（响应两个率）：所选时段里分给本人的线索项目（EntLeadAssign 按 toUserId、createdAt；同一项目同一人只算最早一次）；时限还没到的不进分母。
 * 「人们」就是范围：里面一律 看全部，看的人不同、数不变（只出个数）。项目并进了别的项目的，按合并记录到留下的项目上找沟通。
 * 按人停表开着（T-0423）：时限按引擎走（停表该做 的 收回），请假 / 暂停 / 不接收不计时；停表中走不满 = 时限未到。
 * 时限 = 超时自动转的收回落点（reply-overdue.ts，和给分配人看的「几点前要回」同一套）；项目上指定了回复时间的 = 那一刻（早于分配就从分配起）+60、再 +30 分钟，按现值算。
 * 首通 = 本人在分到之后、时限之内在这条项目上记过任意一条沟通；有效沟通 = 同一批样本里这一条过 是有效沟通。
 * 转化 = 这一段新建、现在是本人负责的项目，按 渠道转化 的 线索转商机。
 */
import { prisma } from "@/lib/prisma";
import { 渠道转化 } from "@/lib/project-core/stage-reach";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 不算补建, 不进统计, 并条件 } from "@/lib/project-core/system-created";
import { 批次条件, type 批次筛 } from "@/lib/project-core/import-batch";
import { 统计起算条件 } from "@/lib/biz-core/stats-start";
import { 超时基准, 被指定者照常, 首条口径 } from "./reply-overdue";
import { 超时提醒到期, 超时转出到期, 首条提醒到期, 首条步后, 首条转出到期 } from "@/lib/biz-core/overdue-clock";
import { 是有效沟通, 不是沟通的类型 } from "@/lib/biz-core/effective-follow";
import { 读沟通附件们 } from "./tri-state-attach";
import { 读占位词 } from "@/lib/biz-core/judge-words"; import { 分段查 } from "@/lib/biz-core/chunk-400";
import { 同号标题, 同号节点 } from "@/lib/project-core/same-number-mark";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 读周末钟 } from "./weekend-clock";
import { 看全部 } from "@/lib/team-scope";
import { 在途算 } from "@/lib/biz-core/cn-workday";
import { 读停表接管, 停表该做, 带版本缓存, 预读停表版本 } from "./stop-clock-settings";
import { 项目单, 单已合并 } from "@/lib/biz-core/merge-kinds";

export type 率 = { 分子: number; 分母: number };
export type 三率 = { 首通: 率; 有效: 率; 转化: 率 };
type 条件 = { from: Date; to: Date; 现在: Date; 只看?: unknown; 批?: 批次筛 | null };

/** 给按人表的每一行挂上 三率；行本身（谁、顺序）一概不动，看得到谁照页面原来的 */
export async function 带三率<数 extends { 按人: { id: string }[] }>(数据: 数, o: 条件): Promise<Omit<数, "按人"> & { 按人: (数["按人"][number] & { 三率: 三率 })[] }> {
  const 们 = await 按人三率(数据.按人.map((r) => r.id), o);
  return { ...数据, 按人: 数据.按人.map((r) => ({ ...r, 三率: 们.get(r.id)! })) };
}

export async function 按人三率(人们: readonly string[], o: 条件): Promise<Map<string, 三率>> {
  const 出 = new Map<string, 三率>(人们.map((id) => [id, { 首通: { 分子: 0, 分母: 0 }, 有效: { 分子: 0, 分母: 0 }, 转化: { 分子: 0, 分母: 0 } }]));
  if (!人们.length) return 出;
  return 看全部(() => 算三率(出, 人们, o));
}

async function 算三率(出: Map<string, 三率>, 人们: readonly string[], o: 条件) {
  const 段 = { gte: o.from, lte: o.to };
  const 批 = 批次条件(o.批);
  const 起算 = await 统计起算条件();
  await Promise.all([算响应(出, 人们, o.现在, 段, 批, 起算), 算转化(出, 人们, o.只看 !== undefined, 段, 批, 起算)]);
  return 出;
}

async function 算转化(出: Map<string, 三率>, 人们: readonly string[], 排公海: boolean, 段: { gte: Date; lte: Date }, 批: ReturnType<typeof 批次条件>, 起算: Awaited<ReturnType<typeof 统计起算条件>>) {
  const 项目们 = await 分段查(人们, (ids) => prisma.project.findMany({ where: 并条件({ createdAt: 段, ownerId: { in: ids }, ...(排公海 ? 项目不在公海 : {}), ...不算补建 }, 批, 起算),
    select: { ownerId: true, phase: true, logs: { where: { kind: "node" }, select: { fromPhase: true, toPhase: true } } },
  }));
  const 按人 = new Map<string, { phase: string; 起步阶段: string; 到过阶段们: string[] }[]>();
  for (const p of 项目们) {
    const 项 = { phase: p.phase, 起步阶段: p.logs.find((l) => l.fromPhase === null)?.toPhase ?? "线索", 到过阶段们: p.logs.map((l) => l.toPhase) };
    按人.set(p.ownerId, [...(按人.get(p.ownerId) ?? []), 项]);
  }
  for (const [id, 们] of 按人) {
    const { 分子, 分母 } = 渠道转化(们).线索转商机;
    出.get(id)!.转化 = { 分子, 分母 };
  }
}

async function 算响应(出: Map<string, 三率>, 人们: readonly string[], 现在: Date, 段: { gte: Date; lte: Date }, 批: ReturnType<typeof 批次条件>, 起算: Awaited<ReturnType<typeof 统计起算条件>>) {
  const 分配们 = await 分段查(人们, (ids) => prisma.entLeadAssign.findMany({ where: { toUserId: { in: ids }, createdAt: 段, projectId: { not: null } },
    select: { projectId: true, toUserId: true, createdAt: true },
  }));
  if (!分配们.length) return;
  const 最早 = new Map<string, { projectId: string; toUserId: string; createdAt: Date }>();
  for (const a of [...分配们].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())) {
    const 键 = `${a.projectId}\n${a.toUserId}`;
    if (!最早.has(键)) 最早.set(键, { ...a, projectId: a.projectId! });
  }
  const 项目们 = new Map((await 分段查([...new Set([...最早.values()].map((a) => a.projectId))], (ids) => prisma.project.findMany({ where: 并条件({ id: { in: ids } }, 批, 起算, 不进统计),
    select: { id: true, replyStartAt: true, replyEndAt: true },
  }))).map((p) => [p.id, p]));
  await 刷新公司自定日();
  const 钟 = await 读周末钟(现在);

  const 停起 = await 读停表接管(现在, true);
  const 样本 = await 带版本缓存(async () => {
    if (停起) await 预读停表版本([...最早.values()].filter((a) => 项目们.has(a.projectId)).map((a) => a.toUserId), 现在);
    const 列: { projectId: string; toUserId: string; createdAt: Date; 截止: Date }[] = [];
    for (const a of 最早.values()) {
      const p = 项目们.get(a.projectId);
      if (!p) continue;
      const 截止 = await 回复时限(p, a.toUserId, a.createdAt, 钟, 现在, 停起);
      if (截止 && 截止.getTime() <= 现在.getTime()) 列.push({ ...a, 截止 });
    }
    return 列;
  });
  if (!样本.length) return;

  const 沟通of = await 读样本沟通(样本);
  const 词 = await 读占位词();
  const 附件们 = await 读沟通附件们([...new Set([...沟通of.values()].flat().map((f) => f.followUp.id))], 词);

  for (const s of 样本) {
    const 记的 = (沟通of.get(s.projectId) ?? []).filter(({ node, followUp: f }) => f.ownerId === s.toUserId
      && f.createdAt.getTime() >= s.createdAt.getTime() && f.createdAt.getTime() <= s.截止.getTime()
      && !不是沟通的类型.includes(f.type) && !(f.title ?? "").startsWith(同号标题) && node !== 同号节点);
    const r = 出.get(s.toUserId)!;
    r.首通.分母++;
    r.有效.分母++;
    if (记的.length) r.首通.分子++;
    if (记的.some((x) => 是有效沟通({ ...x.followUp, 附件: 附件们.get(x.followUp.id) }, x.node, 词))) r.有效.分子++;
  }
}

type 合并行 = { fromId: string; intoId: string; at: Date; 挪的: string[] };

/** 这些项目牵到的、还生效的项目合并单（并进去的、被并进来的、再往下并的），一层层取 */
async function 读合并们(项目ids: readonly string[]): Promise<合并行[]> {
  const 出 = new Map<string, 合并行>();
  const 查过 = new Set<string>();
  let 要查 = [...项目ids];
  while (要查.length) {
    要查.forEach((id) => 查过.add(id));
    const 行 = await 分段查(要查, (ids) => prisma.entCustomerMerge.findMany({ where: { kind: 项目单, status: 单已合并, OR: [{ fromId: { in: ids } }, { intoId: { in: ids } }] },
      select: { id: true, fromId: true, intoId: true, at: true, detail: true },
    }));
    for (const m of 行) {
      const 改指 = (JSON.parse(m.detail ?? "{}") as { 改指?: Record<string, string[]> }).改指;
      出.set(m.id, { fromId: m.fromId, intoId: m.intoId, at: m.at, 挪的: 改指?.["followUpProject.projectId"] ?? [] });
    }
    要查 = [...new Set(行.filter((m) => 查过.has(m.fromId)).map((m) => m.intoId))].filter((id) => !查过.has(id));
  }
  return [...出.values()];
}

/**
 * 每个样本项目「算它名下」的沟通：现在挂着的 − 合并挪进来的 + 合并时挪走的（撤回过的合并单不算，行已挪回）；
 * 并掉了的，合并以后在留下的项目上记的也算它的。只取样本项目牵到的、记录人是这些人、落在时限窗口里的
 */
async function 读样本沟通(样本: readonly { projectId: string; toUserId: string; createdAt: Date; 截止: Date }[]) {
  const 项目ids = [...new Set(样本.map((s) => s.projectId))];
  const 合并们 = await 读合并们(项目ids);
  const 并掉 = new Map(合并们.map((m) => [m.fromId, m]));
  const 链 = (id: string) => {
    const 列: 合并行[] = [];
    for (let m = 并掉.get(id); m && !列.includes(m); m = 并掉.get(m.intoId)) 列.push(m);
    return 列;
  };
  const 记录人 = [...new Set(样本.map((s) => s.toUserId))];
  const 记录条件 = {
    deletedAt: null,
    createdAt: { gte: new Date(Math.min(...样本.map((s) => s.createdAt.getTime()))), lte: new Date(Math.max(...样本.map((s) => s.截止.getTime()))) },
  };
  const select = { followUpId: true, projectId: true, node: true, followUp: { select: { id: true, type: true, title: true, content: true, createdAt: true, ownerId: true, dup: { select: { followUpId: true } } } } } as const;
  const [挂的, 挪走的] = await Promise.all([
    分段查(记录人, (人) => 分段查([...new Set([...项目ids, ...项目ids.flatMap((id) => 链(id).map((m) => m.intoId))])], (ids) => prisma.followUpProject.findMany({ where: { projectId: { in: ids }, followUp: { ...记录条件, ownerId: { in: 人 } } }, select }))),
    分段查(记录人, (人) => 分段查([...new Set(合并们.flatMap((m) => m.挪的))], (ids) => prisma.followUpProject.findMany({ where: { followUpId: { in: ids }, followUp: { ...记录条件, ownerId: { in: 人 } } }, select }))),
  ]);
  const 按项目 = new Map<string, typeof 挂的>();
  for (const f of 挂的) 按项目.set(f.projectId, [...(按项目.get(f.projectId) ?? []), f]);
  const 按编号 = new Map(挪走的.map((f) => [f.followUpId, f]));
  const 移入 = new Map<string, Set<string>>();
  for (const m of 合并们) 移入.set(m.intoId, new Set([...(移入.get(m.intoId) ?? []), ...m.挪的]));

  return new Map(项目ids.map((id) => {
    const 自己 = (按项目.get(id) ?? []).filter((f) => !移入.get(id)?.has(f.followUpId));
    const 走的 = (并掉.get(id)?.挪的 ?? []).flatMap((x) => 按编号.get(x) ?? []).filter((f) => !移入.get(id)?.has(f.followUpId));
    const 以后 = 链(id).flatMap((m) => (按项目.get(m.intoId) ?? []).filter((f) => f.followUp.createdAt.getTime() >= 并掉.get(id)!.at.getTime() && !移入.get(m.intoId)?.has(f.followUpId)));
    return [id, [...自己, ...走的, ...以后]] as const;
  }));
}

/** 这次分给他以后，最迟什么时刻要回；null = 停表中走不满 */
async function 回复时限(p: { replyStartAt: Date | null; replyEndAt: Date | null }, 人: string, 分于: Date, 钟: Awaited<ReturnType<typeof 读周末钟>>, 现在: Date, 停起: Date | null): Promise<Date | null> {
  const 约 = 超时基准(p);
  const 按分配 = !约;
  const since = 约 && 约.getTime() > 分于.getTime() ? 约 : 分于;
  const 照常 = 约 ? 被指定者照常({ 按分配 }, since, 约) : false;
  const 口径 = 按分配 ? 首条口径(钟, 人, { since, overdueAt: null }) : null;
  const 一步后 = () => (口径 ? 首条提醒到期(口径.since, 口径.休息日照常) : 超时提醒到期(since, 照常));
  if (停起) {
    // 和超时扫描同一个入口：返回 null = 这一步的前一步早于停表打开时刻，照旧算法走一步再问
    let overdueAt: Date | null = null, overdue2At: Date | null = null;
    for (;;) {
      const r = await 停表该做(人, { 按分配, since, overdueAt, overdue2At, 夜里照常: 照常 }, 现在, 停起, true);
      if (r) return r.收回;
      if (!overdueAt) overdueAt = 在途算(since, 一步后);
      else if (口径 && !overdue2At) overdue2At = 首条步后(overdueAt, 口径.休息日照常);
      else break;
    }
  }
  return 在途算(since, () => (口径 ? 首条转出到期({ overdueAt: 一步后() }, 口径.休息日照常) : 超时转出到期(一步后(), 照常)));
}
