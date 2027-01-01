/**
 * 「待复核的线索」里「我现在能代判」的那几条（T-0899，P-线索-07 / 08）：代判人多半看不到这个项目，在列表上直接判，不放开项目页、客户页。
 * 资格只认 我能代判（lead-verify-creator.ts）：这里先用 可能是代判人、该谁代判（内存里算）、没并走、「这一轮的 90 分钟通知已发」把候选缩小，最后逐条问它，不另写一份。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/biz-core/org";
import { 可选项 } from "@/lib/biz-core/dict";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 待复核带凭证 } from "@/lib/biz-core/invalid-proof-view";
import { 重复咨询来源 } from "@/lib/project-core/system-created"; import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 分段查 } from "@/lib/sql-chunk";
import { 跨并重新起算时刻们 } from "@/lib/enterprise/project-merge-request";
import { 项目合并单们 } from "@/lib/biz-core/project-merge-guard";
import { 我能代判, 可能是代判人, 该谁代判, 步起点, 并后起点, 换手时刻们, 通知键头, 代判键后缀, 代判通知种类 } from "@/lib/project/lead-verify-creator";
import { 补项目去 } from "@/lib/project/customer-detail-direct"; import { 打得开项目的 } from "@/lib/biz-core/project-links";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 有效线索节点 } from "@/lib/biz-core/stage-gates";
import { 项目列, 能拍板, type 待复核项, type 谁 } from "@/lib/project/lead-verify"; import { 无效交给, 实际待 } from "@/lib/biz-core/lead-verify-route";
import { 初判代判者 } from "@/lib/project-core/org-core";

/** 列表最多摆几条；还有更多时页面写「只列前 N 条」 */
export const 代判最多列 = 20;
/** 一次最多逐条核几条资格（粗筛以后）、最多取几条候选项目（粗筛以前，只为防意外的大表） */
const 最多核 = 60, 最多取 = 2000;

export type 代判区 = NonNullable<Awaited<ReturnType<typeof 我能代判>>> & { 原因选项: string[]; 原因字数上限: number | null; /** 传得了客户终止凭证（同 api/invalid-proof：读得到项目、能管项目）；传不了的界面写明原因、不摆上传钮 */ 能传凭证: boolean };
export type 代判项 = Omit<待复核项, "步"> & {
  步: "销售初判" | "市场复核" | "销售终验"; 代判: 代判区;
  /** 他打不开这个项目：名字不给点，文字里的号码打码 */
  打不开?: true;
};

/**
 * 有没有还在等的线索发过 90 分钟代判通知（一句，三处页面每次打开都问）：没有就谁都没得代判，不用再查项目。只会多放行，不会漏：真资格仍由下面逐条核。
 * 先按人（含已停用的）走 EntNotice 的 userId + dedupeKey 唯一索引，只碰 verify-timeout: 开头那一段；再按键里的项目 id 走主键看还在不在等。
 * 不按通知时刻设下界：等了很久还没判的也要列。CROSS JOIN 是给 SQLite 定连接顺序，免得改成整表扫通知
 */
export const 有在等的代判句 =
  `SELECT 1 AS "有" FROM "User" u CROSS JOIN "EntNotice" n CROSS JOIN "Project" p WHERE n."userId" = u."id" AND n."dedupeKey" >= ? AND n."dedupeKey" < ? ` +
  `AND substr(n."dedupeKey", -3) = ? AND n."kind" = ? AND p."id" = substr(n."dedupeKey", 16, instr(substr(n."dedupeKey", 16), ':') - 1) ` +
  `AND p."source" = ? AND p."phase" = '线索' AND p."result" IS NULL AND p."deletedAt" IS NULL LIMIT 1`;
/** 键头的起止。绑成参数，不写进句子：句里带分号就进不了只读通道（read-pool.ts 的 只读SQL），会去排唯一的写连接 */
export const 代判键段 = ["verify-timeout:", "verify-timeout;"] as const;
const 有在等的代判 = async () => (await prisma.$queryRawUnsafe<unknown[]>(有在等的代判句, ...代判键段, 代判键后缀, 代判通知种类, 重复咨询来源)).length > 0;

export async function 我能代判的(me: 谁, 现在: Date = new Date()): Promise<{ 们: 代判项[]; 还有: boolean }> {
  const 空 = { 们: [], 还有: false };
  if (!(await 有在等的代判())) return 空;
  // 看不看得到项目、凭证要按本人的范围算，所以放在 看全部 外面（同 待我复核的）
  const 客户of = new Map<string, string>();
  const { 行, 还有 } = await 看全部(async () => {
    const 满90 = new Date(现在.getTime() - 90 * 60_000);
    const 在等 = { source: 重复咨询来源, phase: "线索", node: 有效线索节点, result: null, ...项目不在公海, awaitAssignAt: null, deletedAt: null, createdAt: { lte: 满90 } };
    const 无 = { 行: [] as 代判项[], 还有: false };
    const [org, 创建人们] = await Promise.all([读组织(), prisma.project.findMany({ where: 在等, distinct: ["creatorId"], select: { creatorId: true } })]);
    const 我管的 = 创建人们.map((c) => c.creatorId).filter((c) => 可能是代判人(org, c, me.id));
    if (!我管的.length) return 无;
    // 建的人分段查：每段各取最早的 最多取 条，拼起来再按同一顺序排、截到 最多取，和一句查的结果一样
    const 列 = { ...项目列, createdAt: true, updatedAt: true, entLeadVerify: true } as const;
    const 取的 = (await 分段查(我管的, (段) => prisma.project.findMany({ where: { ...在等, creatorId: { in: 段 } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 最多取, select: 列 })))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, 最多取);
    // 粗筛：这一步按组织真该他代判的才留（建线索的人在岗时轮不到系统管理员，不占名额）；「待我复核的」已经列着的也不要
    const 交给 = await 无效交给(org);
    const 候选 = 取的.flatMap((r) => {
      const v = r.entLeadVerify, p = { ...r, 代判人: 初判代判者(v) };
      const 该 = 该谁代判(org, p, v, 实际待(v?.pending ?? null, 交给));
      if (!该?.代.人们.includes(me.id) || (该.步 === "市场复核" && 能拍板(me, "市场复核", p, org))) return [];
      return [{ ...p, 等步: 该.步 }];
    });
    if (!候选.length) return 无;
    // 发过 90 分钟通知的才往下核（键 = verify-timeout:项目:起钟:90）
    const 最早 = new Date(Math.min(...候选.map((p) => p.createdAt.getTime())));
    const 发过 = new Set((await prisma.entNotice.findMany({
      where: { kind: 代判通知种类, createdAt: { gte: 最早, lte: 现在 }, dedupeKey: { startsWith: "verify-timeout:", endsWith: 代判键后缀 } }, select: { dedupeKey: true },
    })).map((n) => n.dedupeKey));
    const 发过的项目 = new Set([...发过].map((k) => k.split(":")[1])), 有通知 = 候选.filter((p) => 发过的项目.has(p.id));
    // 已并走的、换手或并入申请结束后重新起算还没满 90 分钟的（通知是旧一轮的）：点了也判不了，不占名额。起点算法同 我能代判；等得最久的在前
    const ids = 有通知.map((p) => p.id);
    const [换手, 重起, 单们] = await Promise.all([
      换手时刻们(有通知.filter((p) => p.等步 === "销售初判").map((p) => p.id)), 跨并重新起算时刻们(prisma, ids),
      分段查(ids, async (段) => [...(await 项目合并单们(prisma, 段, 现在))]),
    ]);
    const 并走 = new Set(单们.filter(([, 单]) => 单.我是 === "被并").map(([id]) => id));
    const 都要核 = 有通知.flatMap((p) => {
      const 起 = 并走.has(p.id) ? null : 并后起点(步起点(p.等步, p.entLeadVerify, p.createdAt, 换手.get(p.id)), 重起.get(p.id));
      return 起 && 发过.has(`${通知键头(p.id, 起)}${代判键后缀}`) ? [{ ...p, 等自: 起.getTime() }] : [];
    }).sort((a, b) => a.等自 - b.等自), 要核 = 都要核.slice(0, 最多核);
    if (!要核.length) return { ...无, 还有: 取的.length === 最多取 };
    const [原因选项, 规则, 人们] = await Promise.all([
      可选项("invalid"), 生效组织规则(), 分段查([...new Set(要核.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })),
    ]);
    const 名 = new Map(人们.map((u) => [u.id, u.name]));
    const 出: 代判项[] = [];
    for (const p of 要核) {
      const 代 = await 我能代判(me.id, p.id, 现在);
      if (!代 || 代.步 === "总管理终判") continue;
      if (出.length === 代判最多列) return { 行: 出, 还有: true };
      const v = p.entLeadVerify;
      客户of.set(p.id, p.customerId);
      出.push({
        projectId: p.id, 项目: p.name, 负责人: 名.get(p.ownerId) ?? "", 步: 代.步, 更新于: v?.updatedAt ?? p.updatedAt,
        // 只给判这一步要看的：等负责人判定没有前情；复核看初判写的；确认看复核写的
        无效原因: 代.步 === "销售初判" ? null : v?.invalidReason ?? null, 初判说明: 代.步 === "市场复核" ? v?.verifyNote ?? null : null,
        复核说明: 代.步 === "销售终验" ? v?.reviewNote ?? null : null, 异议说明: null,
        代判: { ...代, 原因选项, 原因字数上限: 规则.阶段.无效原因上限, 能传凭证: 能管项目(me, p, org) },
      });
    }
    return { 行: 出, 还有: 都要核.length > 最多核 || 取的.length === 最多取 };
  });
  if (!行.length) return { 们: [], 还有 };
  const 码 = (s: string | null) => s && 通知文字打码(s);
  const 开 = new Set<string>();
  for (const r of 行) if ((await 打得开项目的([me.id], r.projectId)).has(me.id)) 开.add(r.projectId);
  const 打 = await 名字打码器(me.id); // 打得开的名字按看的人打（T-1099）；在 看全部 外面建
  const 遮好 = 行.map((r): 代判项 => (开.has(r.projectId) ? { ...r, 项目: 打.名(r.项目, 客户of.get(r.projectId)) } : { ...r, 打不开: true, 项目: 通知文字打码(r.项目), 无效原因: 码(r.无效原因), 初判说明: 码(r.初判说明), 复核说明: 码(r.复核说明), 代判: { ...r.代判, 能传凭证: false } }));
  const 带证 = await 待复核带凭证(me, 遮好);
  return { 们: await 补项目去(me, 带证, (r) => (r.打不开 ? null : r.projectId)), 还有 };
}

/** 项目页、客户页、首页三处取数：没读出来不连累整页，当没有 */
export const 我能代判的稳 = (me: 谁): ReturnType<typeof 我能代判的> =>
  我能代判的(me).catch((e) => { console.error("[我能代判] 没读出来", e); return { 们: [], 还有: false }; });

/** 并成页面上那一份：同一个项目已在「待我复核的」里就不再列代判的；时间转成字 */
export const 并代判 = (复核: 待复核项[], 代: { 们: 代判项[] }) => {
  const 有 = new Set(复核.map((r) => r.projectId));
  return [...复核, ...代.们.filter((r) => !有.has(r.projectId))].map((r) => ({ ...r, 更新于: r.更新于.toISOString() }));
};

/** 项目页打不开时去不去「待复核的线索」：现在轮到他代判就去；去向是「无」（没有别处可去）的，收过这条线索的 90 分钟代判通知也去（含已判完）；「转向」的判完照旧转向 */
export async function 代判去列表(meId: string, projectId: string, 去向: "无" | "转向"): Promise<boolean> {
  if (await 我能代判(meId, projectId)) return true;
  if (去向 === "转向") return false;
  return !!(await prisma.entNotice.findFirst({
    where: { userId: meId, kind: 代判通知种类, dedupeKey: { startsWith: `verify-timeout:${projectId}:`, endsWith: 代判键后缀 } }, select: { id: true },
  }));
}
