/**
 * 渠道看板的读库部分（11-03）：取项目（带创建时间、线索判定、节点日志）和投入（带日期），交给 channel-dash.ts 的 算看板底数。
 * 项目范围和渠道列表的统计是同一个条件（channel-stats-db.ts 的 渠道项目条件），也同样走带企业版范围扩展的 prisma，
 * 所以看板和列表数的是同一批项目。
 */
import { 有效类别们, 留痕号, 待归纳类, type 生效类别 } from "@/lib/enterprise/reason-class-read";
import { 包库 } from "@/lib/pack-db";
import { 读项目 } from "@/lib/pack-read";
import { 统计起算条件 } from "@/lib/enterprise/stats-start";
import { 项目算哪个渠道 } from "@/packs/channels/lib/channel-stats";
import { 渠道项目条件, 取渠道底, type 渠道底 } from "@/packs/channels/lib/channel-stats-db";
import { 算看板底数, 算公海底数, type 看板底数, type 看板区间, type 看板入池, type 公海底数, type 入池方式, type 看板项目 } from "@/packs/channels/lib/channel-dash";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 拆退回原因 } from "@/lib/enterprise/unified-pool"; import { 离职理由们, 系统操作人 } from "@/lib/biz-core/leave-reasons";
import { 无主入池理由 } from "@/lib/enterprise-import/project-target";
import { 是补建 } from "@/lib/project-core/system-created";
import { 合计金额, 计入别币, 待核算数 } from "@/lib/project/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";

const prisma = 包库("渠道");

/**
 * 区间 = 地址栏「自定义」那一段（日期段界() 算好的两个瞬间）；不带就只算三个预设档。
 * 看的人（11-11）：带了再分每条项目点进去在项目列表 / 公海页 / 两边都不列（名单落点，同渠道列表），TOP5 拆「列表里 N 条、另 M 条在公海」
 */
export async function 读看板底数(渠道ids: string[], 今: Date = new Date(), 区间?: 看板区间 | null, 看的人?: { id: string }, 底?: Promise<渠道底>): Promise<看板底数> {
  if (渠道ids.length === 0) return 算看板底数([], [], [], 今, 区间);
  // 底：渠道页和列表统计共用的那一份（channel-stats-db.ts 取渠道底，11-18 提速），给了就不再读库；渠道要是同一批
  const d = await (底 ?? 取渠道底(渠道ids, 看的人));
  // 市场判定（E-951）：判开 / 判们 由 取渠道底 一趟读好，和渠道列表是同一份（开关关着 = 空表、界面不变）
  return 算看板底数(渠道ids, 看板项目们(d), d.投入们, 今, 区间, d.判开);
}

/** 看板数的那批项目（带 id）：底数和点开的名单（channel-funnel-list.ts）共用，两边数的是同一批 */
export function 看板项目们({ 行: 全行, 落点, 待认领们, 判开, 判们 }: 渠道底): (看板项目 & { id: string })[] {
  // 待认领（E-564）不进看板的数，同列表统计
  const 行 = 全行.filter((p) => !待认领们.has(p.id));
  const 开 = 结算开着();
  return 行.map((p) => ({
    id: p.id,
    channelId: 项目算哪个渠道(p.channelId, p.customer.channelId),
    phase: p.phase, result: p.result, amount: 合计金额(p, 开).数, currency: 合计金额(p, 开).币种, ...(待核算数(p, 开) ? { amountPending: true } : {}), createdAt: p.createdAt,
    // T-1034：合同合计里别的币种各进各的成交额，和渠道列表的累计成交同一份
    ...((别) => (别.length ? { 别币: 别 } : {}))(计入别币(p, 开)),
    ...(是补建(p) ? { 补建: true } : {}),
    判定: p.entLeadVerify?.verdict ?? null,
    ...(判开 ? { 市场判: 判们.get(p.id) ?? null } : {}),
    // 节点日志 取渠道底 已按时间排好：起步取头一条建项目的（同列表）
    起步: p.logs.find((l) => l.fromPhase === null)?.toPhase ?? "线索",
    节点们: p.logs.map((l) => ({ toPhase: l.toPhase, at: l.at })),
    signDate: p.signDate ?? null,
    ...(落点 ? { 名单: 落点.列表里.has(p.id) ? ("列表" as const) : 落点.公海里.has(p.id) ? ("公海" as const) : null } : {}),
  }));
}

/**
 * 进公海那一段的底数（11-04 P-界面-09，只给市场成员 / 市场管理）：圈 = 数谁创建的（市场成员 = 自己，市场管理 = 本人 + 实线下属）。
 * 归因按创建人，不按「我现在看得见」：分出去、进了公海的线索创建人本来就看不到了，所以几趟都走 看全部，只取数、不出明细。
 * 客户 11-05（X-10）：只数现在还在公海的（每条项目只拿它最近那回进公海，现在不在公海了就不算）；
 * 另数回收站（现在还在回收站里的项目）和验证判无效（线索验证最终判了无效、现在还是线索流失的）。
 * 分母「同期新建的线索」连回收站里的一起数：删了的也是这段时间建的，不然占比会超过 100%。
 * 口径见 channel-dash.ts 进公海那段注释
 */
export async function 读公海底数(渠道ids: string[], 圈: readonly string[], 今: Date = new Date(), 区间?: 看板区间 | null): Promise<公海底数> {
  if (渠道ids.length === 0 || 圈.length === 0) return 算公海底数([], [], [], 今, 区间);
  const 谁建的 = { creatorId: { in: [...圈] }, ...渠道项目条件(渠道ids, await 统计起算条件()) };
  const 渠道列 = { channelId: true, creatorId: true, customer: { select: { channelId: true } } } as const;
  const [线索们, 留痕们, 删了的, 验证们] = await 看全部(() => Promise.all([
    看已删(() => 读项目("渠道").project.findMany({ where: 谁建的, select: { ...渠道列, createdAt: true } })),
    读项目("渠道").projectNodeLog.findMany({
      // 导入时没负责人直接落进公海的不算「进」。别写 NOT: { reason }：SQL 里 reason 空的那几条也会被一起滤掉
      // 只要现在还在公海的项目（pooledAt 有值）；回收站里的项目连它的留痕一起被软删扩展滤掉，另走下面那趟
      where: { kind: "pool-release", project: { ...谁建的, pooledAt: { not: null } }, OR: [{ reason: null }, { reason: { not: 无主入池理由 } }] },
      select: {
        id: true, projectId: true, at: true, userId: true, reason: true,
        project: { select: { ...渠道列, customer: { select: { channelId: true, poolInvalidAt: true } }, entLeadVerify: { select: { invalidReason: true } } } },
      },
    }),
    看已删(() => 读项目("渠道").project.findMany({ where: { ...谁建的, deletedAt: { not: null } }, select: { id: true, deletedAt: true, ...渠道列 } })),
    读项目("渠道").entLeadVerify.findMany({
      // 判死时 verdict、finalResult 一起写成 无效线索、项目结局记 线索流失；后来被恢复（结局改了）就不算了
      where: { OR: [{ finalResult: "无效线索" }, { verdict: "无效线索" }], project: { ...谁建的, result: "线索流失", pooledAt: null } },
      select: { projectId: true, invalidReason: true, finalAt: true, reviewedAt: true, verifiedAt: true, updatedAt: true, project: { select: 渠道列 } },
    }),
  ]));
  // 每条项目只拿最近那回进公海：就是让它现在待在公海的那回（之前几回不算，不然出了公海又进来的会按老的那回落档）
  const 最近一回 = new Map<string, (typeof 留痕们)[number]>();
  for (const l of 留痕们) {
    const 旧 = 最近一回.get(l.projectId);
    if (!旧 || l.at.getTime() > 旧.at.getTime()) 最近一回.set(l.projectId, l);
  }
  // T-1086：原因排行认归好的类别，没归好的单列「待归纳」；没有类别行的老数据照旧按原文
  const 回们 = [...最近一回.values()];
  const 退类 = await 有效类别们(prisma, "项目退公海", 回们.map((l) => ({ sourceId: 留痕号(l.projectId, l.id), 原文: 拆退回原因(l.reason) })));
  const 无效类 = await 有效类别们(prisma, "判无效", [
    ...回们.map((l) => ({ sourceId: l.projectId, 原文: l.project.entLeadVerify?.invalidReason })),
    ...验证们.map((v) => ({ sourceId: v.projectId, 原文: v.invalidReason })),
  ]);
  const 排行名 = (类: Map<string, 生效类别>, sourceId: string, 原: string | null): string | null => {
    const k = 类.get(sourceId);
    return k === undefined ? 原 : k?.名 ?? 待归纳类;
  };
  const 入池们: 看板入池[] = 回们.map((l) => {
    const p = l.project;
    // 判无效 = 还在公海、客户被标了无效
    const 方式: 入池方式 = 离职理由们.includes(l.reason ?? "") ? "离职交接" : p.customer.poolInvalidAt ? "判无效" : l.userId === 系统操作人 ? "超时回收" : "被退回";
    return {
      projectId: l.projectId, channelId: 项目算哪个渠道(p.channelId, p.customer.channelId), creatorId: p.creatorId, at: l.at, 方式,
      原因: 方式 === "被退回" ? 排行名(退类, 留痕号(l.projectId, l.id), 拆退回原因(l.reason)) : 方式 === "判无效" ? 排行名(无效类, l.projectId, p.entLeadVerify?.invalidReason?.trim() || null) : null,
    };
  });
  for (const p of 删了的) {
    入池们.push({ projectId: p.id, channelId: 项目算哪个渠道(p.channelId, p.customer.channelId), creatorId: p.creatorId, at: p.deletedAt!, 方式: "回收站", 原因: null });
  }
  for (const v of 验证们) {
    const p = v.project;
    入池们.push({
      projectId: v.projectId, channelId: 项目算哪个渠道(p.channelId, p.customer.channelId), creatorId: p.creatorId,
      // 终判那一刻落档；市场复核 / 销售初判就判死的没有终判时间，按复核 / 初判时间
      at: v.finalAt ?? v.reviewedAt ?? v.verifiedAt ?? v.updatedAt, 方式: "验证判无效", 原因: 排行名(无效类, v.projectId, v.invalidReason?.trim() || null),
    });
  }
  return 算公海底数(
    渠道ids,
    入池们,
    线索们.map((p) => ({ channelId: 项目算哪个渠道(p.channelId, p.customer.channelId), creatorId: p.creatorId, createdAt: p.createdAt })),
    今,
    区间,
  );
}
