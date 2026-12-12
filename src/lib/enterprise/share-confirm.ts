/**
 * 共享确认 · 数据层（1213A-H10，Even E-1136 05 / E-1139 02 / E-1141 2B；设计见 ~/CRM/wt/设计-1213a-share.md）。
 *
 * 在别人负责的客户名下自建项目（客户页「新增项目」、首页 AI 建到已有客户）：项目建出来先「待客户负责人确认」。
 * 待确认期间项目和它的首条沟通都借软删藏起来（deletedAt = 申请那一刻，EntShareConfirm 有一行）：所有查询、统计、计时都看不到，
 * 不算项目数、不进自动分配 / 回收 / 提醒的钟、不更新客户最近跟进。同意 = 清掉这两处 deletedAt；拒绝 / 作废 = 留在软删态。
 * 读写这些行一律包在 看待确认() 里（soft-delete-core.ts）；回收站、历史变更里的「已删项目」看不到它们。
 *
 * 钟：满 90 分钟没处理 → 提醒确认人和建的人，并提醒客户负责人的直属上级（没上级转系统管理员），只提醒一次；满 24 小时自动作废。
 * 周末、节假日照常计时（2B）；夜里也不停表，只有提醒的发送走免打扰（夜里不发，08:30 后第一遍补发；已满 24 小时的直接作废、不再补提醒）。
 * 开关（组织规则「共享确认」）只管新建：关着也让已有的待确认项走完。时间一律从参数进来，不读真实今天。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 系统 } from "@/lib/project/timeout";
import { 规则开着 } from "./rules";
import { 读组织于 } from "./org";
import { 分段查 } from "@/lib/sql-chunk";
import { 直属上级of, 离职直属上级, 是系统管理员of, type 组织 } from "./org-core";
import { 系统管理员们 } from "./tri-state-people";
import { notify } from "./notify";
import { 看待确认 } from "./soft-delete-core";
import { 视图中跳过 } from "./view-as";
import { 刷新公司自定日 } from "./cn-workday";
import { 在夜里 } from "./reply-overdue";
import { 客户状态自动, 跟着项目重算 } from "./cust-status-auto-db";
import { 显名列, 客户显名 } from "./customer-title";
import { 记重复标记 } from "./meaningless-dup";
import { 清历史隐藏标记 } from "./history-hide";
import { 新建后定线 } from "./flow-line";
import { 存沟通后重算三态 } from "./tri-state-db";
import { type 待确认行, 共享确认通知种类, 走待确认, 自建的分配方式, 该作废, 该提醒, 剩余话, 拒绝要写理由话, 理由最长, 负责人叫法, type 状态 } from "./share-confirm-core";

type 谁 = { id: string; name: string };
type 结果 = { ok: true; 提示?: string } | { ok: false; error: string };

export type { 待确认行 };

const 链接 = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

/** 确认人：客户当前负责人（在职）→ 停用 / 离职则他的直属上级（离职上级）→ 没上级则系统管理员们。不存快照：客户交接给新负责人，待确认项自动跟着走 */
export function 确认人们(org: 组织, 客户负责人: string | null | undefined): string[] {
  if (!客户负责人) return 系统管理员们(org);
  if (org.成员.has(客户负责人)) return [客户负责人];
  const 上 = 离职直属上级(org, 客户负责人);
  return 上 ? [上] : 系统管理员们(org);
}

/** 90 分钟提醒要抄的上级：负责人在职 = 他的直属上级（没上级转系统管理员）；负责人已停用 = 确认已转给上级，再抄系统管理员 */
export function 抄送上级们(org: 组织, 客户负责人: string | null | undefined, 确认们: readonly string[]): string[] {
  const 上 = 客户负责人 && org.成员.has(客户负责人) ? 直属上级of(org, 客户负责人) : null;
  const 们 = 上 ? [上] : 系统管理员们(org);
  return 们.filter((x) => !确认们.includes(x));
}

/** 谁能同意 / 拒绝：确认人，和系统管理员（代为共享，E-1136 第 06 条：直属上级不放，负责人停用时才由上级接） */
export function 能处理(org: 组织, 我: string, 客户负责人: string | null | undefined): boolean {
  return 确认人们(org, 客户负责人).includes(我) || 是系统管理员of(org, 我);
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

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** 建项目那一笔事务里调（项目、首条沟通已带 deletedAt = 申请于 建好）：记待确认一行 */
export async function 记待确认(tx: Tx, o: { projectId: string; followUpId: string | null; customerId: string; creatorId: string; contactId: string | null; 申请于: Date }): Promise<void> {
  await 看待确认(() => tx.entShareConfirm.create({
    data: { projectId: o.projectId, followUpId: o.followUpId, customerId: o.customerId, creatorId: o.creatorId, contactId: o.contactId, state: "待确认", createdAt: o.申请于 },
  }));
}

/** 事务提交后：操作日志「申请」+ 通知确认人。从不抛；返回给建项目的人看的那句提示 */
export async function 申请收尾(me: 谁, o: { projectId: string; 项目名: string; customerId: string; 客户负责人: string; 申请于: Date }): Promise<string> {
  const org = await 读组织于(prisma);
  const 确认们 = 确认人们(org, o.客户负责人);
  const 客 = await 看全部(() => prisma.customer.findUnique({ where: { id: o.customerId }, select: 显名列 }));
  const 客名 = 客 ? 客户显名(客) : "客户";
  const 名 = await 名字们([o.客户负责人, ...确认们]);
  const 谁话 = 确认们.map((x) => 名.get(x) ?? 负责人叫法).join("、") || 负责人叫法;
  await recordAudit({
    user: me, action: "share-confirm-ask", entity: "Project", entityId: o.projectId,
    summary: `在别人负责的客户「${客名}」下新建项目「${o.项目名}」，待${谁话}确认（确认前不算项目数、不进统计）`,
    detail: { 项目: o.项目名, 客户: 客名, 客户负责人: 名.get(o.客户负责人) ?? null, 确认人: 确认们.map((x) => 名.get(x) ?? x) },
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
  select: { id: true, projectId: true, followUpId: true, customerId: true, creatorId: true, contactId: true, state: true, createdAt: true, remindedAt: true, reason: true, project: { select: { name: true } } },
}));

async function 客户负责人of(customerId: string): Promise<string | null> {
  return (await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true } })))?.salesOwnerId ?? null;
}

/** 点同意：项目和首条沟通回到普通未删，客户状态、最近跟进补算；记日志、通知建的人。同一条只能处理一次 */
export async function 同意(me: 谁, projectId: string, 现在: Date = new Date()): Promise<结果> {
  const 行 = await 读行(projectId);
  if (!行 || 行.state !== "待确认") return { ok: false, error: "这条已经处理过了，刷新看看" };
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(行.customerId);
  if (!能处理(org, me.id, 负责人)) return { ok: false, error: "只有这位客户的负责人（或系统管理员）能确认" };
  const 状态开 = await 客户状态自动();
  const 成 = await 系统写(() => 看全部(() => 看待确认(() => prisma.$transaction(async (tx) => {
    const 占 = await tx.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已同意", decidedAt: 现在, decidedById: me.id } });
    if (占.count !== 1) return false;
    await tx.project.updateMany({ where: { id: projectId, deletedAt: { not: null } }, data: { deletedAt: null } });
    if (行.followUpId) {
      const 沟通 = await tx.followUp.findUnique({ where: { id: 行.followUpId }, select: { occurredAt: true } });
      await tx.followUp.updateMany({ where: { id: 行.followUpId, deletedAt: { not: null } }, data: { deletedAt: null } });
      // 申请那一刻首条沟通是藏着的，查不到、没判重复 / 无效标记：成立这一刻补判一次
      await 记重复标记(tx, 行.followUpId);
      if (沟通) await tx.customer.updateMany({ where: { id: 行.customerId, OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: 沟通.occurredAt } }] }, data: { lastFollowAt: 沟通.occurredAt } });
    }
    await 清历史隐藏标记(tx, 行.customerId); // 同建项目那一笔：补了最近跟进，历史隐藏标记跟着清
    await 跟着项目重算(tx, 状态开, [行.customerId]);
    return true;
  }, { maxWait: 15_000, timeout: 20_000 }))));
  if (!成) return { ok: false, error: "这条已经处理过了，刷新看看" };
  // 申请那一刻没做的建项目收尾，成立这一刻补：流转线、客户三态的钟（都出错不连累已成立的项目）
  await 新建后定线(projectId, 行.creatorId).catch(() => {});
  await 存沟通后重算三态(行.customerId).catch(() => {});
  await recordAudit({
    user: me, action: "share-confirm-approve", entity: "Project", entityId: projectId,
    summary: `同意在别人客户下新建的项目「${行.project.name}」，项目正式成立`, detail: { 项目: 行.project.name },
  });
  await notify([行.creatorId], { kind: 共享确认通知种类, title: `你建的项目「${行.project.name}」已被确认，正式成立`, link: 链接(projectId), key: `share-confirm:ok:${projectId}` });
  return { ok: true };
}

/** 点拒绝：理由必填（这里再校验一次，界面只是提前拦）；项目作废、留在软删态；记日志（含理由）、通知建的人 */
export async function 拒绝(me: 谁, projectId: string, 理由: string, 现在: Date = new Date()): Promise<结果> {
  const 话 = String(理由 ?? "").trim();
  if (!话) return { ok: false, error: 拒绝要写理由话 };
  if ([...话].length > 理由最长) return { ok: false, error: `理由最多 ${理由最长} 个字` };
  const 行 = await 读行(projectId);
  if (!行 || 行.state !== "待确认") return { ok: false, error: "这条已经处理过了，刷新看看" };
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(行.customerId);
  if (!能处理(org, me.id, 负责人)) return { ok: false, error: "只有这位客户的负责人（或系统管理员）能确认" };
  const 成 = await 系统写(() => 看全部(() => 看待确认(() => prisma.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已拒绝", decidedAt: 现在, decidedById: me.id, reason: 话 } })))).then((r) => r.count === 1);
  if (!成) return { ok: false, error: "这条已经处理过了，刷新看看" };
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
  const 明细: 钟明细 = { 提醒: 0, 作废: 0, 夜里留到早上: 0 };
  try {
    if (await 视图中跳过()) return 明细;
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
        const 确认们 = 确认人们(org, 负责人);
        if (该作废(行.createdAt, 现在)) {
          const 占 = await 系统写(() => 看全部(() => 看待确认(() => prisma.entShareConfirm.updateMany({ where: { id: 行.id, state: "待确认" }, data: { state: "已作废", decidedAt: 现在 } }))));
          if (占.count !== 1) continue;
          明细.作废++;
          await recordAudit({
            user: 系统, action: "share-confirm-expire", entity: "Project", entityId: 行.projectId,
            summary: `在别人客户下新建的项目「${行.project.name}」满 24 小时没人确认，自动作废`, detail: { 项目: 行.project.name },
          });
          // 夜里只记站内、不推飞书（提醒的发送走免打扰）
          await notify([行.creatorId, ...确认们], {
            kind: 共享确认通知种类, title: `项目「${行.project.name}」满 24 小时没人确认，已自动作废`, body: "要建的话请换联系人重新建一次。", link: null,
            key: `share-confirm:expire:${行.projectId}`, 不推飞书: 夜里,
          });
          continue;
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
        });
      } catch (e) {
        console.error("[共享确认] 一条没处理成，下一遍再试", e);
      }
    }
  } catch (e) {
    console.error("[共享确认] 这一遍没扫成，下一遍再试", e);
  }
  return 明细;
}

async function 行转界面(行们: readonly { projectId: string; customerId: string; creatorId: string; state: string; createdAt: Date; reason: string | null; project: { name: string } }[], org: 组织, 现在: Date): Promise<待确认行[]> {
  if (!行们.length) return [];
  const 客们 = new Map((await 看全部(() => 分段查([...new Set(行们.map((r) => r.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, salesOwnerId: true } })))).map((c) => [c.id, c]));
  const 人 = await 名字们(行们.flatMap((r) => [r.creatorId, ...确认人们(org, 客们.get(r.customerId)?.salesOwnerId)]));
  return 行们.map((r) => {
    const 客 = 客们.get(r.customerId);
    const 确认们 = 确认人们(org, 客?.salesOwnerId);
    return {
      projectId: r.projectId, 项目名: r.project.name, 客户id: r.customerId, 客户名: 客 ? 客户显名(客) : "客户", 建的人id: r.creatorId, 建的人名: 人.get(r.creatorId) ?? "同事",
      确认人名: 确认们.map((x) => 人.get(x) ?? 负责人叫法).join("、") || 负责人叫法, 申请于: r.createdAt.toISOString(), 剩余: 剩余话(r.createdAt, 现在), 状态: r.state as 状态, 拒绝理由: r.reason,
    };
  });
}

/** 首页待办：确认人是我的、还待确认的（只查本人，一批判）。开关关着照给（已有的要走完）；没有 = 空数组 */
export async function 我要处理的待确认(me: 谁, 现在: Date = new Date()): Promise<待确认行[]> {
  const 行们 = await 看待确认(() => prisma.entShareConfirm.findMany({
    where: { state: "待确认" }, orderBy: { createdAt: "asc" }, take: 200,
    select: { projectId: true, customerId: true, creatorId: true, state: true, createdAt: true, reason: true, project: { select: { name: true } } },
  }));
  if (!行们.length) return [];
  const org = await 读组织于(prisma);
  const 负责人们 = new Map((await 看全部(() => 分段查([...new Set(行们.map((r) => r.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } })))).map((c) => [c.id, c.salesOwnerId]));
  const 我的 = 行们.filter((r) => 确认人们(org, 负责人们.get(r.customerId)).includes(me.id));
  return 行转界面(我的, org, 现在);
}

/**
 * 项目页精简页：这个项目是待确认 / 刚被拒绝 / 作废的，且我是建的人、确认人或系统管理员 → 给页面要画的那一条（含我能不能点同意 / 拒绝）。
 * 不是这些人、没有这一行 = null（页面照旧「找不到」）。项目已同意 = null（走普通项目页）
 */
export async function 项目待确认页(me: 谁, projectId: string, 现在: Date = new Date()): Promise<{ 行: 待确认行; 能处理: boolean } | null> {
  const r = await 读行(projectId);
  if (!r || r.state === "已同意") return null;
  const org = await 读组织于(prisma);
  const 负责人 = await 客户负责人of(r.customerId);
  const 可处理 = 能处理(org, me.id, 负责人);
  if (r.creatorId !== me.id && !可处理) return null;
  const [行] = await 行转界面([{ ...r, reason: r.reason }], org, 现在);
  return { 行, 能处理: 可处理 && r.state === "待确认" };
}
