/**
 * 共享确认 · 数据层（1213A-H10，Even E-1136 05 / E-1139 02 / E-1141 2B；设计见 ~/CRM/wt/设计-1213a-share.md）。
 *
 * 在别人负责的客户名下自建项目（客户页「新增项目」；首页 AI 只认自己负责的客户，触发不了）：项目建出来先「待客户负责人确认」。
 * 待确认期间项目和它的首条沟通都借软删藏起来（deletedAt = 申请那一刻，EntShareConfirm 有一行）：所有查询、统计、计时都看不到，
 * 不算项目数、不进自动分配 / 回收 / 提醒的钟、不更新客户最近跟进。同意 = 清掉这两处 deletedAt；拒绝 / 作废 = 留在软删态。
 * 读写这些行一律包在 看待确认() 里（soft-delete-core.ts）；回收站、历史变更里的「已删项目」看不到它们。
 *
 * 钟：满 90 分钟没处理 → 提醒确认人和建的人，并提醒客户负责人的直属上级（没上级转系统管理员），只提醒一次；满 24 小时自动作废。
 * 周末、节假日照常计时（2B）；夜里也不停表，只有提醒的发送走免打扰（夜里不发，08:30 后第一遍补发；已满 24 小时的直接作废、不再补提醒）。
 * 开关（组织规则「共享确认」）只管新建：关着也让已有的待确认项走完。时间一律从参数进来，不读真实今天。
 */
import { 带出下一步 } from "./follow-next-step";
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑, 记夜扫结果 } from "@/lib/telemetry/job-error";
import { recordAudit } from "@/lib/audit";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 系统 } from "@/lib/project/timeout";
import { 规则开着 } from "./rules";
import { 读组织于 } from "./org";
import { 分段查 } from "@/lib/sql-chunk";
import { 直属上级of, 离职直属上级, 是系统管理员of, type 组织 } from "./org-core";
import { 不能当负责人话 } from "./permissions";
import { 受线管的线, 新建别线话 } from "./owner-same-line-core";
import { 系统管理员们 } from "./tri-state-people";
import { notify } from "./notify";
import { 看待确认 } from "./soft-delete-core";
import { 视图中跳过, 正在切换视图, 视图只读错误 } from "./view-as";
import { 刷新公司自定日 } from "./cn-workday";
import { 在夜里, 起链话 } from "./reply-overdue";
import { 项目变了 } from "./assign-write";
import { 客户存了推项目 } from "@/lib/project/auto-advance";
import { 市场判定终止 } from "./market-judge-entry";
import { 判不合格, 市场判定步 } from "./market-judge-core";
import { 客户状态自动, 跟着项目重算 } from "./cust-status-auto-db";
import { 显名列, 客户显名 } from "./customer-title";
import { 记重复标记 } from "./meaningless-dup";
import { 清历史隐藏标记 } from "./history-hide";
import { 新建后定线 } from "./flow-line";
import { 存沟通后重算三态 } from "./tri-state-db";
import { type 待确认行, 共享确认通知种类, 走待确认, 自建的分配方式, 该作废, 该提醒, 剩余话, 拒绝要写理由话, 理由最长, 负责人叫法, type 状态 } from "./share-confirm-core";
import { 共享办结 } from "@/lib/enterprise/notice-settle";

type 谁 = { id: string; name: string };
type 结果 = { ok: true; 提示?: string } | { ok: false; error: string };

export type { 待确认行 };

const 链接 = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

/**
 * 确认人：客户当前负责人（在职）→ 停用 / 离职则他的直属上级（离职上级）→ 没上级则系统管理员们。不存快照：客户交接给新负责人，待确认项自动跟着走。
 * 接手的上级正好是建的人：自己不能批自己建的（能处理 同一条），转系统管理员们（去掉他自己），不然待办落在他头上又点不了
 */
export function 确认人们(org: 组织, 客户负责人: string | null | undefined, 建的人: string): string[] {
  if (客户负责人 && org.成员.has(客户负责人)) return [客户负责人];
  const 上 = 客户负责人 ? 离职直属上级(org, 客户负责人) : null;
  return 上 && 上 !== 建的人 ? [上] : 系统管理员们(org).filter((x) => x !== 建的人);
}

/** 90 分钟提醒要抄的上级：负责人在职 = 他的直属上级（没上级转系统管理员）；负责人已停用 = 确认已转给上级，再抄系统管理员 */
export function 抄送上级们(org: 组织, 客户负责人: string | null | undefined, 确认们: readonly string[]): string[] {
  const 上 = 客户负责人 && org.成员.has(客户负责人) ? 直属上级of(org, 客户负责人) : null;
  const 们 = 上 ? [上] : 系统管理员们(org);
  return 们.filter((x) => !确认们.includes(x));
}

/** 谁能同意 / 拒绝：确认人，和系统管理员（代为共享，E-1136 第 06 条：直属上级不放，负责人停用时才由上级接） */
export function 能处理(org: 组织, 我: string, 客户负责人: string | null | undefined, 建的人: string): boolean {
  // 系统管理员不能批自己建的（客户中途转到他名下的除外：那时他就是客户负责人）
  if (建的人 === 我 && 客户负责人 !== 我) return false;
  return 确认人们(org, 客户负责人, 建的人).includes(我) || 是系统管理员of(org, 我);
}

const 重试记号 = "\u0000重试";
const 已处理话 = "这条已经处理过了，刷新看看";
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * 这条待确认还成不成立（同意的事务里、钟上每遍都问）：客户已删（含合并后被并掉的那一位）/ 进了公海 / 建的人已停用或不能再当负责人 = 不成立，回原因话；
 * 传了 判权限的负责人 且客户负责人在这中间变了 = 回 重试记号（不作废，让点的人刷新再点）。成立 = null
 */
async function 不成立原因(db: Tx, org: 组织, 行: { projectId: string; customerId: string; creatorId: string }, 判权限的负责人?: string | null): Promise<string | null> {
  const 客 = await db.customer.findUnique({ where: { id: 行.customerId }, select: { salesOwnerId: true, deletedAt: true, bizLine: true } });
  if (!客 || 客.deletedAt) return "客户已被删除或并入别的客户";
  if (await db.customerPool.findUnique({ where: { customerId: 行.customerId }, select: { customerId: true } })) return "客户已进公海（公海客户要先领取才能建项目）";
  if (!org.成员.has(行.creatorId) || 不能当负责人话(org, 行.creatorId)) return "建的人已停用或不能再当负责人";
  // 1213A-small4：等确认期间建的人换了业务线（内贸 → 外贸）：不能在别人的客户下建别线项目（建项目那一刻的「新建别线问题」，project-actions.ts），同意时重判
  const 线 = 受线管的线(org, 行.creatorId);
  const 项目线 = (await db.project.findUnique({ where: { id: 行.projectId }, select: { bizLine: true } }))?.bizLine;
  // 新建时的例外（新建别线问题 的「客户线」）：客户现在归建的人、项目线和客户线一样 = 存量跨线的客户照常有同线项目，不作废
  const 例外 = 客.salesOwnerId === 行.creatorId && !!客.bizLine && 客.bizLine === 项目线;
  if (!例外 && 新建别线话(线, 项目线, "项目")) return `建的人已改到${线}线，不能在别人的客户下建${项目线}项目`;
  if (判权限的负责人 !== undefined && 客.salesOwnerId !== 判权限的负责人) return 重试记号;
  return null;
}

const 名字们 = async (ids: readonly string[]): Promise<Map<string, string>> =>
  new Map((await 看全部(() => 分段查([...new Set(ids)], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })))).map((u) => [u.id, u.name]));

/**
 * 建项目之前问一句：要不要走待确认。开关关着 / 不是企业版 / 不是自建 / 客户负责人就是自己 = 不要。
 * 放在「谁能新建」「跨线不能负责」（70）都判过之后：前两关不过直接拒，什么都不写
 */
export async function 要待确认(o: {
  我: string; 项目负责人: string; 客户id: string; 分配方式: number | null | undefined; 定时: boolean; 指定给别人: boolean; 现在?: Date;
}): Promise<{ 待: false } | { 待: true; 客户负责人: string; 申请于: Date }> {
  if (!(await 规则开着("共享确认"))) return { 待: false }; // 规则开着 里已含企业版判断
  const 客 = await 看全部(() => prisma.customer.findUnique({ where: { id: o.客户id }, select: { salesOwnerId: true } }));
  const 自建 = 自建的分配方式.has(o.分配方式) && !o.定时 && !o.指定给别人;
  if (!走待确认({ 我: o.我, 项目负责人: o.项目负责人, 客户负责人: 客?.salesOwnerId, 自建 }) || !客?.salesOwnerId) return { 待: false };
  return { 待: true, 客户负责人: 客.salesOwnerId, 申请于: o.现在 ?? new Date() };
}

/** 建项目那一笔事务里调（项目、首条沟通已带 deletedAt = 申请于 建好）：记待确认一行 */
export async function 记待确认(tx: Tx, o: { projectId: string; followUpId: string | null; customerId: string; creatorId: string; contactId: string | null; 申请于: Date; 终止原因?: string | null }): Promise<void> {
  await 看待确认(() => tx.entShareConfirm.create({
    data: { projectId: o.projectId, followUpId: o.followUpId, customerId: o.customerId, creatorId: o.creatorId, contactId: o.contactId, state: "待确认", createdAt: o.申请于, termNote: o.终止原因 ?? null },
  }));
}

/** 事务提交后：操作日志「申请」+ 通知确认人。从不抛；返回给建项目的人看的那句提示 */
export async function 申请收尾(me: 谁, o: { projectId: string; 项目名: string; customerId: string; 客户负责人: string; 申请于: Date; 下一步?: Parameters<typeof 带出下一步>[1] }): Promise<string> {
  const org = await 读组织于(prisma);
  const 确认们 = 确认人们(org, o.客户负责人, me.id);
  const 客 = await 看全部(() => prisma.customer.findUnique({ where: { id: o.customerId }, select: 显名列 }));
  const 客名 = 客 ? 客户显名(客) : "客户";
  const 名 = await 名字们([o.客户负责人, ...确认们]);
  const 谁话 = 确认们.map((x) => 名.get(x) ?? 负责人叫法).join("、") || 负责人叫法;
  await recordAudit({
    user: me, action: "share-confirm-ask", entity: "Project", entityId: o.projectId,
    summary: `在别人负责的客户「${客名}」下新建项目「${o.项目名}」，待${谁话}确认（确认前不算项目数、不进统计）`,
    detail: { 项目: o.项目名, 客户: 客名, 客户负责人: 名.get(o.客户负责人) ?? null, 确认人: 确认们.map((x) => 名.get(x) ?? x), ...带出下一步(o.projectId, o.下一步) },
  });
  for (const 人 of 确认们) {
    await notify([人], {
      kind: 共享确认通知种类, title: `${me.name} 想在你的客户「${客名}」下建项目「${o.项目名}」，请确认`,
      body: "同意项目就正式成立（不用写理由）；拒绝要写理由，项目作废。满 90 分钟没处理会再提醒你和他的直属上级，满 24 小时自动作废。",
      link: 链接(o.projectId), key: `share-confirm:ask:${o.projectId}:${人}`,
    });
  }
  return `项目已建好，待${谁话}确认后才算数（确认前不算项目数、不进统计）；24 小时没人处理会自动作废`;
}

const 读行 = (projectId: string) => 看待确认(() => prisma.entShareConfirm.findUnique({
  where: { projectId },
  select: { id: true, projectId: true, followUpId: true, customerId: true, creatorId: true, contactId: true, state: true, createdAt: true, remindedAt: true, reason: true, termNote: true, project: { select: { name: true } } },
}));

async function 客户负责人of(customerId: string): Promise<string | null> {
  return (await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true } })))?.salesOwnerId ?? null;
}

type 事务结果 = { 种: "成" } | { 种: "占不到" } | { 种: "重试" } | { 种: "作废"; 原因: string | null };

/** 作废之后的收尾（同意事务里判出不成立、钟上判出不成立 / 满 24 小时共用）：操作日志 + 通知建的人（和别的相关人）；原因 = null 是满 24 小时 */
async function 作废收尾(行: { projectId: string; creatorId: string; project: { name: string } }, 原因: string | null, 还通知: readonly string[], 不推飞书: boolean): Promise<void> {
  await 共享办结(行.projectId);
  await recordAudit({
    user: 系统, action: "share-confirm-expire", entity: "Project", entityId: 行.projectId,
    summary: 原因 ? `在别人客户下新建的项目「${行.project.name}」不能成立，自动作废。原因：${原因}` : `在别人客户下新建的项目「${行.project.name}」满 24 小时没人确认，自动作废`,
    detail: { 项目: 行.project.name, ...(原因 ? { 原因 } : {}) },
  });
  // 夜里只记站内、不推飞书（提醒的发送走免打扰）
  await notify([行.creatorId, ...还通知.filter((x) => x !== 行.creatorId)], {
    kind: 共享确认通知种类, title: 原因 ? `项目「${行.project.name}」已作废：${原因}` : `项目「${行.project.name}」满 24 小时没人确认，已自动作废`, body: "要建的话请换联系人重新建一次。", link: null,
    key: `share-confirm:expire:${行.projectId}`, 不推飞书,
  });
}

/**
 * 点同意：项目和首条沟通回到普通未删，客户状态、最近跟进补算；记日志、通知建的人。同一条只能处理一次。
 * 同意的事务里重查：满 24 小时 / 客户已删（含合并被并掉）/ 进了公海 / 建的人已停用 = 不成立，按作废处理（不会生出活项目）。
 * 成立这一刻 = 项目、首条沟通、建档节点留痕的起算时刻（createdAt / at 都记成同意时刻：首次跟进钟、冷项目、三态、节点停留天数都从这里数；
 * 申请时刻留在 EntShareConfirm.createdAt，沟通的 occurredAt 不动）
 */
export async function 同意(me: 谁, projectId: string, 现在: Date = new Date()): Promise<结果> {
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  const 行 = await 读行(projectId);
  if (!行 || 行.state !== "待确认") return { ok: false, error: 已处理话 };
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(行.customerId);
  if (!能处理(org, me.id, 负责人, 行.creatorId)) return { ok: false, error: 行.creatorId === me.id ? "不能确认自己建的项目，请客户负责人处理" : "只有这位客户的负责人（或系统管理员）能确认" };
  const 状态开 = await 客户状态自动();
  const 成 = await 系统写(() => 看全部(() => 看待确认(() => prisma.$transaction(async (tx): Promise<事务结果> => {
    const 满 = 该作废(行.createdAt, 现在);
    const 不 = 满 ? null : await 不成立原因(tx, org, 行, 负责人);
    if (不 === 重试记号) return { 种: "重试" };
    if (满 || 不) {
      const x = await tx.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已作废", decidedAt: 现在, ...(不 ? { reason: 不 } : {}) } });
      return x.count === 1 ? { 种: "作废", 原因: 不 } : { 种: "占不到" };
    }
    const 占 = await tx.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已同意", decidedAt: 现在, decidedById: me.id } });
    if (占.count !== 1) return { 种: "占不到" };
    await tx.project.updateMany({ where: { id: projectId, deletedAt: { not: null } }, data: { deletedAt: null, createdAt: 现在 } });
    await tx.projectNodeLog.updateMany({ where: { projectId }, data: { at: 现在 } });
    if (行.followUpId) {
      const 沟通 = await tx.followUp.findUnique({ where: { id: 行.followUpId }, select: { occurredAt: true } });
      await tx.followUp.updateMany({ where: { id: 行.followUpId, deletedAt: { not: null } }, data: { deletedAt: null, createdAt: 现在 } });
      // 申请那一刻首条沟通是藏着的，查不到、没判重复 / 无效标记：成立这一刻补判一次
      await 记重复标记(tx, 行.followUpId);
      if (沟通) await tx.customer.updateMany({ where: { id: 行.customerId, OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: 沟通.occurredAt } }] }, data: { lastFollowAt: 沟通.occurredAt } });
    }
    await 清历史隐藏标记(tx, 行.customerId); // 同建项目那一笔：补了最近跟进，历史隐藏标记跟着清
    // 1213A-B4：客户分配方式跟项目走。申请那一刻项目藏着、算不到，要在清掉 deletedAt 之后补调
    await 项目变了(tx, [行.customerId]);
    await 跟着项目重算(tx, 状态开, [行.customerId]);
    return { 种: "成" };
  }, { maxWait: 15_000, timeout: 20_000 }))));
  if (成.种 === "重试") return { ok: false, error: "这位客户的负责人刚换了，刷新后再点" };
  if (成.种 === "占不到") return { ok: false, error: 已处理话 };
  if (成.种 === "作废") {
    await 作废收尾(行, 成.原因, 确认人们(org, 负责人, 行.creatorId), false);
    return { ok: false, error: 成.原因 ? `这个项目不能成立，已作废：${成.原因}` : "已满 24 小时，这个项目已自动作废，请让建的人换联系人重新建" };
  }
  // 申请那一刻没做的建项目收尾，成立这一刻补：流转线、客户三态的钟、节点必填自动推进、市场判定「不合格 + 终止」（都出错不连累已成立的项目）
  await 新建后定线(projectId, 行.creatorId).catch(() => {});
  await 存沟通后重算三态(行.customerId).catch(() => {});
  const 创建人 = await 看全部(() => prisma.user.findUnique({ where: { id: 行.creatorId }, select: { id: true, name: true, role: true } })).catch(() => null);
  let 终止话: string | null = null;
  if (创建人) {
    await 看全部(() => 客户存了推项目(创建人, 行.customerId, { 新建的: projectId })).catch(() => []);
    const 判 = await 看全部(() => prisma.entLeadVerifyLog.findFirst({ where: { projectId, step: 市场判定步 }, select: { verdict: true, reason: true } })).catch(() => null);
    if (判 && 判.verdict === 判不合格 && 判.reason === "终止") {
      终止话 = await 看全部(() => 市场判定终止(创建人, { 结论: 判不合格, 去向: "终止", 原因: 行.termNote }, projectId)).catch(() => "终止没成功，请到项目里再点一次");
    }
  }
  const 起话 = await 起链话([projectId], 现在).catch(() => null);
  await 共享办结(projectId, me.id);
  await recordAudit({
    user: me, action: "share-confirm-approve", entity: "Project", entityId: projectId,
    summary: `同意在别人客户下新建的项目「${行.project.name}」，项目正式成立`, detail: { 项目: 行.project.name },
  });
  await notify([行.creatorId], {
    kind: 共享确认通知种类, title: `你建的项目「${行.project.name}」已被确认，正式成立`,
    ...([起话, 终止话].filter(Boolean).length ? { body: [起话, 终止话].filter(Boolean).join("；") } : {}), link: 链接(projectId), key: `share-confirm:ok:${projectId}`,
  });
  return { ok: true };
}

/** 点拒绝：理由必填（这里再校验一次，界面只是提前拦）；项目作废、留在软删态；记日志（含理由）、通知建的人 */
export async function 拒绝(me: 谁, projectId: string, 理由: string, 现在: Date = new Date()): Promise<结果> {
  const 话 = String(理由 ?? "").trim();
  if (!话) return { ok: false, error: 拒绝要写理由话 };
  if ([...话].length > 理由最长) return { ok: false, error: `理由最多 ${理由最长} 个字` };
  if (await 正在切换视图()) return { ok: false, error: new 视图只读错误().message };
  const 行 = await 读行(projectId);
  if (!行 || 行.state !== "待确认") return { ok: false, error: 已处理话 };
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(行.customerId);
  if (!能处理(org, me.id, 负责人, 行.creatorId)) return { ok: false, error: 行.creatorId === me.id ? "不能确认自己建的项目，请客户负责人处理" : "只有这位客户的负责人（或系统管理员）能确认" };
  const 成 = await 系统写(() => 看全部(() => 看待确认(() => prisma.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已拒绝", decidedAt: 现在, decidedById: me.id, reason: 话 } })))).then((r) => r.count === 1);
  if (!成) return { ok: false, error: 已处理话 };
  await 共享办结(projectId, me.id);
  await recordAudit({
    user: me, action: "share-confirm-reject", entity: "Project", entityId: projectId,
    summary: `拒绝在别人客户下新建的项目「${行.project.name}」，项目作废。理由：${话}`, detail: { 项目: 行.project.name, 理由: 话 },
  });
  await notify([行.creatorId], { kind: 共享确认通知种类, title: `你建的项目「${行.project.name}」被拒绝，已作废`, body: `理由：${话}。要建的话请换联系人重新建一次。`, link: null, key: `share-confirm:no:${projectId}` });
  return { ok: true };
}

export type 钟明细 = { 提醒: number; 作废: number; 夜里留到早上: number };

/**
 * 钟上每分钟一遍：满 24 小时的作废；满 90 分钟没提醒过的提醒一次（夜里不发，留到 08:30 后第一遍）。
 * 周末、节假日不停表；开关关着也走完已有的。自己不抛，现在从参数进来（测试注入固定时钟）
 */
export async function 钟上共享确认(现在: Date = new Date()): Promise<钟明细> {
  const 明细: 钟明细 = { 提醒: 0, 作废: 0, 夜里留到早上: 0 }; let 错: { e: unknown } | null = null, 成 = 0;
  try {
    if (await 视图中跳过()) { 记夜扫没跑("共享确认"); return 明细; }
    await 刷新公司自定日();
    const 行们 = await 看待确认(() => prisma.entShareConfirm.findMany({
      where: { state: "待确认" },
      select: { id: true, projectId: true, customerId: true, creatorId: true, createdAt: true, remindedAt: true, project: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }));
    if (!行们.length) return 明细;
    const org = await 读组织于(prisma);
    const 夜里 = 在夜里(现在);
    for (const 行 of 行们) {
      try {
        const 负责人 = await 客户负责人of(行.customerId);
        const 确认们 = 确认人们(org, 负责人, 行.creatorId);
        // 客户已删 / 已并走 / 进了公海、建的人已停用：不成立，直接作废并通知建的人（写明原因）；满 24 小时的也作废
        const 不 = await 看全部(() => 看待确认(() => 不成立原因(prisma as unknown as Tx, org, 行)));
        if (不 || 该作废(行.createdAt, 现在)) {
          const 占 = await 系统写(() => 看全部(() => 看待确认(() => prisma.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已作废", decidedAt: 现在, ...(不 ? { reason: 不 } : {}) } }))));
          if (占.count !== 1) continue;
          明细.作废++;
          await 作废收尾(行, 不, 不 ? [] : 确认们, 夜里);
          成++; continue;
        }
        if (!该提醒(行.createdAt, 行.remindedAt, 现在)) continue;
        if (夜里) { 明细.夜里留到早上++; continue; }
        const 占 = await 系统写(() => 看全部(() => 看待确认(() => prisma.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认", remindedAt: null }, data: { remindedAt: 现在 } }))));
        if (占.count !== 1) continue;
        明细.提醒++;
        const 上们 = 抄送上级们(org, 负责人, 确认们);
        await notify([行.creatorId, ...确认们, ...上们], {
          kind: 共享确认通知种类, title: `项目「${行.project.name}」等客户负责人确认已满 90 分钟`,
          body: `还没处理。${剩余话(行.createdAt, 现在)}（满 24 小时自动作废）；请客户负责人在首页待办或项目页点同意 / 拒绝。`,
          link: 链接(行.projectId), key: `share-confirm:remind:${行.projectId}`,
        }); 成++;
      } catch (e) {
        console.error("[共享确认] 一条没处理成，下一遍再试", e); 错 ??= { e };
      }
    }
    if (错 && !成) 记夜扫结果("共享确认", 错, 0); else if (明细.夜里留到早上 && !成) 记夜扫没跑("共享确认"); // 该办的一条都没办成才算这一遍出错；夜里留着没发的不算跑成
  } catch (e) {
    console.error("[共享确认] 这一遍没扫成，下一遍再试", e); 记夜扫结果("共享确认", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
  }
  return 明细;
}

async function 行转界面(行们: readonly { projectId: string; customerId: string; creatorId: string; contactId: string | null; state: string; createdAt: Date; reason: string | null; project: { name: string } }[], org: 组织, 现在: Date): Promise<待确认行[]> {
  if (!行们.length) return [];
  const 客们 = new Map((await 看全部(() => 分段查([...new Set(行们.map((r) => r.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, salesOwnerId: true } })))).map((c) => [c.id, c]));
  const 人 = await 名字们(行们.flatMap((r) => [r.creatorId, ...确认人们(org, 客们.get(r.customerId)?.salesOwnerId, r.creatorId)]));
  // 确认条写明用的是哪位联系人（同意 = 共享这位联系人，负责人要看得见才好判断）；联系人本来就是他客户的，不算泄露
  const 联系人们 = new Map((await 看全部(() => 分段查([...new Set(行们.flatMap((r) => (r.contactId ? [r.contactId] : [])))], (段) => prisma.contact.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } })))).map((c) => [c.id, c.name]));
  return 行们.map((r) => {
    const 客 = 客们.get(r.customerId);
    const 确认们 = 确认人们(org, 客?.salesOwnerId, r.creatorId);
    return {
      projectId: r.projectId, 项目名: r.project.name, 客户id: r.customerId, 客户名: 客 ? 客户显名(客) : "客户", 建的人id: r.creatorId, 建的人名: 人.get(r.creatorId) ?? "同事",
      确认人名: 确认们.map((x) => 人.get(x) ?? 负责人叫法).join("、") || 负责人叫法, 申请于: r.createdAt.toISOString(), 剩余: 剩余话(r.createdAt, 现在), 状态: r.state as 状态, 拒绝理由: r.reason,
      联系人名: r.contactId ? 联系人们.get(r.contactId) ?? null : null,
    };
  });
}

/**
 * 首页待办：确认人是我的、还待确认的。先按客户负责人筛（确认人是我 = 客户负责人是我，或负责人已停用而我是接手的上级 / 系统管理员），再取，积压多也不漏新的。
 * 开关关着照给（已有的要走完）；没有 = 空数组
 */
export async function 我要处理的待确认(me: 谁, 现在: Date = new Date()): Promise<待确认行[]> {
  const 全部待 = await 看待确认(() => prisma.entShareConfirm.findMany({ where: { state: "待确认" }, select: { projectId: true, customerId: true, creatorId: true } }));
  if (!全部待.length) return [];
  const org = await 读组织于(prisma);
  const 负责人们 = new Map((await 看全部(() => 分段查([...new Set(全部待.map((r) => r.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } })))).map((c) => [c.id, c.salesOwnerId]));
  const 我的 = 全部待.filter((r) => 确认人们(org, 负责人们.get(r.customerId), r.creatorId).includes(me.id)).map((r) => r.projectId);
  if (!我的.length) return [];
  const 行们 = await 看待确认(() => 分段查(我的, (段) => prisma.entShareConfirm.findMany({ where: { state: "待确认", projectId: { in: 段 } }, orderBy: { createdAt: "asc" }, select: { projectId: true, customerId: true, creatorId: true, contactId: true, state: true, createdAt: true, reason: true, project: { select: { name: true } } } })));
  return 行转界面(行们.sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()).slice(0, 200), org, 现在);
}

/**
 * 项目页精简页：这个项目是待确认 / 刚被拒绝 / 作废的，且我是建的人、确认人、系统管理员、或被抄送的客户负责人的直属上级 → 给页面要画的那一条（含我能不能点同意 / 拒绝；直属上级只看、没有按钮）。
 * 不是这些人、没有这一行 = null（页面照旧「找不到」）。项目已同意 = null（走普通项目页）
 */
export async function 项目待确认页(me: 谁, projectId: string, 现在: Date = new Date()): Promise<{ 行: 待确认行; 能处理: boolean } | null> {
  const r = await 读行(projectId);
  if (!r || r.state === "已同意") return null;
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(r.customerId);
  const 可处理 = 能处理(org, me.id, 负责人, r.creatorId);
  const 确认们 = 确认人们(org, 负责人, r.creatorId);
  const 能看 = r.creatorId === me.id || 可处理 || 确认们.includes(me.id) || 抄送上级们(org, 负责人, 确认们).includes(me.id);
  if (!能看) return null;
  const [行] = await 行转界面([r], org, 现在);
  return { 行, 能处理: 可处理 && r.state === "待确认" };
}

/**
 * 已同意（项目已成立）之后，确认人 / 被抄送的上级点开老链接（通知、90 分钟提醒里的 /projects/<id>）：
 * 客户负责人本来就不是项目负责人、按项目权限进不了项目页（权限不放宽），给他客户页的编号让页面跳过去。
 * 不是这些人、项目没成立 = null（页面照旧「找不到」）
 */
export async function 成立后的客户(me: 谁, projectId: string): Promise<string | null> {
  const r = await 读行(projectId);
  if (!r || r.state !== "已同意") return null;
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(r.customerId);
  const 确认们 = 确认人们(org, 负责人, r.creatorId);
  const 是 = 能处理(org, me.id, 负责人, r.creatorId) || 确认们.includes(me.id) || 抄送上级们(org, 负责人, 确认们).includes(me.id);
  return 是 ? r.customerId : null;
}
