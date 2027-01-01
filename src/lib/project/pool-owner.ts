/**
 * 项目公海里的负责人（企业版，11-01 会议 C-01）：项目进公海就清空负责人，原负责人只记在留痕里。
 *   - 清空：Project.ownerId 是非空列、没有外键（迁移只能加不能改约束，见 migrations/README.md），所以写空串 = 没人负责；
 *   - 历史负责人 = 最后一次进公海前的负责人 = 最近一条 pool-release 的 fromOwnerId（放回、超时回收、离职放进公海都记这一行）；
 *   - 历史负责人领不回（pool-rules 原负责人能领回）、看不到（原负责人看得到公海项目），没做完的待办进公海时关掉。
 * 开关都在 lib/project-core/pool-rules.ts；不是企业版 ownerId 照旧留着放回去的人，历史负责人照样按留痕认（两边一样）
 */
import { 创建人算市场成员 } from "@/lib/enterprise/creator-market";
import type { Prisma } from "@/generated/prisma";
import { 请求内记住 } from "@/lib/request-memo";
import { 有规矩 } from "@/lib/house-rules";
import { 公海规则, 进公海关待办尾 } from "@/lib/project-core/pool-rules";
import { 看全部, 主题写 } from "@/lib/team-scope";
import { 搬归属 } from "@/lib/packs-paused";
import { 为空或不是我 } from "@/lib/enterprise/pool-prev-owner-where";
import { 冷却起点, 还在冷却 } from "@/lib/enterprise/pool-cooldown";
import { 自动删头, 自动删话, 没发出条件 } from "@/lib/enterprise/rec-words";
import { 权限组织 } from "@/lib/enterprise/org";
import { 创建人只读看, 是兼管理员, 能看全部, 只读按线, type 权限项目, type 谁 } from "@/lib/enterprise/permissions";
import { 在推项目条件 } from "@/lib/project-core/active";
import { 进公海自动关 } from "@/lib/enterprise/rec-words";
import { 分段查 } from "@/lib/sql-chunk";
import { 不跟着转的提醒 } from "./self-reminders";

/** 冷却天数（T-1054）。动态引：本文件不静态引读库的那几个 */
const 冷却天数of = async (db?: object) => (await (await import("@/lib/enterprise/return-cooldown-setting")).读冷却天数(db));

/** 项目在公海里时 ownerId 写这个 */
export const 公海无负责人 = "";

/** 企业版、且规则要进公海清负责人 */
export function 进公海清负责人(): boolean {
  return 有规矩("公海") && 公海规则.进公海清负责人;
}

/** 项目进公海时 ownerId 改成什么：清负责人就是空串，不然照旧留着原来那位 */
export function 进公海后负责人(原: string): string {
  return 进公海清负责人() ? 公海无负责人 : 原;
}

/** 进公海清组员时记下的组员快照：操作日志 AuditLog 一个项目一行，action 是这个，detail 是组员数组 */
export const 清组员快照 = "pool-members";
type 组员快照 = { userId: string; roleId: string | null; inviteStatus: string; invitedById: string | null };

/**
 * 项目进线索公海时清掉组员（X-72、P-组员-01，企业版）：进组的、等回邀请的、拒绝过的都删。放回、超时回收、
 * 客户整体进公海连带、离职放进公海四处同一笔事务里调。领走后新负责人自己再拉组；系统管理员能改公海项目的组员（db.ts 能改组员）。
 * 清之前把组员记进操作日志（一个项目一行，清组员快照），撤销放进公海时按它还原（撤回清掉的组员）
 */
export async function 进公海清组员(tx: Pick<Prisma.TransactionClient, "projectMember" | "auditLog" | "user">, projectIds: string[], 操作人: string): Promise<void> {
  if (!projectIds.length) return;
  for (let i = 0; i < projectIds.length; i += 一批id数) {
    const 这批 = projectIds.slice(i, i + 一批id数);
    const 们 = await 看全部(() => tx.projectMember.findMany({ where: { projectId: { in: 这批 } }, select: { projectId: true, userId: true, roleId: true, inviteStatus: true, invitedById: true } }));
    if (!们.length) continue;
    const 按项目 = new Map<string, 组员快照[]>();
    // 待批的入组申请（APPLYING）只清、不进快照：撤销放进公海时不能把作废的申请复活
    for (const m of 们.filter((x) => x.inviteStatus !== "APPLYING")) {
      const { projectId, ...快照 } = m;
      按项目.set(projectId, [...(按项目.get(projectId) ?? []), 快照]);
    }
    if (按项目.size) {
      const 名 = (await tx.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? "系统";
      await tx.auditLog.createMany({ data: [...按项目].map(([projectId, 组员]) => ({
        userId: 操作人, userName: 名, action: 清组员快照, entity: "Project", entityId: projectId,
        summary: `项目进公海，清掉 ${组员.length} 位组员`, detail: JSON.stringify(组员),
      })) });
    }
    await 看全部(() => tx.projectMember.deleteMany({ where: { projectId: { in: 这批 } } }));
  }
}

/** 进公海自动关主题时 AuditLog 的 action（entity = EntCoachTopic，一个主题一行） */
export const 进公海关主题动作 = "pool-close";

/**
 * 项目进线索公海时，没关的教练主题自动关闭（11-17 评估，开关 coach-topic.ts 进公海自动关）：领走的新负责人不背给前任的待回复。
 * closedById 留空 = 系统关的；一个主题一行 AuditLog 留痕。和 进公海清组员 并排：放回、超时回收、客户整体进公海连带、离职放进公海四处同一笔事务里调。
 * 撤销放进公海不重开（关了就关了，发起人要接着说就再发一条）。不是企业版不动
 */
export async function 进公海关主题(tx: Pick<Prisma.TransactionClient, "entCoachTopic" | "entCoachRecording" | "auditLog" | "user">, projectIds: string[], 操作人: string, at: Date = new Date()): Promise<void> {
  if (!projectIds.length) return;
  await 放弃没发出的录音(tx, projectIds, at);
  if (!进公海自动关) return;
  for (let i = 0; i < projectIds.length; i += 一批id数) {
    const 这批 = projectIds.slice(i, i + 一批id数);
    const 们 = await tx.entCoachTopic.findMany({ where: { projectId: { in: 这批 }, status: { not: "已关闭" }, deletedAt: null }, select: { id: true, title: true } });
    if (!们.length) continue;
    await 搬归属(() => tx.entCoachTopic.updateMany({ where: { id: { in: 们.map((t) => t.id) }, status: { not: "已关闭" } }, data: { status: "已关闭", closedById: null, closedAt: at } }));
    const 名 = (await tx.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? "系统";
    await tx.auditLog.createMany({ data: 们.map((t) => ({
      userId: 操作人, userName: 名, action: 进公海关主题动作, entity: "EntCoachTopic", entityId: t.id, summary: `项目进公海，主题「${t.title}」自动关闭`,
    })) });
  }
}

/**
 * 录音点评（PR6）：项目进公海、进回收站时，上面没发出的录音（草稿、转写中、整理中）一起放弃（事务里，只改库）；
 * 删文件、给录的人发通知由清理一轮（rec-housekeep.ts）接着做。不看开关（关着也可能留着以前的草稿）
 */
export async function 放弃没发出的录音(tx: Pick<Prisma.TransactionClient, "entCoachRecording">, projectIds: string[], at: Date = new Date()): Promise<void> {
  if (!projectIds.length) return;
  for (let i = 0; i < projectIds.length; i += 一批id数) {
    const 们 = await tx.entCoachRecording.findMany({
      where: { projectId: { in: projectIds.slice(i, i + 一批id数) }, ...没发出条件 },
      select: { id: true, status: true, error: true },
    });
    // 逐条改：各自记下放弃前的状态（T-0889）；没发出的录音很少
    for (const r of 们) {
      await 搬归属(() => 主题写(() => tx.entCoachRecording.updateMany({
        where: { id: r.id, status: r.status, deletedAt: null },
        data: { status: "已放弃", deletedAt: at, error: `${自动删头}${自动删话.项目没了}`, heldStatus: r.status, heldError: r.error },
      })));
    }
  }
}

/**
 * 撤销放进公海时把那次清掉的组员还回去（X-72）：认 不早于 那次 pool-release 的最近一条清组员快照；
 * 已停用的、还回去的负责人自己不再进组；快照读不出来就不还。调用方在事务里、看全部 里调
 */
export async function 还原清掉的组员(tx: Pick<Prisma.TransactionClient, "projectMember" | "auditLog" | "user">, projectId: string, 放回时间: Date, 负责人: string): Promise<number> {
  const 快照行 = await tx.auditLog.findFirst({ where: { entity: "Project", entityId: projectId, action: 清组员快照, at: { gte: 放回时间 } }, orderBy: { at: "desc" }, select: { detail: true } });
  if (!快照行?.detail) return 0;
  let 组员: 组员快照[];
  try {
    const x = JSON.parse(快照行.detail) as unknown;
    组员 = Array.isArray(x) ? x.filter((m): m is 组员快照 => !!m && typeof m === "object" && typeof (m as 组员快照).userId === "string") : [];
  } catch {
    return 0;
  }
  const 在职 = new Set((await tx.user.findMany({ where: { id: { in: 组员.map((m) => m.userId) }, active: true }, select: { id: true } })).map((u) => u.id));
  const 已在 = new Set((await tx.projectMember.findMany({ where: { projectId }, select: { userId: true } })).map((m) => m.userId));
  const 还 = 组员.filter((m) => m.inviteStatus !== "APPLYING" && 在职.has(m.userId) && m.userId !== 负责人 && !已在.has(m.userId));
  if (!还.length) return 0;
  await tx.projectMember.createMany({ data: 还.map((m) => ({ projectId, userId: m.userId, roleId: m.roleId ?? null, inviteStatus: m.inviteStatus || "JOINED", invitedById: m.invitedById ?? null })) });
  return 还.length;
}

/** 企业版、且规则不让历史负责人看公海里的这个项目 */
export function 原负责人回避(): boolean {
  return 有规矩("公海") && !公海规则.原负责人看得到公海项目;
}

type 读痕 = Pick<Prisma.TransactionClient, "projectNodeLog">;
type 读项目 = { project: Pick<Prisma.TransactionClient["project"], "findMany" | "findFirst" | "findUnique"> };

/**
 * 按 id 查的大名单一批多少个：SQLite 一句最多 999 个参数，留足范围层那些条件的位置（11-02）。
 * 过限交给 Prisma 自己拆不靠谱：条件带否定拆不了（P2029），orderBy 字段没 select 拆完合不上（panic「no entry found for key」）
 */
export const 一批id数 = 400;

/** 几个项目各自的历史负责人（最近一条 pool-release 的 fromOwnerId）。没放回过的不在里面 */
export async function 历史负责人们(db: 读痕, projectIds: string[]): Promise<Map<string, string>> {
  const 们 = new Map<string, string>();
  const ids = [...new Set(projectIds)];
  // 同一个项目的留痕都在同一批，每批自己排好序就够。一批一批来：db 可能是事务
  for (let i = 0; i < ids.length; i += 一批id数) {
    const 行 = await 看全部(() => db.projectNodeLog.findMany({
      where: { projectId: { in: ids.slice(i, i + 一批id数) }, kind: "pool-release" },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      select: { projectId: true, fromOwnerId: true },
    }));
    const 看过 = new Set<string>();
    for (const l of 行) {
      if (看过.has(l.projectId)) continue;
      看过.add(l.projectId);
      if (l.fromOwnerId) 们.set(l.projectId, l.fromOwnerId);
    }
  }
  return 们;
}

/** 一个项目的历史负责人；没放回过 / 留痕没记人返回 null */
export async function 历史负责人(db: 读痕, projectId: string): Promise<string | null> {
  return (await 历史负责人们(db, [projectId])).get(projectId) ?? null;
}

/**
 * 现在在公海里、原负责人是这几位之一的项目 id（回避认 Project.poolPrevOwnerId，E-417 包 2：放进公海时写的「最近一次放进公海的人」，
 * 放回过、后来被别人领走再放回的看最后一次；领走时列留着、不在公海的不算）。复盘按人数「退回公海」用（企业版负责人已清空，按 ownerId 数不到了）。
 * 列的读取不被回避自己挡住：包 看全部
 */
export async function 公海里历史负责人是(db: 读项目, 人们: readonly string[]): Promise<string[]> {
  if (!人们.length) return [];
  const 天 = await 冷却天数of(db);
  const 行 = await 看全部(() => db.project.findMany({
    where: { pooledAt: { gte: 冷却起点(undefined, 天) }, deletedAt: null, poolPrevOwnerId: { in: [...人们] } }, // E-978：满 90 天的不算
    select: { id: true },
  }));
  return 行.map((r) => r.id);
}

/** 所在客户还在他 90 天冷却里的公海项目（T-0975，判定在 return-cooldown-db.ts）；动态引：那边引着本文件 */
export async function 冷却客户的(meId: string, 只看?: readonly string[]): Promise<{ id: string; creatorId: string }[]> {
  const [{ 冷却客户的公海项目 }, { prisma }] = await Promise.all([import("@/lib/enterprise/return-cooldown-db"), import("@/lib/prisma")]);
  return 冷却客户的公海项目(prisma, meId, 只看);
}

/**
 * 现在在公海里、我是历史负责人的项目 id（含所在客户还在我冷却里的，T-0975；原负责人回避开着才算，不然空）。列表、统一公海页用来把这些行剔掉
 */
export async function 我回避的公海项目(db: 读项目, meId: string): Promise<string[]> {
  if (!原负责人回避()) return [];
  // 客户页一次请求里项目区、沟通历史各要一次：请求内只读一遍（库一写过就现读）
  return 请求内记住(`回避公海项目:${meId}`, () => 读我回避的公海项目(db, meId));
}
async function 读我回避的公海项目(db: 读项目, meId: string): Promise<string[]> {
  // 市场成员创建人自己建的、自己放回的：回避只拦领、不拦看（E-855 / E-857，创建人算市场成员 一处判），不进这份「看不到」的名单
  if (创建人算市场成员(await 权限组织(), meId)) {
    const 天 = await 冷却天数of(db);
    const 行 = await 看全部(() => db.project.findMany({ where: { pooledAt: { gte: 冷却起点(undefined, 天) }, deletedAt: null, poolPrevOwnerId: meId, creatorId: { not: meId } }, select: { id: true } }));
    return [...new Set([...行.map((r) => r.id), ...(await 冷却客户的(meId)).filter((p) => p.creatorId !== meId).map((p) => p.id)])];
  }
  return [...new Set([...(await 公海里历史负责人是(db, [meId])), ...(await 冷却客户的(meId)).map((p) => p.id)])];
}

/**
 * 「不是我回避的公海项目」的 where（F-057：原来把名单整串塞 id notIn，退过上千个项目的人一开页面就 P2029）。
 * E-417 包 2 起直接按 Project.poolPrevOwnerId 写，不再有名单、上限和例外：不在公海，或 原负责人为空或不是我（为空或不是我，空列不被挡）。
 * 参数数恒定。没有要回避的（回避关着、库里没有我放回的公海项目）回 null，调用方不加条件，别人的查询一个字不变
 */
export async function 不回避条件(db: 读项目, meId: string): Promise<Prisma.ProjectWhereInput | null> {
  if (!原负责人回避()) return null;
  const 豁免创建 = 创建人算市场成员(await 权限组织(), meId); // 市场成员创建人自己放回的：回避只拦领、不拦看（E-855 / E-857）
  const 起点 = 冷却起点(undefined, await 冷却天数of(db));
  const 有 = await 看全部(() => db.project.findFirst({ where: { pooledAt: { gte: 起点 }, deletedAt: null, poolPrevOwnerId: meId, ...(豁免创建 ? { creatorId: { not: meId } } : {}) }, select: { id: true } }));
  if (!有) return null;
  return { OR: [{ pooledAt: null }, { pooledAt: { lt: 起点 } }, ...(豁免创建 ? [{ creatorId: meId }] : []), 为空或不是我(meId) as Prisma.ProjectWhereInput] };
}

/**
 * 「现在在公海里、最后一次是这几位放的」项目的 where（数据页 project-stats：销售只看自己、总管理看全队）。
 * E-417 包 2 起按 Project.poolPrevOwnerId 写：在公海、列在这几位里；参数数 = 人数，不再有名单上限和例外。没有（库里没有这几位放回的）回 null
 */
export async function 是我放回的公海项目条件(db: 读项目, 人们: readonly string[]): Promise<Prisma.ProjectWhereInput | null> {
  if (!人们.length) return null;
  const 是 = [...人们];
  const 起点 = 冷却起点(undefined, await 冷却天数of(db));
  const 有 = await 看全部(() => db.project.findFirst({ where: { pooledAt: { gte: 起点 }, deletedAt: null, poolPrevOwnerId: { in: 是 } }, select: { id: true } }));
  if (!有) return null;
  return { pooledAt: { gte: 起点 }, deletedAt: null, poolPrevOwnerId: { in: 是 } };
}

/**
 * 项目刚进公海（同一笔事务里、单项目客户跟进公海 之后调）：原负责人在这个项目上没做完的待办和跟进计划标成已完成，记录留着。
 * 待办挂在客户上、不挂项目：客户也进了公海或客户本来就不归他，且他在这位客户下没有别的在推项目 → 他在这位客户上没做完的都关；
 * 不然（客户还归他、或他还在推别的项目）→ 只关标题里点了这个项目名的（「项目名」，超时提醒、回收前一天提醒都是这样写的）。
 * 别的项目只数在推的：已结束的、已进公海的不算。一次进公海几个项目的（客户整包、超时回收），前面的只关点名的，轮到最后一个才关其余的，
 * 都是同一刻（at）。这个判断只在这里算一次：领取时按 doneAt 认这一批（carry-tasks.ts 出公海带回待办），不按领取时的状态重算。
 * 标题后面接一句 进公海关待办尾。返回关了几条
 */
export async function 进公海关待办(
  tx: Prisma.TransactionClient,
  p: { id: string; customerId: string; name: string },
  原: string,
  at: Date = new Date(),
  /** 客户整体进公海那一路传：客户随后自己关客户上的普通待办（进公海关客户待办），这里只关这个项目的 */
  只关点名 = false,
): Promise<number> {
  if (!有规矩("公海") || !公海规则.进公海关原负责人待办 || !原) return 0;
  return 看全部(async () => {
    const c = await tx.customer.findUnique({ where: { id: p.customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
    const 别的在推 = await tx.project.count({ where: { customerId: p.customerId, ownerId: 原, id: { not: p.id }, deletedAt: null, ...在推项目条件 } });
    const 全关 = !只关点名 && (!c || !!c.pool || c.salesOwnerId !== 原) && !别的在推;
    const 们 = await tx.task.findMany({
      where: { customerId: p.customerId, ownerId: 原, done: false, AND: 不跟着转的提醒("pool-release"), ...(全关 ? {} : { title: { contains: `「${p.name}」` } }) },
      select: { id: true, title: true },
    });
    for (const t of 们) {
      await tx.task.update({
        where: { id: t.id },
        data: { done: true, doneAt: at, ...(t.title.endsWith(进公海关待办尾) ? {} : { title: `${t.title}${进公海关待办尾}` }) },
      });
    }
    // 跟进计划同待办一起关（11-29 客户：退公海后原负责人看不到项目，计划留着只会成了永远做不完的东西）：范围同上，
    // 另外挂了这个项目的（售后回访 afterSaleProjectId、培育计划 projectId）也算点名；标题（subject）接同一句尾，doneAt 同一刻，领回时按它认
    const 计划们 = await tx.followPlan.findMany({
      where: {
        customerId: p.customerId, ownerId: 原, done: false,
        autoBy: null, // 系统自动建的计划（潜客培育等）不关、由撤销口子照旧撤，免得接尾关掉后撤不到
        ...(全关
          // 全关也不动挂在别的项目上的计划（如已赢单项目的售后回访：他仍是负责人，没进公海）
          ? { AND: [{ OR: [{ projectId: null }, { projectId: p.id }] }, { OR: [{ afterSaleProjectId: null }, { afterSaleProjectId: p.id }] }] }
          : { OR: [{ subject: { contains: `「${p.name}」` } }, { projectId: p.id }, { afterSaleProjectId: p.id }] }),
      },
      select: { id: true, subject: true },
    });
    for (const x of 计划们) {
      await tx.followPlan.update({
        where: { id: x.id },
        data: { done: true, doneAt: at, ...(x.subject.endsWith(进公海关待办尾) ? {} : { subject: `${x.subject}${进公海关待办尾}` }) },
      });
    }
    return 们.length;
  });
}

/**
 * 客户整体进了公海（pool-link.ts 客户进公海清负责人，记完 pool-release 之后、同一笔事务）：原负责人在这几位客户上没做完的待办、跟进计划关掉，
 * 有没有在推项目都一样（P-公海-06，E-544）。项目那一层（进公海关待办）先关过的不再碰；他手上还在推的项目点名的、挂在没结束项目上的计划、系统自动建的计划
 * （autoBy，接尾关掉后撤销口子撤不到；领取没勾时也不转）、发给他本人的系统提醒留着。挂在已结束项目上的计划一起关。
 * doneAt 记成这次 pool-release 留痕的时刻：领回、撤销按它认这一批（carry-tasks.ts 出公海带回客户待办）
 */
export async function 进公海关客户待办(tx: Prisma.TransactionClient, 客户们: string[], 原: string): Promise<void> {
  if (!公海规则.进公海关原负责人待办 || !原 || !客户们.length) return; // 企业版门在唯一调用方 客户进公海清负责人
  await 看全部(async () => {
    const 时刻 = new Map<string, Date>();
    for (const r of await 分段查(客户们, (段) => tx.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, fromOwnerId: 原, kind: "pool-release" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { customerId: true, at: true } }))) {
      if (!时刻.has(r.customerId)) 时刻.set(r.customerId, r.at);
    }
    const 在推 = await 分段查(客户们, (段) => tx.project.findMany({ where: { customerId: { in: 段 }, ownerId: 原, deletedAt: null, ...在推项目条件 }, select: { customerId: true, name: true } }));
    const 没点名 = (customerId: string | null, 话: string) => !在推.some((p) => p.customerId === customerId && 话.includes(`「${p.name}」`));
    const 接尾 = (话: string) => (话.endsWith(进公海关待办尾) ? 话 : `${话}${进公海关待办尾}`);
    const 待办 = await 分段查(客户们, (段) => tx.task.findMany({ where: { customerId: { in: 段 }, ownerId: 原, done: false, AND: 不跟着转的提醒("pool-release") }, select: { id: true, customerId: true, title: true } }));
    for (const t of 待办) {
      if (!没点名(t.customerId, t.title)) continue;
      await tx.task.update({ where: { id: t.id }, data: { done: true, doneAt: 时刻.get(t.customerId!), title: 接尾(t.title) } });
    }
    const 计划 = await 分段查(客户们, (段) => tx.followPlan.findMany({ where: { customerId: { in: 段 }, ownerId: 原, done: false, autoBy: null }, select: { id: true, customerId: true, subject: true, projectId: true, afterSaleProjectId: true } }));
    const 挂着的 = [...new Set(计划.flatMap((x) => [x.projectId, x.afterSaleProjectId]).filter((id): id is string => !!id))];
    const 已结束 = new Set((await 分段查(挂着的, (段) => tx.project.findMany({ where: { id: { in: 段 }, result: { not: null } }, select: { id: true } }))).map((p) => p.id));
    for (const x of 计划) {
      if (!没点名(x.customerId, x.subject) || [x.projectId, x.afterSaleProjectId].some((id) => id && !已结束.has(id))) continue;
      await tx.followPlan.update({ where: { id: x.id }, data: { done: true, doneAt: 时刻.get(x.customerId!), subject: 接尾(x.subject) } });
    }
  });
}

/**
 * 回避豁免：只认「能看全部」的业务角色（总管理、管理员），账号 ADMIN / MANAGER 不豁免（11-01 权限只认业务角色，同 PR-E 口径）。
 * 兼管理员（管理员兼销售 / 销售管理，P-角色-02）不豁免，设没设业务线都一样：回避是销售那一面的限制，并集不让它失效；
 * 数据层（visibility.ts 公海回避of）本来就不给他豁免，这里同口径，列表、详情、统一公海三处才不会和数据层各说各的
 * 详情页、列表、统一公海、客户沟通流判「历史负责人要不要回避」都调这个
 */
export async function 回避豁免(me: 谁): Promise<boolean> {
  const org = await 权限组织();
  return 能看全部(me, org) || (!!只读按线(me, org) && !是兼管理员(me, org));
}

/**
 * 这个项目在公海里、我是它的历史负责人、回避开着、我又不是总管理 / 管理员 → 挡（对它没有任何权限，C-01）。
 * 详情页、附件接口等按单个项目认权限的地方用；列表用 我回避的公海项目 一次剔
 */
export async function 原负责人挡着(db: 读项目, me: 谁, p: { id: string; pooledAt?: Date | null }): Promise<boolean> {
  if (!p.pooledAt || !原负责人回避() || (await 回避豁免(me))) return false;
  return (await 项目回避人(db, p.id)) === me.id || (await 冷却客户的(me.id, [p.id])).length > 0;
}

/** 一个项目的原负责人（Project.poolPrevOwnerId，E-417 包 2）：只读原列、不判冷却，留痕 / 交接 / 卡点交接用；没记（空列）返回 null。不看在不在公海，调用方自己先判 pooledAt。包 看全部 */
export async function 项目放回人(db: 读项目, projectId: string): Promise<string | null> {
  const p = await 看全部(() => db.project.findUnique({ where: { id: projectId }, select: { poolPrevOwnerId: true } }));
  return p?.poolPrevOwnerId || null;
}

/**
 * 项目回避人（E-978）：带 90 天冷却的原负责人，所有「拦」（看不到、领不回）的地方用它。进公海满 90 天返回 null（能领回、看得到）；
 * 没进公海的（pooledAt 空）不判冷却，照旧回列。留痕 / 交接请用 项目放回人（原列，不受冷却）。包 看全部
 */
export async function 项目回避人(db: 读项目, projectId: string): Promise<string | null> {
  const p = await 看全部(() => db.project.findUnique({ where: { id: projectId }, select: { poolPrevOwnerId: true, pooledAt: true } }));
  return p?.poolPrevOwnerId && (!p.pooledAt || 还在冷却(p.pooledAt, undefined, await 冷却天数of(db))) ? p.poolPrevOwnerId : null;
}

/**
 * 项目回避人（含老数据）：「拦」的地方统一用这一个。原列非空 = 带 90 天冷却的回避人（满 90 天 = null，不再退回 ownerId）；原列空（老数据）退回项目上的 ownerId。
 * 一次查询读原列和进公海时刻。项目详情（load.ts）、领项目（db.ts）、直跳客户页（customer-detail-direct）同一写法。包 看全部
 */
export async function 项目回避人含老数据(db: 读项目, p: { id: string; ownerId?: string | null }): Promise<string | null> {
  const r = await 看全部(() => db.project.findUnique({ where: { id: p.id }, select: { poolPrevOwnerId: true, pooledAt: true } }));
  return 回避人of(r, p.ownerId, await 冷却天数of(db));
}

/** 几个项目的回避人（含老数据，同 项目回避人含老数据）：项目 id → 人，没有回避人的不在表里 */
export async function 项目回避人们含老数据(db: 读项目, 行们: { id: string; ownerId?: string | null }[]): Promise<Map<string, string>> {
  const 们 = new Map<string, string>();
  const 列 = new Map((await 读放回列们(db, 行们.map((r) => r.id))).map((r) => [r.id, r]));
  const 天 = await 冷却天数of(db);
  for (const r of 行们) {
    const 人 = 回避人of(列.get(r.id), r.ownerId, 天);
    if (人) 们.set(r.id, 人);
  }
  return 们;
}

export function 回避人of(列: { poolPrevOwnerId: string | null; pooledAt: Date | null } | null | undefined, ownerId: string | null | undefined, 天数: number | null): string | null {
  if (列?.poolPrevOwnerId) return !列.pooledAt || 还在冷却(列.pooledAt, undefined, 天数) ? 列.poolPrevOwnerId : null;
  return ownerId || null;
}

/**
 * 这个公海项目，我是不是「只靠创建人豁免」才看得到（E-857：市场成员创建的、本人放回公海的，只读可见、领回照旧不给）。
 * 判法：项目在公海 ∧ 原负责人回避开着 ∧ 我是创建人 ∧ 我算市场成员 ∧ 我是最近一位放回人（上一任）∧ 我不是总管理 / 管理员（回避豁免）。
 * 全满足 = 按现有公海可见范围他本来看不到（回避），是创建人豁免放他进来的 → 详情走创建人只读视图（不露金额、合同金额、可开票金额、必填差）；
 * 别的情形（别人放回的公海项目、总管理 / 管理员）本来就按公海可见范围看得到，照现有公海详情不动。上一任 由调用方传（已取过就不再查）
 */
export async function 回避下靠创建人豁免(me: 谁, p: { pooledAt: Date | null; creatorId: string | null }, 上一任: string | null): Promise<boolean> {
  if (!p.pooledAt || !原负责人回避() || !p.creatorId || p.creatorId !== me.id || 上一任 !== me.id) return false;
  // E-978：进公海满 90 天，原负责人本来就不被回避（看得到、领得回），不靠豁免，按普通公海可见；列表、详情、客户页项目区、市场视图（本人放回的公海项目 pooledAt >= 冷却起点）同一口径
  if (!还在冷却(p.pooledAt, undefined, await 冷却天数of())) return false;
  const org = await 权限组织();
  return 创建人算市场成员(org, me.id) && !(await 回避豁免(me));
}

/**
 * 上一任放回人的统一取法（E-850 同单）：Project.poolPrevOwnerId，空列（老数据）退回项目上的 ownerId，都空 = null。
 * 项目列表（list.ts）、客户页项目区等判「回避下靠创建人豁免」从这一个函数取，别各写一份；不带 90 天冷却，「拦」的地方（项目详情 load.ts、复盘卡）用 项目回避人含老数据
 */
export function 上一任放回人(p: { poolPrevOwnerId?: string | null; ownerId?: string | null }): string | null {
  return p.poolPrevOwnerId ?? (p.ownerId || null);
}

/**
 * 创建人只读看 带「回避下靠创建人豁免」（同 load.ts 的写法）：本人放回公海的市场成员项目也算创建人只读（不露金额）。
 * 行里带了 poolPrevOwnerId 就直接用；没带的、又是公海里自己建的，按 id 补查一次（别的情形不进库）
 */
export async function 创建人只读看带豁免(db: 读项目, me: 谁, p: 权限项目 & { id: string; poolPrevOwnerId?: string | null }, org: Parameters<typeof 创建人只读看>[2]): Promise<boolean> {
  let 豁免 = false;
  if (p.pooledAt && p.creatorId && p.creatorId === me.id) {
    const 放回 = p.poolPrevOwnerId !== undefined ? 上一任放回人(p) : 上一任放回人({ poolPrevOwnerId: await 项目回避人(db, p.id), ownerId: p.ownerId });
    豁免 = await 回避下靠创建人豁免(me, { pooledAt: p.pooledAt ?? null, creatorId: p.creatorId ?? null }, 放回);
  }
  return 创建人只读看(me, p, org, 豁免);
}

/** 几个项目的原列和进公海时刻（分批读；放回人们、回避人们共用）。包 看全部 */
async function 读放回列们(db: 读项目, projectIds: string[]): Promise<{ id: string; poolPrevOwnerId: string | null; pooledAt: Date | null }[]> {
  const 行们: { id: string; poolPrevOwnerId: string | null; pooledAt: Date | null }[] = [];
  const ids = [...new Set(projectIds)];
  for (let i = 0; i < ids.length; i += 一批id数) {
    行们.push(...(await 看全部(() => db.project.findMany({ where: { id: { in: ids.slice(i, i + 一批id数) } }, select: { id: true, poolPrevOwnerId: true, pooledAt: true } }))));
  }
  return 行们;
}

/** 几个项目的原负责人（Project.poolPrevOwnerId，只读原列、不判冷却）：项目 id → 那位；空列的不在表里。留痕 / 交接用 */
export async function 项目放回人们(db: 读项目, projectIds: string[]): Promise<Map<string, string>> {
  const 们 = new Map<string, string>();
  for (const r of await 读放回列们(db, projectIds)) if (r.poolPrevOwnerId) 们.set(r.id, r.poolPrevOwnerId);
  return 们;
}

/** 几个项目的回避人（带 90 天冷却，满 90 天的不在表里）：「拦」的地方用，留痕用 项目放回人们 */
export async function 项目回避人们(db: 读项目, projectIds: string[]): Promise<Map<string, string>> {
  const 们 = new Map<string, string>();
  const 天 = await 冷却天数of(db);
  for (const r of await 读放回列们(db, projectIds)) if (r.poolPrevOwnerId && (!r.pooledAt || 还在冷却(r.pooledAt, undefined, 天))) 们.set(r.id, r.poolPrevOwnerId);
  return 们;
}

/**
 * 沟通记录露不露（项目详情 load.ts 与复盘卡共用，别各写一份）：露客户 || 创建人只读 || （企业版且不在公海）。
 * 企业版不在公海的项目，看得到项目就看得到上面谁记的沟通；创建人只读视图也看沟通（不给钱）；公海里领了再看
 */
export function 露沟通判(a: { 露: boolean; 创建只读: boolean; 企业: boolean; 在公海: boolean; 隔级遮?: boolean }): boolean {
  // 隔级遮（E-1292 / E-1293）：只因「非直属下级建的」才看得到的项目，项目本身照看、沟通正文不给（cross-level-view.ts）
  if (a.隔级遮) return false;
  return a.露 || a.创建只读 || (a.企业 && !a.在公海);
}
