import type { Prisma } from "@/generated/prisma";
import { 建留下判 } from "@/lib/project-core/carry-stay";
import { 项目们撤培育计划 } from "@/lib/project-core/nurture-plan";
import { 转项目, 不跟着转的提醒, 别线判, 留别线项目条件 } from "@/lib/enterprise/carry-over-db";
import { 离职交接痕, 标接手带来 } from "@/lib/biz-core/carry-tasks";
import { 记换负责人 } from "@/lib/biz-core/owner-log-db";
import { 是将回收提醒 } from "@/lib/project-core/timeout";
import { 记放回人 } from "@/lib/biz-core/owner-trace-write";
import { 转让痕 } from "@/lib/project-core/db";
import { 进公海清组员, 进公海关主题 } from "@/lib/biz-core/pool-owner";
import { 进公海清负责人, 公海无负责人 } from "@/lib/project-core/pool-owner";
import { 进公海清验证 } from "@/lib/project-core/lead-verify-guard";
import { 客户名下在推项目进公海, 客户进公海清负责人 } from "@/lib/enterprise/pool-link";
import { 月份 } from "@/lib/biz-core/lead-assign";
import { 停用进公海理由, 停用项目进公海理由, 停用的同事, type 停用分拣结果 } from "@/lib/biz-core/offboard-db";
import { 换负责人 } from "@/lib/project-core/owner-write";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 进出公海重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 分片, 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 历任口 } from "@/packs/channel-tenure-steps";
import { 搬归属 } from "@/lib/packs-paused";

/**
 * 离职交接真动数据的两半（原来写在 settings/actions.ts deactivateUser 的事务里，2026-10-26 抽出来）：
 * 企业版「交接中」（规则「交接要接手人确认」，测试清单 D10）要把它拆开——放进公海的那半发起时就放，
 * 给接手人的那半等接手人确认了再给。规则关着时 deactivateUser 在同一笔事务里先后调这两半，顺序、写法和原来一字不差。
 * 两半都在调用方的事务里跑，分拣（停用分拣）也由调用方在同一笔事务里先做
 */

/** 给接手人的那半：客户改负责人（记历史负责人）、没做完的待办计划、线索、渠道（企业版连主渠道负责人）、项目。返回转走的项目 id */
export async function 离职转给接手人(
  tx: Prisma.TransactionClient,
  分: 停用分拣结果,
  id: string,
  接手人: string,
  操作人: string,
  记分配: boolean,
  /** 随客户给了接手人的同事待分配项目（原负责人、所在客户）：调用方事务提交后发 离职带走待分配通知；不传不收 */
  收同事待分配?: 同事待分配条[],
): Promise<string[]> {
  // 同事待分配的项目：转之前记下各自的负责人（转完负责人就是接手人了）
  const 同事待分配们 = 收同事待分配 && 分.清待分配.length && 分.项目.length
    ? await 分段查(分.清待分配, (段) => tx.project.findMany({ where: { id: { in: 段 }, ownerId: { notIn: [id, 接手人, ""] } }, select: { id: true, ownerId: true, customerId: true } }))
    : [];
  // 名下过千：SQLite 单条 SQL 参数上限 999，下面凡是整人名下的 id 数组都按 500 一段（同一事务内）
  for (const 段 of 分片(分.客户)) await tx.customer.updateMany({ where: { id: { in: 段 } }, data: { salesOwnerId: 接手人 } });
  // 历史负责人：每位转走的客户记一行「他 → 接手人」（D-36）；进公海的另记，见 离职放进公海
  await 记换负责人(tx, 分.客户.map((customerId) => ({ customerId, from: id, to: 接手人 })), 操作人, "deactivate");
  for (const 段 of 分片(分.待办)) await tx.task.updateMany({ where: { id: { in: 段 } }, data: { ownerId: 接手人 } });
  for (const 段 of 分片(分.计划)) await tx.followPlan.updateMany({ where: { id: { in: 段 } }, data: { ownerId: 接手人 } });
  await 标接手带来(tx, { 待办: 分.待办, 计划: 分.计划 }, id);
  /**
   * 线索、渠道原本漏了转交：
   *   线索      —— 留在停用的人名下，列表按负责人筛选时谁都看不到，等于丢了
   *   渠道负责人 —— Channel.channelOwnerId 还指着停用的人，之后这个渠道新带来的学员会继续算到一个离职的人头上
   */
  for (const 段 of 分片(分.线索)) await tx.lead.updateMany({ where: { id: { in: 段 } }, data: { ownerId: 接手人 } });
  if (记分配) await 记交接分配(tx, 分.线索, id, 接手人, 操作人);
  for (const 段 of 分片(分.渠道)) await 搬归属(() => tx.channel.updateMany({ where: { id: { in: 段 } }, data: { channelOwnerId: 接手人 } }));
  const 换时 = new Date();
  for (const 渠道id of 分.渠道) await 历任口.换人(tx, 渠道id, 接手人, 操作人, 换时);
  // 主渠道负责人（迁移 118）同渠道负责人：只换主渠道这一格，下面的子渠道各按自己的负责人走（上一句），已有客户身上的渠道负责人不动
  if (分.主渠道?.length) for (const 段 of 分片(分.主渠道)) await 搬归属(() => tx.entChannelMain.updateMany({ where: { id: { in: 段 }, ownerId: id }, data: { ownerId: 接手人 } }));
  // 项目：跟着转走的客户转（团队版整体转；企业版只带他负责的、同事待分配的，同转让客户），企业版再加上他负责、挂在别人客户上的。
  // 他的卡点认领行不在这里跟着走：停用的事务里另调 交接卡点（有交接人 / 直属上级 / 去掉三种去向）；
  // 同事待分配的、已停用同事进行中的（P-转-18）认领行是同事的，交接卡点管不到，跟着项目走（同转客户）。分.项目 被调用方清空时（没开项目模式）不动
  const 待分配 = new Set(分.清待分配);
  const 同事项目 = new Set([...分.清待分配, ...分.停用同事]);
  const 同事的 = 分.项目.filter((p) => 同事项目.has(p));
  const 其余 = 分.项目.filter((p) => !同事项目.has(p));
  // 转项目 的 where 里带 ownerId not 新，拆不了批，所以在这里按 500 一段调（每个项目各记各的转让痕，分段和一次调结果一样）
  const 转了: string[] = [];
  for (const 段 of 分片(其余)) 转了.push(...(await 转项目(tx, { id: { in: 段 }, ...项目不在公海 }, 接手人, 操作人, false, 离职交接痕)));
  const 转了同事: string[] = [];
  for (const 段 of 分片(同事的)) 转了同事.push(...(await 转项目(tx, { id: { in: 段 }, ...项目不在公海 }, 接手人, 操作人, true, 离职交接痕)));
  // 清待分配：同事待分配的；离职的人自己占着待分配、这次转过去的也清（P-转-20、X-84），转过去就是接手人的、算他持有
  const 清的 = [...同事的.filter((p) => 待分配.has(p)), ...转了];
  for (const 段 of 分片(清的)) await tx.project.updateMany({ where: { id: { in: 段 }, awaitAssignAt: { not: null } }, data: { awaitAssignAt: null } });
  if (收同事待分配) {
    const 真转了 = new Set(转了同事);
    收同事待分配.push(...同事待分配们.filter((p) => 真转了.has(p.id)).map((p): 同事待分配条 => ({ id: p.id, 原: p.ownerId, customerId: p.customerId })));
  }
  return [...转了, ...转了同事];
}

/**
 * 一批客户一次交给接手人（E-805：筛选 / 平均移交发起的「客户」类交接，一笔几百上千位）：和逐位调 带走一位（kind = deactivate、带项目）做的事一样，
 * 只是按 400 位一段批量查、批量写，每段固定十来句 SQL，不随客户数涨（逐位要 15–20 句，500 位会超 30 秒的事务）。
 * 改一处要改三处：带走一位（carry-over-db.ts）、带走一批（carry-over-batch.ts）和本函数是同一套步骤的三份写法。
 * 做的事：客户改负责人（只改此刻还归他、不在公海的）、他在这些客户上没做完的待办计划跟着走并标「接手带来」、项目（他自己的、同事待分配的、已停用同事进行中的）
 * 随客户走并记转让痕、记历史负责人（kind = deactivate）。线索、渠道不带（只有「全部交给」带）。返回真转了的客户 id（按传入顺序）和随客户走的同事待分配项目
 */
export async function 离职带走一批客户(
  tx: Prisma.TransactionClient, 客户们原: readonly string[], 从: string, 到: string, 操作人: string, 带项目: boolean, 已确认的项目: readonly string[] = [],
): Promise<{ 转了: string[]; 同事待分配: 同事待分配条[]; 留别线?: number }> {
  const 客户们 = [...new Set(客户们原)]; // 同一 id 出现两次只算一位（历史负责人只记一行）
  const 转了: string[] = [];
  const 同事待分配: 同事待分配条[] = [];
  const 停用 = 带项目 ? await 停用的同事(tx, [从, 到]) : [];
  const 判 = 带项目 ? await 别线判(tx, 到) : null;
  let 留别线 = 0;
  // 一段的客户 id + 停用同事 id 要在 999 个参数以内
  const 每段 = Math.max(20, Math.min(400, 900 - 停用.length));
  // 先分段确认这些客户此刻还归他、不在公海；之后每段（段 = 真在的客户 id）固定十来句
  const 真在们: string[] = [];
  for (const 段 of 分片(客户们, 每段)) {
    const 真在 = new Set((await tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: 从, pool: { is: null } }, select: { id: true } })).map((c) => c.id));
    真在们.push(...段.filter((id) => 真在.has(id)));
  }
  for (const 段 of 分片(真在们, 每段)) {
    await tx.customer.updateMany({ where: { id: { in: 段 } }, data: { salesOwnerId: 到 } });
    转了.push(...段);
    // 1212A-70d：别线（和接手人不同线）的项目不随客户带走，和 带走一位 同一把尺（别线判，carry-over-db.ts），留在原负责人名下、可在离职交接页单独交给那条线的人
    const 别线ids = 带项目 && 判 ? new Set((await tx.project.findMany({ where: { AND: [{ customerId: { in: 段 } }, 判] }, select: { id: true } })).map((p) => p.id)) : new Set<string>();
    for (const id of 已确认的项目) 别线ids.delete(id); // T-1752：确认过线的跟着走
    // 1212A-70f：留下的别线项目挂着的待办、跟进计划也留下（按客户 + 原负责人整批认，project/carry-stay.ts）
    const 留 = await 建留下判(tx, 段, 别线ids);
    const [计划们, 待办们] = await Promise.all([
      tx.followPlan.findMany({ where: { customerId: { in: 段 }, ownerId: 从, done: false }, select: { id: true, customerId: true, subject: true, projectId: true, afterSaleProjectId: true } }).then((r) => r.filter((x) => !留?.计划(x))),
      tx.task.findMany({ where: { customerId: { in: 段 }, ownerId: 从, done: false, AND: 不跟着转的提醒("deactivate") }, select: { id: true, title: true, customerId: true } }).then((r) => r.filter((x) => !留?.待办(x))),
    ]);
    for (const 片 of 分片(计划们.map((x) => x.id))) await tx.followPlan.updateMany({ where: { id: { in: 片 } }, data: { ownerId: 到 } });
    for (const 片 of 分片(待办们.map((x) => x.id))) await tx.task.updateMany({ where: { id: { in: 片 } }, data: { ownerId: 到 } });
    // 系统提醒（将回收提醒）不标「接手带来」：不是原负责人答应的活
    for (const 片 of 分片(计划们.map((x) => x.id))) await 标接手带来(tx, { 计划: 片 }, 从);
    for (const 片 of 分片(待办们.filter((t) => !是将回收提醒(t.title)).map((t) => t.id))) await 标接手带来(tx, { 待办: 片 }, 从);
    if (带项目) {
      const 只本线 = async (w: Prisma.ProjectWhereInput): Promise<string[]> => (await tx.project.findMany({ where: w, select: { id: true } })).map((p) => p.id).filter((x) => !别线ids.has(x));
      if (判 && 别线ids.size) 留别线 += (await tx.project.findMany({ where: { AND: [{ customerId: { in: 段 } }, 判, 留别线项目条件([从])] }, select: { id: true } })).filter((p) => 别线ids.has(p.id)).length;
      // 同事负责、正在待分配的：先查（他自己的转完也归接手人，不能混进来）
      const 待分配 = (await tx.project.findMany({ where: { customerId: { in: 段 }, ...项目不在公海, awaitAssignAt: { not: null }, ownerId: { notIn: [从, ""] } }, select: { id: true, ownerId: true, customerId: true } })).filter((p) => !别线ids.has(p.id));
      for (const 片 of 分片(await 只本线({ customerId: { in: 段 }, ...项目不在公海, ownerId: 从 }))) await 转项目(tx, { id: { in: 片 }, ...项目不在公海, ownerId: 从 }, 到, 操作人, true, 离职交接痕);
      if (待分配.length) {
        for (const 片 of 分片(待分配.map((p) => p.id))) {
          await 转项目(tx, { id: { in: 片 } }, 到, 操作人, true, 离职交接痕);
          await tx.project.updateMany({ where: { id: { in: 片 } }, data: { awaitAssignAt: null } });
        }
        同事待分配.push(...待分配.filter((p) => p.ownerId !== 到).map((p): 同事待分配条 => ({ id: p.id, 原: p.ownerId, customerId: p.customerId })));
      }
      for (const 停段 of 分片(停用)) for (const 片 of 分片(await 只本线({ customerId: { in: 段 }, ...项目不在公海, result: null, awaitAssignAt: null, ownerId: { in: 停段 } }))) await 转项目(tx, { id: { in: 片 }, ...项目不在公海, result: null, awaitAssignAt: null, ownerId: { in: 停段 } }, 到, 操作人, true, 离职交接痕);
    }
    await 记换负责人(tx, 段.map((customerId) => ({ customerId, from: 从, to: 到 })), 操作人, "deactivate");
  }
  return { 转了, 同事待分配, ...(留别线 ? { 留别线 } : {}) };
}

/**
 * 放进公海的那半（企业版「放进公海」方式，企业版入口现在拒绝这种方式，底层先按规则做好）：
 * 客户进客户公海，他自己负责的线索 / 商机项目一起进线索公海，客户负责人清空、他记历史（M-公海-03）；
 * 他负责、挂在别人客户上的线索 / 商机阶段项目放回线索公海。调用方要在事务外先 钉住老签约
 */
/** 返回进了公海的项目 id：事务提交后给录音的人发通知用（T-1173） */
export async function 离职放进公海(tx: Prisma.TransactionClient, 分: 停用分拣结果, 操作人: string): Promise<string[]> {
  const 进了: string[] = [];
  if (分.进公海客户.length) {
    const 客户们 = await 分段查(分.进公海客户, (段) => tx.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }));
    for (const 段 of 分片(分.进公海客户)) await tx.customerPool.createMany({ data: 段.map((customerId) => ({ customerId, userId: 操作人, reason: 停用进公海理由 })) });
    const 进公海时刻 = new Date();
    for (const 段 of 分片(客户们)) {
      进了.push(...(await 客户名下在推项目进公海(tx, 段, 操作人, 停用进公海理由, 进公海时刻)));
      await 客户进公海清负责人(tx, 段, 操作人);
    }
  }
  if (分.进公海项目.length) {
    const 们 = await 分段查(分.进公海项目, (段) => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, phase: true, node: true, result: true, customerId: true } }));
    // 企业版进公海清空负责人（pool-owner.ts），离职的人记在 pool-release 的 from 上 = 历史负责人。
    // 他没做完的待办不在这里关：离职交接里待办归接手人（停用分拣 待办）
    for (const 段 of 分片(们)) await tx.projectNodeLog.createMany({ data: 段.map((p) => 转让痕(p, 操作人, p.ownerId, null, "pool-release", 停用项目进公海理由)) });
    await 记放回人(tx, 们.map((p) => ({ id: p.id, 从: p.ownerId })));
    const 项目进公海时刻 = new Date();
    for (const 段 of 分片(分.进公海项目)) {
      await tx.project.updateMany({ where: { id: { in: 段 } }, data: { pooledAt: 项目进公海时刻, nextStepAt: null, nextStepText: null, awaitAssignAt: null, ...(进公海清负责人() ? 换负责人(公海无负责人) : {}) } });
      await 进公海清组员(tx, 段, 操作人);
      await 进公海清验证(tx, 段, 操作人);
      await 进公海关主题(tx, 段, 操作人, 项目进公海时刻);
      进了.push(...段);
      await 项目们撤培育计划(tx, { id: 操作人 }, 段);
    }
    // 挂在别人客户上的项目进了公海：那几位客户的状态重算（cust-status-auto-db.ts 进出公海重算）
    await 进出公海重算(tx, 们.map((p) => p.customerId));
  }
  return 进了;
}

/**
 * 企业版「线索分配」开着时，离职转给接手人的线索也记一行分配（EntLeadAssign），和手动分配同一张表：
 * 分配记录里查得到这条线索怎么到了接手人手上。只记还没转化的；不算进接手人当月的分配数（counted=false），
 * 交接来的不占配额；走哪条线不填，种类沿用这条线索最近一次分配的（没分配过 = 营销）
 */
async function 记交接分配(tx: Prisma.TransactionClient, 线索: string[], from: string, to: string, by: string) {
  if (!线索.length) return;
  const 没转化 = (await 分段查(线索, (段) => tx.lead.findMany({ where: { id: { in: 段 }, convertedAt: null }, select: { id: true } }))).map((l) => l.id);
  if (!没转化.length) return;
  const 上次 = new Map<string, string>();
  // 每段内按时间倒序、段间互不相交（同一线索的记录只会在自己那段里），所以分段后「先到的是最近的」仍成立
  for (const r of await 分段查(没转化, (段) => tx.entLeadAssign.findMany({ where: { leadId: { in: 段 } }, orderBy: { createdAt: "desc" }, select: { leadId: true, kind: true } }))) {
    if (r.leadId && !上次.has(r.leadId)) 上次.set(r.leadId, r.kind);
  }
  const 月 = 月份();
  await tx.entLeadAssign.createMany({
    data: 没转化.map((leadId) => ({ leadId, toUserId: to, fromUserId: from, byUserId: by, line: null, kind: 上次.get(leadId) ?? "营销", counted: false, month: 月 })),
  });
}
