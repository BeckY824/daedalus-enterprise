/**
 * 企业版「点评后项目有进展，提醒点评人」（F-072，E-1029 选 A）。
 *
 * 口径（Even 原话）：点评后 30 天内，被点评的项目推进到下一个节点或新增跟进记录，给点评人发站内提醒；
 * 同一个项目一天合成一条；提醒里给「不再提醒这个项目」。改客户资料（电话、地址这类）不算进展，不提醒。
 *
 * 实现：
 * - 触发只在两处收口：节点写入（lib/project/node-write.ts 改项目节点 / 批量改项目节点）和新增沟通挂项目（记项目沟通、客户页挂项目、查重领取记沟通）。
 *   改客户资料、改项目名 / 金额这类写入不经过这里。导入的历史沟通、同号再次录入的系统留痕不算进展，不调。
 * - 点评人 = 这个项目上点评主题（EntCoachTopic，没被系统管理员软删）的发起人。「30 天内」= 他对该项目最近一次点评的时间起算 30 天，
 *   事件发生那一刻拿「现在」比（现在由调用方传，测试注入；不另设定时任务）。
 * - 停用下级建的项目离职交接走后，旧上级（停用者的直属上级）不再收（收件人判定带转让痕，T-0643）。在途：已落库的提醒不追删（已发出就是已发出）；
 *   交接和推进两人同时操作以先提交的为准（SQLite 写事务串行，这里在同一事务里读转让痕）：推进先提交 = 已发；交接先提交 = 不发。
 * - 推进的人自己是点评人：不提醒自己。看不到这个项目的点评人（权限变了、停用）：不提醒（能看项目，同点评读取那条）。
 * - 一天一条：键 = review-progress:项目:北京日，同一点评人同一项目同一北京自然日只留一行，后来的事件改这一行的摘要、
 *   重新标未读、把时间顶到最新（铃铛靠最新时间知道有新的）。摘要「推进到「X」；新增 N 条跟进」，合并时从旧摘要里读回 N（合成摘要）。
 * - 不再提醒这个项目：记一行静音（EntNotice，种类 点评进展静音，键 review-progress-mute:项目，建时已读、铃铛里不列），不加表。
 *   「再次点评即恢复」：静音只管静音那一刻之前的点评——他之后又点评了这个项目（最近一次点评比静音晚），静音自然失效。
 * - 只发站内，不推飞书（feishuStatus 直接记「没推」）。
 * 一律走传进来的 tx 写（调用方在事务里，SQLite 上事务外再开写连接会等锁）；出任何错只记日志、不往外抛，不挡节点推进和记沟通。
 */
import type { Prisma } from "@/generated/prisma";
import { randomUUID } from "node:crypto";
import { 能力, 能力表 } from "@/lib/capability";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 读组织于 } from "@/lib/biz-core/org";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/biz-core/permissions";
import { 读离职交接自 } from "@/lib/biz-core/offboard-trace";
import { 北京日 } from "@/lib/biz-core/cn-workday";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";

export const 点评进展种类 = "点评进展";
export const 点评进展静音种类 = "点评进展静音";
/** 点评后多少天内的进展才提醒 */
export const 点评提醒天 = 30;
const 进展键前缀 = "review-progress:";
const 静音键前缀 = "review-progress-mute:";

export const 进展键 = (projectId: string, 现在: Date) => `${进展键前缀}${projectId}:${北京日(现在)}`;
export const 静音键 = (projectId: string) => `${静音键前缀}${projectId}`;
/** 铃铛里的一行是点评进展提醒时，从它的去重键读回项目 id（认不出 = null） */
export function 静音项目of(kind: string, dedupeKey: string): string | null {
  if (kind !== 点评进展种类 || !dedupeKey.startsWith(进展键前缀)) return null;
  const 余 = dedupeKey.slice(进展键前缀.length);
  const i = 余.lastIndexOf(":");
  return i > 0 ? 余.slice(0, i) : null;
}

export type 进展事件 = { 种: "节点"; 到: string } | { 种: "跟进" };

/** 把新事件合进当天已有的摘要（旧摘要为空 = 当天第一条）。节点取最新一次，跟进条数累加 */
export function 合成摘要(旧: string | null | undefined, 事件: 进展事件): string {
  const 旧节点 = 旧 ? /推进到「(.*?)」/.exec(旧)?.[1] ?? null : null;
  const 旧条数 = 旧 ? Number(/新增 (\d+) 条跟进/.exec(旧)?.[1] ?? 0) : 0;
  const 节点 = 事件.种 === "节点" ? 事件.到 : 旧节点;
  const 条数 = 事件.种 === "跟进" ? 旧条数 + 1 : 旧条数;
  return [节点 ? `推进到「${节点}」` : "", 条数 > 0 ? `新增 ${条数} 条跟进` : ""].filter(Boolean).join("；");
}

export type 进展入参 = { projectId: string; /** 做这件事的人（本人推进 / 写跟进不提醒自己） */ 谁: string; 事件: 进展事件; 现在?: Date; /** 批量时调用方在循环外读一次传进来，省得每个项目重读整张组织表 */ org?: Awaited<ReturnType<typeof 读组织于>> };

/**
 * 在事务里调。节点真的变了、沟通真的记下了才调（调用方判）。返回新记或合并了几位点评人（给测试看）；从不抛。
 * 注意：「先查后建（findUnique 再 create / update）+ 吞唯一约束错」这套并发处理只适用于 SQLite（写事务串行、同一时刻只有一个写者）；
 * 换成别的库（多写连接并发）要改成 upsert 或显式重试，不能照搬。
 */
export async function 点评后有进展(tx: Prisma.TransactionClient, 入: 进展入参): Promise<number> {
  try {
    if (!能力(能力表.教练话题)) return 0;
    const 现在 = 入.现在 ?? new Date();
    const 线 = new Date(现在.getTime() - 点评提醒天 * 86_400_000);
    // 点评：这个项目上 30 天内的主题，按发起人取最近一次（没有比 线 更晚的 = 不在 30 天内）
    const 点评们 = await tx.entCoachTopic.findMany({
      where: { projectId: 入.projectId, deletedAt: null, createdAt: { gte: 线, lte: 现在 }, authorId: { not: 入.谁 } },
      select: { authorId: true, createdAt: true },
    });
    if (!点评们.length) return 0;
    const 最近 = new Map<string, Date>();
    for (const t of 点评们) if (!最近.has(t.authorId) || 最近.get(t.authorId)! < t.createdAt) 最近.set(t.authorId, t.createdAt);
    const 项目 = await 看全部(() => tx.project.findUnique({ where: { id: 入.projectId }, select: { id: true, name: true, ...权限项目选, customer: { select: { pool: { select: { customerId: true } } } } } }));
    if (!项目 || 项目.deletedAt) return 0;
    const 人们 = await 看全部(() => 分段查([...最近.keys()], (段) => tx.user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, role: true } })));
    if (!人们.length) return 0;
    const org = 入.org ?? await 读组织于(tx);
    const 判 = 带已加入(项目);
    const 名 = 公海名打码(项目.name, !!项目.pooledAt || !!项目.customer?.pool);
    const key = 进展键(项目.id, 现在);
    let 数 = 0;
    for (const u of 人们) {
      // 看不到这个项目了（权限变了）：不提醒
      // 停用下级建的项目：旧上级（直属）只在没离职交接走时才看得到，带上转让痕再判（T-0643；同详情页 / 数据层口径，在同一事务里读）
      if (!能看项目(u, { ...判, 离职交接自: await 读离职交接自(org, u.id, 项目, tx) }, org)) continue;
      // 不再提醒：静音之后他没再点评过才算静音
      const 静 = await tx.entNotice.findUnique({ where: { userId_dedupeKey: { userId: u.id, dedupeKey: 静音键(项目.id) } }, select: { createdAt: true } });
      if (静 && 最近.get(u.id)! <= 静.createdAt) continue;
      const 旧 = await tx.entNotice.findUnique({ where: { userId_dedupeKey: { userId: u.id, dedupeKey: key } }, select: { id: true, body: true } });
      const body = 通知文字打码(合成摘要(旧?.body, 入.事件)).slice(0, 2000);
      if (旧) {
        await tx.entNotice.update({ where: { id: 旧.id }, data: { body, readAt: null, createdAt: 现在 } });
      } else {
        await tx.entNotice.create({
          data: {
            id: randomUUID(), userId: u.id, kind: 点评进展种类, title: 通知文字打码(`项目「${名}」在你点评后有新进展`).slice(0, 200), body,
            link: `/projects/${项目.id}`, dedupeKey: key, createdAt: 现在, feishuStatus: "没推", feishuError: "点评进展提醒只发站内",
          },
        });
      }
      数++;
    }
    return 数;
  } catch (e) {
    console.warn("[点评进展提醒] 没记上：", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** 「不再提醒这个项目」：记（或刷新）这位点评人对这个项目的静音。再次点评后自动失效（见文件头） */
export async function 静音点评进展(db: Pick<Prisma.TransactionClient, "entNotice">, userId: string, projectId: string, 现在: Date = new Date()): Promise<void> {
  const 键 = 静音键(projectId);
  await db.entNotice.upsert({
    where: { userId_dedupeKey: { userId, dedupeKey: 键 } },
    create: { id: randomUUID(), userId, kind: 点评进展静音种类, title: "不再提醒这个项目的点评进展", body: "", link: null, dedupeKey: 键, readAt: 现在, createdAt: 现在, feishuStatus: "没推", feishuError: "静音记号不推送" },
    update: { createdAt: 现在, readAt: 现在 },
  });
}
