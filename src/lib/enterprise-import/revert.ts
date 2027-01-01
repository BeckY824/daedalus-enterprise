/**
 * 企业版导入 · 整批撤回（软删）和撤回后再恢复。
 *
 * 撤回：照这一批记下的每一行（EntImportRow）倒着退——先跟进、再商机、联系人、线索，最后客户；同一类后写的先退。
 *   - 这一批新建的：删之前整条存进回收区（EntTrash，客户带外贸档案，商机带结单日期），连对照行一起删
 *   - 这一批改过的（老批次的同号补空、并入、同步改格子）：把那几格改回写之前的样子，对照行退回写之前那一份
 *   - 动不得的留下不动，原因记在批次的 revertNote：
 *       导入之后有人改过（比对字段和当时写进去的不一样；或院校、渠道、决策状态这类导入不碰的格子不再是空的）、
 *       名下挂着这一批以外的记录（手记的跟进、任务、合同……）、之后的同步或冲突处理又改过它（先撤那一批）
 *   - 这一批记下的待定冲突改成「已撤回」，跟进删了的客户重算「最近跟进」
 *   - 冲突处理那一批（kind = resolve）：照样退格子、退对照行（本地已删时建回来的那条删掉），定下的冲突回到待定
 *   - 企业版只用项目时商机行建成的是项目：opportunity 这一类先找商机、找不到按项目退（见 project-target.ts）
 * 恢复：回收区里的照原 id 建回去、对照行建回去；改过的格子再改回导入后的样子。撤回之后又导进来、又改过的跳过。
 *
 * 和写一批一样分段、可续：每 每趟条数 行一个小事务，处理到哪记在行上（undo / restoredAt），断了再调一次接着来；
 * 两个地方同时撤同一批，晚到的那边让出来。
 */
import { revalidatePath } from "next/cache";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { recordAudit, type Actor } from "../audit";
import { 查完再写 } from "../check-then-write";
import { 分片 } from "../sql-chunk";
import { 看全部 } from "../team-scope";
import { 外贸键 } from "@/lib/customer-extra";
import { 读现值, 改, 引用键, 摘联系人号, 记客户号, 记联系人号, 读换人带走, 换人带走键, 撤回补的子表号, type 改的批 } from "./apply";
import { 换负责人碰上移交 } from "./owner-blocks";
import { 对照数据, 对照没动, 退对照 } from "./revert-ref";
import { 带过来对不上 } from "@/lib/enterprise/carry-over-db";
import { 规, type 值表 } from "./values";
import { 不动, 移交留, 移交留下, 移交没恢复, 已并入未撤话, 项目已并入未撤话, 项目有并入未撤话, 留下名of, 解, 一致, 拣, 客户这批要换负责人, 项目该随客户不恢复, 项目已因移交留下, 项目改回跟客户, 项目没跟上话 } from "./revert-parts";
import { 导入业务拒绝, 核对表批次话 } from "./refuse";
import { 来源名, 实体名, 实体顺序, type 来源, type 实体 } from "./types";
import { 判死不挪位置, 判死改不了 } from "./verdict-skip"; import { 过拦 } from "@/packs/guards"; import { 建回项目, 是项目, 项目快照, 项目挂件, 订单金额锁住, 进订单缺签约, 导入进订单缺签约话 } from "./project-target";
import { 导入撤回填过结算话, 导入撤回订单金额已锁话, 填过结算 } from "@/lib/project-core/settle-words";
import { 合同格键们, 合同格要跳过, 合同格没写话 } from "./contract-cell-skip";
import { 客户状态自动, 跟着项目重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 归一分配落库 } from "@/lib/biz-core/assign-five-db";
import { 卡点脱离沟通 } from "@/lib/biz-core/blocker-owner";
import { 带客户编号 } from "@/lib/customer-no";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask"; import { 项目在公海 } from "@/lib/project-core/pool-cond";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 补待补的, 导入沟通挂潜客培育, 待收沟通补建, 收回沟通补建, 改记挂到, 客户在公海 } from "./nurture-rows";
import { 培育留下话, 培育低价留下话, 沟通培育留下话, 沟通培育低价留下话, 沟通恢复客户在公海话, 带走对不上话, 沟通没对上项目话 } from "./left-text";
import { 渠道被改过 } from "./channel-owner";
export { 培育留下话, 培育低价留下话, 沟通培育留下话, 沟通培育低价留下话, 带走对不上话 };
import { 要挂项目的类型 } from "@/lib/project-core/follow-needs-project-text";
import { 企业版字典, 本套名 } from "@/lib/project-core/stage-dict";
import { 不是同号留痕SQL } from "@/lib/project-core/same-number-mark"; import { 有规矩 } from "@/lib/house-rules";
import { 名下挂着移交, 撤回导入移交没了结话, 撤回导入项目随客户没撤话, 撤回导入客户随项目没撤话, 恢复导入移交没了结话, 恢复导入项目随客户没恢复话 } from "../enterprise/transfer-recheck";
import { 补底价键 } from "@/lib/project-core/rate-keys";
import { 捞回客户号落主联系人 } from "../enterprise/restore-number-to-contact";
import { 并入了哪 } from "../enterprise/soft-delete";
import { 项目单 } from "@/lib/biz-core/project-merge-guard";
import { 清历史隐藏标记 } from "@/lib/biz-core/history-hide";
import { 建回挂靠 } from "@/lib/biz-core/contact-main-link";
import { 一致吗, 项目会退回, 转不动 } from "./revert-followup-back";
import { 联系人补过 } from "./revert-contact";
import { 别处补过 } from "./revert-attached";
import { 段占用, 恢复拦号, 恢复补的子表号, type 号查 } from "./revert-taken";

type Tx = Prisma.TransactionClient;
type 引用行 = Prisma.EntExternalRefGetPayload<object>;
type 记的行 = Prisma.EntImportRowGetPayload<object>;

const 段长 = () => Number(process.env.ENT_IMPORT_SEGMENT_MS) || 20_000;
const 每趟条数 = 25;
/** revertNote 里最多留多少条「留下」的明细 */
const 明细上限 = 200;

export type 留下明细 = { 实体: 实体; 外部ID: string; 名称: string; 原因: string };
/** 存在批次 revertNote 里的账 */
type 账 = { 动作: "撤回" | "恢复"; /** 沟通原来挂的项目已删、改挂培育项目的条数 */ 改挂?: number; /** 撤回时一起撤掉的、为这批新建的潜客培育项目个数 */ 培育撤?: number; 删掉: number; 还原: number; 恢复: number; 留下数: number; 留下: 留下明细[] };
export type 撤回结果 = { 状态: string; 完了: boolean; /** 点之前就已经撤完了（旧窗口再点），这次什么都没做（T-0954） */ 早撤过?: true } & Omit<账, "动作">;

/** 别的地方正在处理这一行 / 这一批 */
class 让位 extends Error {}
const J = (v: unknown) => JSON.stringify(v);
const 空账 = (动作: 账["动作"]): 账 => ({ 动作, 删掉: 0, 还原: 0, 恢复: 0, 留下数: 0, 留下: [] });

/** T-0767：恢复时商机那行先把项目换回导入后的客户，挂着的跟进已经跟着过来——客户这一格正是要恢复成的样子，不算「撤回之后又改过」；别的格照比 */
async function 已随项目过来(tx: Tx, 现值: 值表, 写过: 值表): Promise<boolean> {
  if (!现值.projectId || !写过.customerId || 现值.customerId !== 写过.customerId) return false;
  return (await tx.project.findUnique({ where: { id: String(现值.projectId) }, select: { customerId: true } }))?.customerId === 现值.customerId;
}
/** 分配方式写库前会归一（T-0710）：记账的那份跟着换成真写下的值，没写的去掉；不然下次恢复 / 再撤回会当成「有人改过」 */
function 跟实写(存: 值表, 实写: 值表): 值表 {
  if (!("assignWay" in 存)) return 存;
  const { assignWay: _略, ...其余 } = 存;
  return "assignWay" in 实写 ? { ...其余, assignWay: 实写.assignWay } : 其余;
}

/* ───────────────────────── 动不得的 ───────────────────────── */

const 有一行 = { select: { id: true }, take: 1 } as const;

/**
 * 这一批新建的这条还能不能删：名下挂着别的记录、导入不碰的格子被人填过 → 不能，返回原因。
 * 这一批自己建的子记录这时已经先退掉了（倒着退），还挂着的就是外面的、或留下没撤的
 */
async function 还挂着(tx: Tx, e: 实体, id: string, 自己的对照: string | null, 写过: 值表, 批次Id: string, 原: 值表 = {}): Promise<string | null> {
  const 别的对照 = await tx.entExternalRef.count({ where: { entity: e, targetId: id, ...(自己的对照 ? { id: { not: 自己的对照 } } : {}) } });
  if (别的对照) return "原系统还有别的记录连着它（同号并入，或之后的同步连上的），先撤回那几条";

  if (e === "customer") {
    const c = await tx.customer.findUnique({
      where: { id },
      select: {
        school: true,
        grade: true,
        major: true,
        channelId: true,
        channelOwnerId: true,
        referrerCustomerId: true,
        attributionChannelId: true,
        attributionCustomerId: true,
        decisionStatus: true,
        expectedSignAt: true,
        expectedSignOn: true,
        lead: { select: { id: true } },
        claim: { select: { customerId: true } },
        // 不写 _count：Prisma 会把跟进等整张表分组数一遍（T-0994）。各取一行按编号走索引，只为认有没有
        contacts: 有一行,
        followUps: 有一行,
        tasks: 有一行,
        plans: 有一行,
        opportunities: 有一行,
        contracts: 有一行,
        projects: 有一行,
        referrals: 有一行,
        attributedCustomers: 有一行,
      },
    });
    if (!c) return null;
    if (c.referrals.length || c.attributedCustomers.length) return "他是别的客户的推荐人或业绩归属，删了那几位的归属会断";
    if ([c.contacts, c.followUps, c.tasks, c.plans, c.opportunities, c.contracts, c.projects].some((x) => x.length)) return "名下还有没撤掉的跟进、联系人、商机、任务或合同（后来加的，或这一批里改过、留下的）";
    if (c.lead) return "有线索转成了这位客户";
    if (c.claim) return "有人从公海领过他";
    // 导入时照来源挂上的渠道（渠道直接推荐：渠道 = 业绩归属渠道，负责人跟着渠道）不算人补的；后来改过归属渠道 / 渠道负责人的算
    const 自己挂的渠道 = !!c.channelId && 写过.channelId === c.channelId;
    for (const 话 of 自己挂的渠道 ? [await 渠道被改过(tx, id, c.channelId!, 原)] : []) if (话) return 话;
    const 渠道那几格 = 自己挂的渠道 ? [] : [c.channelId, c.channelOwnerId, c.attributionChannelId];
    const 填过 = [c.school, c.grade, c.major, ...渠道那几格, c.referrerCustomerId, c.attributionCustomerId, c.expectedSignAt, c.expectedSignOn].some((v) => v !== null)
      || c.decisionStatus !== "了解中";
    return 填过 ? "导入之后又补过档案（院校、渠道、推荐人、决策状态等）" : 别处补过(tx, "customer", id);
  }
  if (e === "lead") {
    const l = await tx.lead.findUnique({ where: { id }, select: { customerId: true, convertedAt: true } });
    return l && (l.customerId || l.convertedAt) ? "这条线索已经转成客户了" : 别处补过(tx, "lead", id);
  }
  if (e === "contact") {
    const c = await tx.contact.findUnique({ where: { id }, select: { followUps: 有一行, projects: 有一行 } });
    return c && (c.followUps.length || c.projects.length ? "有这一批以外的跟进或项目挂在这位联系人上" : (await 联系人补过(tx, id, 写过, 批次Id)) ?? 别处补过(tx, "contact", id)); // 加过号、关联过项目、挂过别家（T-1600）
  }
  if (e === "opportunity") {
    const o = await tx.opportunity.findUnique({
      where: { id },
      select: {
        money: { select: { opportunityId: true } },
        contractWin: { select: { opportunityId: true } },
        _count: { select: { followUps: true, quotes: true } },
      },
    });
    if (!o) return 项目挂件(tx, id, 批次Id);
    if (o.contractWin) return "这个商机是签合同时赢下来的";
    if (Object.values(o._count).some((n) => n > 0)) return "名下已经有这一批以外的跟进或报价";
    return o.money ? "导入之后又设过币种" : null;
  }
  const f = await tx.followUp.findUnique({
    where: { id },
    select: {
      duration: true,
      dueAt: true,
      dueOn: true,
      dueHasTime: true,
      participants: true,
      contactId: true,
      source: { select: { followUpId: true } },
      projectNode: { select: { projectId: true } },
    },
  });
  if (!f) return null;
  // 导入时自己挂上的项目（父商机建成了项目）不算；挂到了别的项目才是外面动过
  const 自己挂的 = !!f.projectNode && 写过.projectId === f.projectNode.projectId;
  if (f.projectNode && !自己挂的) return "这条跟进挂到了项目的进程上";
  if (f.source) return "这条跟进有 AI 整理的原文";
  return [f.duration, f.dueAt, f.dueOn, f.dueHasTime, f.participants, f.contactId].some((v) => v !== null) ? "导入之后又补过这条跟进（时长、提醒、联系人等）" : 别处补过(tx, "followup", id);
}

/** 删之前整条存下来：客户带外贸档案、录入人、公海那一格；商机带结单日期 */
async function 快照(tx: Tx, e: 实体, id: string): Promise<object | null> {
  if (e === "customer") return tx.customer.findUnique({ where: { id }, include: { extra: true, creator: true, pool: true } });
  if (e === "lead") return tx.lead.findUnique({ where: { id } });
  // 联系人连挂靠行一起拍（落号新建的主联系人带着主客户那一行，审查单 A-15）：删联系人挂靠行跟着没（Cascade），建回时照拍的建回；
  // 在这家的职位 / 关系说明（note）一起拍（复审 6）
  if (e === "contact") return tx.contact.findUnique({ where: { id }, include: { customerLinks: { select: { customerId: true, note: true } } } });
  if (e === "opportunity") return (await tx.opportunity.findUnique({ where: { id }, include: { closed: true } })) ?? 项目快照(tx, id);
  return tx.followUp.findUnique({ where: { id }, include: { projectNode: true } });
}

async function 删(tx: Tx, e: 实体, id: string): Promise<void> {
  if (e === "customer") await tx.customer.delete({ where: { id } });
  else if (e === "lead") await tx.lead.delete({ where: { id } });
  else if (e === "contact") {
    // 联系方式子表里这位的号：删联系人只会把 contactId 置空，号还留在客户上；先摘掉（客户本人那个号留下）
    await 摘联系人号(tx, id);
    await tx.contact.delete({ where: { id } });
  } else if (e === "opportunity") {
    if (await 是项目(tx, id)) {
      await tx.project.delete({ where: { id } });
      // 被撤的项目进订单时记的「补底价」提醒一并删（同 key）
      await tx.entNotice.deleteMany({ where: { dedupeKey: 补底价键(id) } });
    }
    else await tx.opportunity.delete({ where: { id } });
  } else {
    // 11-01 卡点 B13：沟通上发过的卡点脱开照旧留着；老库脱不开的这条沟通就不撤（卡点不能跟着没了）
    if ((await 卡点脱离沟通(tx, [id])).size) return;
    await tx.followUp.delete({ where: { id } });
  }
}

/** 补空时新建的外贸档案，格子退回空之后整行删掉：库里不留一条全空的行（全空的行和没有这行在页面上一样） */
async function 删空档案(tx: Tx, customerId: string): Promise<void> {
  const 档 = await tx.customerExtra.findUnique({ where: { customerId } });
  if (档 && 外贸键.every((k) => 档[k] == null)) await tx.customerExtra.delete({ where: { customerId } });
}

/**
 * 快照照原 id 建回去。批 = 恢复的那一批（补培育 = 企业版只用项目，开关事务外读好）：沟通原来挂的项目已经不在了，
 * 照「沟通必须挂项目」挂这位客户的潜客培育项目（11-18 复盘第 5 类漏网：原来照样建回、不挂项目）；挂不上就不建回、说清原因
 */
async function 建回(tx: Tx, e: 实体, data: Record<string, unknown>, 批?: 改的批): Promise<void> {
  if (e === "customer") {
    // T-0710：快照里的分配方式可能是旧值，先归一成五值；归不进的没有现值可留，这一格留空并列进「留下」
    const 归 = await 归一分配落库(data.assignWay as string | null | undefined, tx);
    if (!归.ok && 批) 批.分配留下 = "原来的分配方式不在五种里，客户建回来了、这一格留空";
    data.assignWay = 归.ok ? 归.值 : null;
    const { extra, creator, pool, customerNo: 原号, ...主 } = data;
    // 客户编号（11-17 PR-1）：快照里带着原号就原样建回（号不改、不复用，原号不会被别人占）；
    // 编号上线前拍的老快照没有这一格、或拍时还没回填（空），按新建取一个号
    await tx.customer.create({ data: await 带客户编号(tx, 主 as Prisma.CustomerUncheckedCreateInput, 原号) });
    // 子表的号跟着客户删掉了（Cascade），照主表的号重记（快照里不存子表，老快照也一样能建回）
    await 记客户号(tx, String(主.id), 主.phone);
    if (extra) await tx.customerExtra.create({ data: extra as Prisma.CustomerExtraUncheckedCreateInput });
    if (creator) await tx.customerCreator.create({ data: creator as Prisma.CustomerCreatorUncheckedCreateInput });
    if (pool) await tx.customerPool.create({ data: pool as Prisma.CustomerPoolUncheckedCreateInput });
  } else if (e === "lead") await tx.lead.create({ data: data as Prisma.LeadUncheckedCreateInput });
  else if (e === "contact") {
    const { customerLinks, ...主 } = data as { customerLinks?: { customerId: string; note?: string | null }[] } & Record<string, unknown>;
    await tx.contact.create({ data: 主 as Prisma.ContactUncheckedCreateInput });
    await 建回挂靠(tx, String(主.id), customerLinks ?? [], 主.customerId ? String(主.customerId) : null); // 挂的客户还在才建回；主客户那行总补上
    await 记联系人号(tx, String(主.customerId), String(主.id), 主);
  } else if (e === "opportunity" && data.__项目) await 建回项目(tx, data);
  else if (e === "opportunity") {
    const { closed, ...主 } = data;
    await tx.opportunity.create({ data: 主 as Prisma.OpportunityUncheckedCreateInput });
    if (closed) await tx.opportunityClose.create({ data: closed as Prisma.OpportunityCloseUncheckedCreateInput });
  } else {
    // 挂项目那条跟着建回。项目已经不在了：企业版只用项目时要挂项目的沟通改挂潜客培育（先定好挂哪，挂不上在写之前就停，不留半条）
    const { projectNode, ...主 } = data as { projectNode?: Prisma.FollowUpProjectUncheckedCreateInput | null } & { customerId?: unknown; type?: unknown };
    const 原项目在 = !!projectNode && (await 是项目(tx, projectNode.projectId));
    let 改挂: { projectId: string; node: string } | null = null;
    if (!原项目在 && 批?.补培育 && 要挂项目的类型(String(主.type ?? ""))) {
      改挂 = await 导入沟通挂潜客培育(tx, 批.批次Id, String(主.customerId ?? ""), 批.操作人); if (改挂 && projectNode) 批.改挂沟通 = (批.改挂沟通 ?? 0) + 1;
      if (!改挂 && (await 客户在公海(tx, String(主.customerId ?? "")))) throw new 不动(沟通恢复客户在公海话);
      if (!改挂) throw new 不动(沟通没对上项目话);
    }
    await tx.followUp.create({ data: 主 as Prisma.FollowUpUncheckedCreateInput });
    if (projectNode && 原项目在) await tx.followUpProject.create({ data: projectNode });
    else if (改挂 && 批) {
      const followUpId = String((主 as { id?: unknown }).id); await tx.followUpProject.create({ data: { followUpId, projectId: 改挂.projectId, node: 本套名(改挂.node, 企业版字典) } });
      await 改记挂到(tx, 批.批次Id, followUpId, 改挂.projectId);
    }
  }
}

async function 还在(tx: Tx, e: 实体, id: string): Promise<boolean> {
  if (e === "customer") return !!(await tx.customer.findUnique({ where: { id }, select: { id: true } }));
  if (e === "lead") return !!(await tx.lead.findUnique({ where: { id }, select: { id: true } }));
  if (e === "contact") return !!(await tx.contact.findUnique({ where: { id }, select: { id: true } }));
  if (e === "opportunity") return !!(await tx.opportunity.findUnique({ where: { id }, select: { id: true } })) || 是项目(tx, id);
  return !!(await tx.followUp.findUnique({ where: { id }, select: { id: true } }));
}

/** 给人看的名字：撤不动时报得出是哪一条 */
async function 名称(tx: Tx, e: 实体, id: string, written: 值表): Promise<string> {
  const 现 = await 读现值(tx, e, id), v = 现 ?? written; // 已不在库里（现 = null）：名字取自快照、查不出在不在公海，一律打码
  const 名 = String((e === "followup" ? v.title : v.name) ?? "").trim();
  if (e === "customer") {
    const c = await tx.customer.findUnique({ where: { id }, select: { ...显名列, pool: { select: { customerId: true } } } });
    if (c) return 公海名打码(名 || 客户显名(c), !!c.pool); // 全称选填（11-19）：没全称报简称 → 客户编号，不报 cuid
  }
  // 联系人、项目、跟进的名字里也可能带着客户的号：客户或项目在公海就打码；没姓名的联系人报是哪位客户的
  const 池 = 名 && (!现 || (v.customerId && (await tx.customerPool.count({ where: { customerId: String(v.customerId) } }))) || (await tx.project.count({ where: { id: String(v.projectId ?? id), ...项目在公海 } })));
  return 名 ? 公海名打码(名, !!池) : e === "contact" && v.customerId ? `${await 看名(tx, "customer", String(v.customerId), {})}的联系人` : id;
}
const 看名 = async (...参: Parameters<typeof 名称>): Promise<string> => { const 名 = await 名称(...参); return 名 === 参[2] ? "没名字的那条" : 名; }; // 没撤、没恢复清单上写的，不露内部编号

/** 跟进删了 / 建回来了：客户的「最近跟进」按剩下的重算（同合并客户）；同号备注不算（same-number-mark.ts，同 apply.ts 收尾） */
export async function 重算最近跟进(tx: Tx, 客户们: Set<string>): Promise<void> {
  for (const id of 客户们) {
    await tx.$executeRawUnsafe(`UPDATE "Customer" SET lastFollowAt = (SELECT MAX(occurredAt) FROM "FollowUp" WHERE customerId = ? AND "deletedAt" IS NULL AND ${不是同号留痕SQL()}) WHERE id = ?`, id, id);
  }
  await 清历史隐藏标记(tx, [...客户们]);
}

const 叫法 = (kind: string) => (kind === "sync" ? "同步" : kind === "resolve" ? "冲突处理" : "导入");

/* ───────────────────────── 撤一行 ───────────────────────── */

type 一行结果 = "删掉" | "还原" | "无";

/** 项目碰过：这一趟删掉 / 改回的项目挂的客户（改了客户的，改前改后两位都记），企业版客户状态跟着重算 */
async function 撤一行(tx: Tx, 源: 来源, 批次Id: string, row: 记的行, 碰过: Set<string>, 项目碰过: Set<string>, 批?: 改的批): Promise<一行结果> {
  const e = row.entity as 实体;
  // 合并客户（customer-merge.ts）：这一批的客户已并入别的客户 → 跳过不撤，写明并到了哪位（改指 A 的同步对照、挪过去的子行都不动）
  if (e === "customer") {
    const 并 = (await 并入了哪(tx, "Customer", [row.targetId])).get(row.targetId);
    if (并) throw new 不动(已并入未撤话(await 名称(tx, e, 并.去.id, { name: 并.去.名 }))); // 名字走 名称()：在公海的号码名打码
  }
  // 合并客户第二批 2a 项目合并（project-merge.ts）：这一批的项目已并入别的项目、或别的项目并进了它 → 跳过不撤（撤了挪过去的沟通对不上）
  if (e === "opportunity") {
    const 单 = await tx.entCustomerMerge.findFirst({ where: { kind: 项目单, status: "已合并", OR: [{ fromId: row.targetId }, { intoId: row.targetId }] }, orderBy: { at: "desc" }, select: { fromId: true, intoId: true, fromName: true, detail: true } });
    const 名of = async (id: string, name: string) => { const 名 = await 名称(tx, e, id, { name }); return 名 === id ? "" : 名; }; if (单) throw new 不动(单.fromId === row.targetId ? 项目已并入未撤话(await 名of(单.intoId, 留下名of(单.detail))) : 项目有并入未撤话(await 名of(单.fromId, 单.fromName))); // 没名字的回空，话里写「另一个项目」，不出内部编号
  }
  const ref = await tx.entExternalRef.findUnique({ where: 引用键(源, e, row.externalId) });
  const 写过 = 解<值表>(row.written, {});
  if (ref && ref.batchId !== 批次Id) throw new 不动("之后的同步或冲突处理又改过它，先撤回那一批");
  const 原对照 = 解<引用行 | null>(row.refBefore, null);

  if (row.kind === "create") {
    // 原对照：冲突处理时本地已删、照原系统建回来的那条；撤回就是对照行指回原来那条（已删的）
    const 连着 = ref && ref.targetId === row.targetId ? ref : null;
    const 现值 = await 读现值(tx, e, row.targetId);
    if (!现值) {
      // 我们这边已经删了：撤回的目的达到了，对照行一起退掉
      if (连着) await 退对照(tx, 连着, 原对照);
      return "无";
    }
    if (!(await 一致吗(tx, e, row.targetId, 现值, 写过))) throw new 不动("导入之后又改过");
    const 拦 = await 还挂着(tx, e, row.targetId, 连着?.id ?? null, 写过, 批次Id, 解<值表>(row.before, {}));
    if (拦) throw new 不动(拦);
    await tx.entTrash.create({
      data: { batchId: 批次Id, entity: e, targetId: row.targetId, data: J(await 快照(tx, e, row.targetId)), ref: 连着 ? J(连着) : null, rowId: row.id },
    });
    if (连着) await 退对照(tx, 连着, 原对照);
    await 删(tx, e, row.targetId);
    if (e === "followup" && 现值.customerId) 碰过.add(String(现值.customerId));
    if (e === "opportunity" && 现值.customerId) 项目碰过.add(String(现值.customerId));
    return "删掉";
  }

  // update：改过的格子改回去，对照行退回写之前那一份（之前没有的就删掉）
  const 原 = 解<值表>(row.before, {});
  const 键 = Object.keys(写过);
  const 现值 = 键.length ? await 读现值(tx, e, row.targetId) : null;
  const 还原了 = !!现值;
  let 实写: 值表 = {};
  let 记键 = 键; // 回收区里记哪些格：撤回没改回的合同两格不记，恢复时不比它、也不覆盖（T-0668）
  if (现值) {
    if (!(await 一致吗(tx, e, row.targetId, 现值, 写过))) throw new 不动("导入之后又改过");
    // 改回客户负责人：只带回导入那一步带走的（导入记录里记着），接手人原本就有的不动；带走的那些被人动过就整条不撤（写之前核）
    const 回 = 拣(原, 键);
    const 这批: 改的批 = 批 ?? { 批次Id, 补培育: false };
    // 填过结算 / 已开票金额（含待确认）的项目：撤回不许改阶段 / 状态（把项目退出订单会把确认过的结算退回待确认、固定的提成清掉）；整条留下并写明
    if (e === "opportunity" && ("stage" in 回 || "status" in 回) && (await 是项目(tx, row.targetId))) {
      const 结 = await tx.project.findUnique({ where: { id: row.targetId }, select: { settleStatus: true, settleAmount: true, invoicedAmount: true } });
      if (结 && 填过结算(结)) throw new 不动(导入撤回填过结算话);
    }
    // 「财务管理」开着、项目在订单阶段：预计成交金额只读，撤回也不改它（真正拦在 project-target.ts 改项目）；这一行不半撤（不然金额留着、别的格退了），整条留下并写明
    if (e === "opportunity" && "amount" in 回 && (await 是项目(tx, row.targetId)) && (await 订单金额锁住(tx, row.targetId))) throw new 不动(导入撤回订单金额已锁话);
    // 撤回会让项目第二次进订单、签约日期又空着（T-0219）：不半撤，整条留下并写明
    if (e === "opportunity" && (await 进订单缺签约(tx, row.targetId, 回))) throw new 不动(导入进订单缺签约话);
    const 撤拦 = e === "opportunity" && 回.status ? await 过拦("改结局", tx, row.targetId, { status: 回.status }) : null; if (撤拦) throw new 不动(撤拦); // T-1056
    // 项目先撤、客户后撤：客户会因移交没了结留下的，同一负责人的项目这里就先留下，不拆成两个人（T-0933；恢复那边同一个判断）
    if (e === "opportunity" && (await 换负责人碰上移交(tx, e, row.targetId, 回, 现值)) && (await 客户这批要换负责人(tx, 批次Id, row.targetId, "原"))) throw new 移交留(撤回导入项目随客户没撤话);
    if (e === "customer" && "salesOwnerId" in 回 && 回.salesOwnerId !== 现值.salesOwnerId) {
      // 导入换上的负责人自己又发起了移交、还没了结：这一行不撤（T-0926）
      if (await 名下挂着移交(tx, [row.targetId], String(现值.salesOwnerId))) throw new 移交留(撤回导入移交没了结话);
      // 前面项目那趟已经因移交留下、移交这会儿收回了：客户也留下，不拆成两个人（T-0935）
      if (await 项目已因移交留下(tx, 批次Id, row.targetId, String(现值.salesOwnerId))) throw new 移交留(撤回导入客户随项目没撤话);
      const 记录 = 读换人带走(原);
      if (记录 && (await 带过来对不上(tx, 记录.带走, [row.targetId], String(现值.salesOwnerId)))) throw new 不动(带走对不上话);
      这批.撤回 = { 带走: 记录 };
    }
    // 改合同 / 多合同拦住的两格不写（改项目 里同一个判断）：结果里写明金额没改回，恢复时也不带它（记键 里一起去掉）
    if (e === "opportunity" && (await 合同格要跳过(tx, row.targetId, 回, {}))) {
      这批.合同没改回 = await 合同格没写话(tx, row.targetId);
      for (const k of 合同格键们) delete 回[k];
      记键 = 键.filter((k) => !(合同格键们 as readonly string[]).includes(k));
    }
    for (const 话 of e === "customer" && "channelId" in 回 && 现值.channelId ? [await 渠道被改过(tx, row.targetId, String(现值.channelId), 原)] : []) if (话) { delete 回.channelId; 记键 = 记键.filter((k) => k !== "channelId"); 这批.渠道留下 = 话; } // 三格整组留下
    这批.撤回导入 = true; // 1212A-70i：撤回是还原，改负责人不判跨业务线
    if (e === "followup") 这批.项目一起退 = (项目Id, 客户) => 项目会退回(tx, 源, 批次Id, 项目Id, 客户);
    await 改(tx, e, row.targetId, 回, 现值, new Date().toISOString(), 这批).catch(转不动);
    实写 = 回;
    if (e === "customer") await 删空档案(tx, row.targetId);
    if (e === "followup") {
      碰过.add(String(现值.customerId));
      if ("customerId" in 原 && 原.customerId) 碰过.add(String(原.customerId));
    }
    if (e === "opportunity") {
      if (现值.customerId) 项目碰过.add(String(现值.customerId));
      if ("customerId" in 原 && 原.customerId) 项目碰过.add(String(原.customerId));
      // 老批次改过项目的所属客户：沟通跟着项目回去（project-target.ts），两位的最近跟进都重算
      if ("customerId" in 回) for (const c of [现值.customerId, 回.customerId]) if (c) 碰过.add(String(c));
      // 「改项目」把已有项目改进订单时记的「补底价」提醒：改回之后项目已不在订单阶段就一并删（仍在订单的留着）
      const 项 = await tx.project.findUnique({ where: { id: row.targetId }, select: { phase: true } });
      // 只删本批导入之后发出的：导入前就有的（项目当时不在订单、提醒还留着）不动
      if (项 && 项.phase !== "订单") {
        const 批 = await tx.entImportBatch.findUnique({ where: { id: 批次Id }, select: { createdAt: true } });
        if (批) await tx.entNotice.deleteMany({ where: { dedupeKey: 补底价键(row.targetId), createdAt: { gt: 批.createdAt } } });
      }
    }
  }
  if (ref) await 退对照(tx, ref, 原对照);
  await tx.entTrash.create({
    data: { batchId: 批次Id, entity: e, targetId: row.targetId, data: J({ 还原: 还原了 ? 跟实写({ ...拣(原, 记键), ...("projectId" in 实写 ? { projectId: 实写.projectId } : {}) }, 实写) : {} }), ref: ref ? J(ref) : null, rowId: row.id },
  });
  return 还原了 ? "还原" : "无";
}

/* ───────────────────────── 恢复一条 ───────────────────────── */

type 回收行 = Prisma.EntTrashGetPayload<object>;

async function 恢复一条(tx: Tx, t: 回收行, row: 记的行 | null, 碰过: Set<string>, 项目碰过: Set<string>, 批?: 改的批, 查?: 号查): Promise<boolean> {
  if (!row) throw new 不动("对应的导入记录不在了");
  const e = t.entity as 实体;
  const 存的对照 = 解<引用行 | null>(t.ref, null);
  const 现对照 = 存的对照 ? await tx.entExternalRef.findUnique({ where: 引用键(存的对照.source as 来源, e, 存的对照.externalId) }) : null;
  const 原对照 = 解<引用行 | null>(row.refBefore, null);

  if (row.kind === "create") {
    if (!对照没动(现对照, 原对照)) throw new 不动(原对照 ? "撤回之后原系统这条又同步过" : "撤回之后原系统这条又导进来了");
    if (await 还在(tx, e, t.targetId)) throw new 不动("这条记录已经在了");
    const data = 解<Record<string, unknown> | null>(t.data, null);
    if (!data) throw new 不动("回收区里这条读不出来了");
    if (e !== "customer" && e !== "lead" && !(await 还在(tx, "customer", String(data.customerId)))) throw new 不动("所属客户不在了");
    if (e === "followup" && data.opportunityId && !(await tx.opportunity.findUnique({ where: { id: String(data.opportunityId) }, select: { id: true } }))) data.opportunityId = null;
    const 快照分配 = data.assignWay;
    await 恢复拦号(tx, 查, e, e === "customer" ? t.targetId : String(data.customerId), data, row, 存的对照);
    await 建回(tx, e, data, 批);
    const 写过 = 解<值表>(row.written, {});
    if (e === "customer" && "assignWay" in 写过 && 规(写过.assignWay) === 规(快照分配) && 规(快照分配) !== 规(data.assignWay)) {
      await tx.entImportRow.update({ where: { id: row.id }, data: { written: J(跟实写(写过, data as 值表)) } });
    }
    if (存的对照) {
      if (现对照) await tx.entExternalRef.update({ where: { id: 现对照.id }, data: 对照数据(存的对照) });
      else await tx.entExternalRef.create({ data: { source: 存的对照.source, entity: e, externalId: 存的对照.externalId, ...对照数据(存的对照) } });
    }
    if (e === "followup") 碰过.add(String(data.customerId));
    if (e === "opportunity" && data.customerId) 项目碰过.add(String(data.customerId));
    return true;
  }

  // update：撤回时改回去的那几格没人再动过，就再改成导入后的样子
  if (!对照没动(现对照, 原对照)) throw new 不动("撤回之后原系统这条又同步过");
  const 改回 = 解<{ 还原?: 值表 }>(t.data, {}).还原 ?? {};
  const 键 = Object.keys(改回); let 恢复了 = false;
  if (键.length) {
    const 现值 = await 读现值(tx, e, t.targetId);
    if (现值) {
      const 随项目 = e === "followup" && (await 已随项目过来(tx, 现值, 解<值表>(row.written, {})));
      if (!(await 一致吗(tx, e, t.targetId, 现值, 随项目 ? 拣(改回, 键.filter((k) => k !== "customerId")) : 改回))) throw new 不动("撤回之后又改过");
      const 写回 = 拣(解<值表>(row.written, {}), 键);
      // 同撤回那边：填过结算 / 已开票金额（含待确认）的项目，恢复导入也不许把阶段 / 状态带回（会让项目退出订单、退回确认和已固定的提成）；整条留下并写明
      if (e === "opportunity" && ("stage" in 写回 || "status" in 写回) && (await 是项目(tx, t.targetId))) {
        const 结 = await tx.project.findUnique({ where: { id: t.targetId }, select: { settleStatus: true, settleAmount: true, invoicedAmount: true } });
        if (结 && 填过结算(结)) throw new 不动(导入撤回填过结算话);
      }
      if (e === "opportunity" && "amount" in 写回 && (await 是项目(tx, t.targetId)) && (await 订单金额锁住(tx, t.targetId))) throw new 不动(导入撤回订单金额已锁话);
      if (e === "opportunity" && (await 进订单缺签约(tx, t.targetId, 写回))) throw new 不动(导入进订单缺签约话); // 同撤回那边（T-0219）
      const 复拦 = e === "opportunity" && 写回.status ? await 过拦("改结局", tx, t.targetId, { status: 写回.status }) : null; if (复拦) throw new 不动(复拦); // T-1056
      const 判死 = e === "opportunity" && !批?.撤回导入 && ("stage" in 写回 || "status" in 写回) ? await 判死改不了(tx, t.targetId, 写回.status ?? 解<值表>(存的对照?.written ?? null, {}).status) : null; if (判死) throw new 不动(判死); // T-0962：撤回之后被复核 / 终判判死的，恢复不改回；撤回途中项目改回来跟客户的是还原，不拦
      // 现负责人自己发起了移交、还没了结：恢复会把负责人换走，这一行不恢复（T-0926；和客户同一负责人的项目一起管，客户这批没换过负责人的项目照旧恢复 T-0935）
      if ((await 换负责人碰上移交(tx, e, t.targetId, 写回, 现值)) && (e === "customer" || (await 客户这批要换负责人(tx, row.batchId, t.targetId, "新")))) throw new 移交留(恢复导入移交没了结话);
      if (e === "opportunity" && "ownerId" in 写回 && (await 项目该随客户不恢复(tx, row.batchId, t.targetId, 写回.ownerId))) throw new 移交留(恢复导入项目随客户没恢复话);
      const 这批: 改的批 = 批 ?? { 批次Id: row.batchId, 补培育: false };
      这批.还原写 = true; // 1213A-B4：恢复照原样写回，不看分配方式的锁
      await 恢复拦号(tx, 查, e, e === "customer" ? t.targetId : String(现值.customerId), 写回, row, 存的对照, { 原对照 });
      await 改(tx, e, t.targetId, e === "opportunity" && 批?.撤回导入 ? await 判死不挪位置(tx, t.targetId, 写回, row) : 写回, 现值, new Date().toISOString(), 这批).catch(转不动); if (e === "followup" && 写回.projectId) await 改记挂到(tx, row.batchId, t.targetId, String(写回.projectId));
      const 写过 = 解<值表>(row.written, {});
      if (键.includes("assignWay") && 规(写过.assignWay) !== 规(写回.assignWay)) await tx.entImportRow.update({ where: { id: row.id }, data: { written: J(跟实写(写过, 写回)) } });
      // 又换了一次客户负责人：这次带走了哪些重记进导入记录，下回撤回按它带回
      if (这批.换人带走) await tx.entImportRow.update({ where: { id: row.id }, data: { before: J({ ...解<值表>(row.before, {}), [换人带走键]: J(这批.换人带走) }) } });
      if (e === "followup") 碰过.add(String(现值.customerId));
      if (e === "opportunity") {
        const 写的 = 解<值表>(row.written, {}).customerId;
        if (现值.customerId) 项目碰过.add(String(现值.customerId));
        if (写的) 项目碰过.add(String(写的));
        if (键.includes("customerId")) for (const c of [现值.customerId, 写的]) if (c) 碰过.add(String(c));
      }
      恢复了 = true;
    }
  }
  if (存的对照) {
    if (现对照) await tx.entExternalRef.update({ where: { id: 现对照.id }, data: 对照数据(存的对照) });
    else await tx.entExternalRef.create({ data: { source: 存的对照.source, entity: e, externalId: 存的对照.externalId, ...对照数据(存的对照) } });
  }
  return 恢复了;
}

/* ───────────────────────── 一批 ───────────────────────── */

function 原因(e: unknown): string {
  if (e instanceof 不动) return e.message;
  const msg = e instanceof Error ? e.message : String(e);
  return `出错：${msg.trim().split("\n").pop()?.slice(0, 200) ?? ""}`;
}

function 记账(a: 账, 加: Partial<Record<"删掉" | "还原" | "恢复" | "改挂" | "培育撤", number>>, 留: 留下明细[]): 账 {
  const b = { ...a, 留下: [...a.留下] };
  for (const [k, n] of Object.entries(加) as ["删掉" | "还原" | "恢复" | "改挂" | "培育撤", number][]) b[k] = (b[k] ?? 0) + n;
  b.留下数 += 留.length;
  for (const x of 留) if (b.留下.length < 明细上限) b.留下.push(x);
  return b;
}

/** 批次还在这个状态才往下走，顺手把这一趟的账记上 */
async function 入账(tx: Tx, 批次Id: string, 状态: string, 动作: 账["动作"], 加: Partial<Record<"删掉" | "还原" | "恢复" | "改挂" | "培育撤", number>>, 留: 留下明细[]) {
  const b = await tx.entImportBatch.findUnique({ where: { id: 批次Id }, select: { status: true, revertNote: true } });
  if (b?.status !== 状态) throw new 让位();
  const 旧 = 解<账 | null>(b.revertNote, null);
  const a = 记账(旧?.动作 === 动作 ? 旧 : 空账(动作), 加, 留);
  await tx.entImportBatch.update({ where: { id: 批次Id }, data: { revertNote: J(a) } });
}

/**
 * 分段跑一类：每趟一个事务；这一趟出错就退回一条一条来，出错那条记成留下。
 * 这一次调用至少跑一趟（跑过记在 跑过.有），之后时间到了、还有没处理的就返回 false；取到不满一趟 = 这一类处理完了
 */
async function 分段跑<T extends { id: string }>(
  截止: number,
  跑过: { 有: boolean },
  取: () => Promise<T[]>,
  一趟: (段: T[]) => Promise<void>,
  单条出错: (x: T, e: unknown) => Promise<void>,
): Promise<boolean> {
  for (;;) {
    const 段 = await 取();
    if (!段.length) return true;
    if (跑过.有 && Date.now() >= 截止) return false;
    跑过.有 = true;
    try {
      await 一趟(段);
    } catch (e) {
      if (e instanceof 让位) throw e;
      for (const x of 段) {
        try {
          await 一趟([x]);
        } catch (e1) {
          if (e1 instanceof 让位) throw e1;
          await 单条出错(x, e1);
        }
      }
    }
    if (段.length < 每趟条数) return true;
  }
}

export async function 别的在写(source: string, 批次Id: string): Promise<boolean> {
  return (await prisma.entImportBatch.count({ where: { source, id: { not: 批次Id }, status: { in: ["applying", "reverting", "restoring"] } } })) > 0;
}

/**
 * 整批撤回（或接着撤）。done / reverting 才撤；时间到了就返回，完了 = false 时再调一次。
 * 同一来源别的批次正在写 / 撤，先不动（之后的同步一边写一边撤会对不上）
 */
export async function 撤回一批(批次Id: string, 用户: Actor, opts: { 段长毫秒?: number } = {}): Promise<撤回结果> {
  const 开始 = Date.now();
  const 批 = await prisma.entImportBatch.findUnique({ where: { id: 批次Id } });
  if (!批 || 批.kind === "recon") throw new 导入业务拒绝(批 ? 核对表批次话 : "找不到这一批");
  if (批.status === "done") {
    if (await 别的在写(批.source, 批次Id)) throw new 导入业务拒绝("同一来源还有一批正在写入或撤回，等它完了再撤");
    await prisma.entImportBatch.updateMany({ where: { id: 批次Id, status: "done" }, data: { status: "reverting", revertNote: J(空账("撤回")) } });
  } else if (批.status === "preview" || 批.status === "applying") throw new 导入业务拒绝("这一批还没导完，不能撤回");
  else if (批.status !== "reverting") return { ...(await 结果(批次Id)), ...(批.status === "reverted" ? { 早撤过: true as const } : {}) };
  const 源 = 批.source as 来源;
  const 截止 = 开始 + (opts.段长毫秒 ?? 段长());
  // 企业版客户状态跟着项目算：开关事务外读
  const 状态开 = await 客户状态自动();
  // 无主客户出公海补潜客培育（M-公海-14）：开关事务外读
  const 补培育 = await 企业版只用项目();

  const 一趟 = (段: 记的行[]) =>
    查完再写((tx) =>
      看全部(async () => {
        const 碰过 = new Set<string>();
        const 项目碰过 = new Set<string>();
        const 加: { 删掉: number; 还原: number; 改挂?: number; 培育撤?: number } = { 删掉: 0, 还原: 0 };
        const 留: 留下明细[] = [];
        for (const row of 段) {
          // 先占住这一行：两个地方同时撤，晚到的那边让出来
          const n = await tx.entImportRow.updateMany({ where: { id: row.id, undo: null }, data: { undo: "撤了" } });
          if (n.count !== 1) throw new 让位();
          try {
            const 批: 改的批 = { 批次Id, 补培育, 操作人: 用户.id };
            const r = await 撤一行(tx, 源, 批次Id, row, 碰过, 项目碰过, 批);
            if (r !== "无") 加[r]++; if (批.改挂沟通) 加.改挂 = (加.改挂 ?? 0) + 批.改挂沟通;
            if (批.撤掉培育) 加.培育撤 = (加.培育撤 ?? 0) + 批.撤掉培育;
            for (const { 名, 有低价 } of 批.留下培育 ?? []) 留.push({ 实体: "customer", 外部ID: row.externalId, 名称: 名, 原因: 有低价 ? 培育低价留下话 : 培育留下话 });
            if (批.合同没改回) 留.push({ 实体: "opportunity", 外部ID: row.externalId, 名称: await 看名(tx, "opportunity", row.targetId, 解(row.written, {})), 原因: `合同金额没改回：${批.合同没改回}` });
            for (const 原因 of [批.渠道留下, 批.分配留下]) if (原因) 留.push({ 实体: "customer", 外部ID: row.externalId, 名称: await 看名(tx, "customer", row.targetId, 解(row.written, {})), 原因 });
          } catch (e) {
            if (!(e instanceof 不动)) throw e;
            await tx.entImportRow.update({ where: { id: row.id }, data: { undo: e instanceof 移交留 ? 移交留下 : "留下" } });
            const 这条: 留下明细 = { 实体: row.entity as 实体, 外部ID: row.externalId, 名称: await 看名(tx, row.entity as 实体, row.targetId, 解(row.written, {})), 原因: e.message };
            留.push(这条);
            if (row.entity !== "customer" || !(e instanceof 移交留)) continue;
            // 项目那趟之后才发起的移交：已经撤了的项目改回来，跟客户一起留下（T-0935）
            const { 改回, 没跟上 } = await 项目改回跟客户(tx, 批次Id, row.targetId, (t, p) => 恢复一条(tx, t, p, 碰过, 项目碰过, { 批次Id, 补培育, 操作人: 用户.id, 撤回导入: true, 改回撤前: true }));
            for (const { 行: p, 原因 } of 没跟上) 这条.原因 += 项目没跟上话(await 看名(tx, "opportunity", p.targetId, 解(p.written, {})), 原因);
            for (const p of 改回) {
              加.还原--;
              留.push({ 实体: "opportunity", 外部ID: p.externalId, 名称: await 看名(tx, "opportunity", p.targetId, 解(p.written, {})), 原因: 撤回导入项目随客户没撤话 });
            }
          }
        }
        await 重算最近跟进(tx, 碰过);
        await 跟着项目重算(tx, 状态开, 项目碰过);
        await 项目变了(tx, [...项目碰过]); // 1213A-B4：撤回 / 恢复一批，客户分配方式按库里当时状态重算
        await 入账(tx, 批次Id, "reverting", "撤回", 加, 留);
      }),
    );
  const 出错留下 = (row: 记的行, e: unknown) =>
    查完再写(async (tx) => {
      const n = await tx.entImportRow.updateMany({ where: { id: row.id, undo: null }, data: { undo: "留下" } });
      if (n.count !== 1) throw new 让位();
      await 入账(tx, 批次Id, "reverting", "撤回", {}, [{ 实体: row.entity as 实体, 外部ID: row.externalId, 名称: row.targetId, 原因: 原因(e) }]);
    });

  const 取补建 = () => prisma.entImportRow.findMany({ where: 待收沟通补建(批次Id), orderBy: { id: "asc" }, take: 每趟条数 });
  const 收一趟 = (段: 记的行[]) =>
    查完再写((tx) => 看全部(async () => {
      let 占到 = 0;
      for (const 批ids of 分片(段.map((r) => r.id))) 占到 += (await tx.entImportRow.updateMany({ where: { id: { in: 批ids }, undo: null }, data: { undo: "撤了" } })).count;
      if (占到 !== 段.length) throw new 让位();
      const { 留下: 留, 删了 } = await 收回沟通补建(tx, 段);
      await 入账(tx, 批次Id, "reverting", "撤回", 删了 ? { 培育撤: 删了 } : {}, 留.map((x) => ({ 实体: "customer" as const, 外部ID: x.customerId, 名称: x.名, 原因: x.有低价 ? 沟通培育低价留下话 : 沟通培育留下话 })));
    }));
  const 跑过 = { 有: false };
  try {
    for (const e of [...实体顺序].reverse()) {
      // 同一类里先退改过的（同号并入的对照行连着本批新建的那条），再删新建的
      const 取 = () =>
        prisma.entImportRow.findMany({
          where: { batchId: 批次Id, entity: e, undo: null },
          orderBy: [{ kind: "desc" }, { createdAt: "desc" }, { id: "desc" }],
          take: 每趟条数,
        });
      if (!(await 分段跑(截止, 跑过, 取, 一趟, 出错留下))) return 结果(批次Id);
      // 沟通退完、退联系人和客户之前收掉为对不上的沟通建的培育项目（T-0668）：放到收尾才删，本批的客户、主联系人会因为挂着项目撤不掉。同样分段
      if (e === "followup" && !(await 分段跑(截止, 跑过, 取补建, 收一趟, (r, x) => 出错留下({ ...r, entity: "customer" }, x)))) return 结果(批次Id);
    }
  } catch (e) {
    if (!(e instanceof 让位)) throw e;
    return 结果(批次Id);
  }

  const n = await prisma.$transaction(async (tx) => {
    const n = await tx.entImportBatch.updateMany({ where: { id: 批次Id, status: "reverting" }, data: { status: "reverted", revertedAt: new Date() } });
    if (n.count !== 1) return n;
    // 撤回 / 恢复让无主客户出了公海的：整批行都处理完、同一个事务末尾再补潜客培育（nurture-rows.ts）
    await 补待补的(tx, 批次Id, 用户.id);
    // 客户电话落主联系人时记进子表的号（E-260，apply.ts 号码行）：联系人、客户逐行退完再摘
    await 撤回补的子表号(tx, 批次Id);
    await tx.entConflict.updateMany({ where: { batchId: 批次Id, status: "待定" }, data: { status: "已撤回" } });
    if (批.kind === "resolve") await 定的冲突回待定(tx, 批次Id);
    return n;
  });
  if (n.count === 1) {
    const r = await 结果(批次Id);
    await recordAudit({
      user: 用户,
      action: "ent-revert",
      entity: "EntImportBatch",
      entityId: 批次Id,
      summary: `撤回从${来源名[源] ?? 源}${叫法(批.kind)}的那一批：删掉 ${r.删掉} 条，还原 ${r.还原} 条${r.留下数 ? `，${r.留下数} 条导入后被动过、留下没动` : ""}`,
      detail: { batchId: 批次Id, 删掉: r.删掉, 还原: r.还原, 留下数: r.留下数 },
    });
    for (const p of ["/customers", "/leads", "/projects", "/dashboard"]) revalidatePath(p);
  }
  return 结果(批次Id);
}

/**
 * 撤回之后再恢复（或接着恢复）：回收区里的照原 id 建回去，改回去的格子再改成导入后的样子。
 * 撤回之后原系统那条又导进来 / 又同步过、或又被人改过的，跳过不动，记进 revertNote；那几行仍算撤着
 */
export async function 恢复一批(批次Id: string, 用户: Actor, opts: { 段长毫秒?: number } = {}): Promise<撤回结果> {
  const 开始 = Date.now();
  const 批 = await prisma.entImportBatch.findUnique({ where: { id: 批次Id } });
  if (!批 || 批.kind === "recon") throw new 导入业务拒绝(批 ? 核对表批次话 : "找不到这一批");
  if (批.status === "reverted") {
    if (await 别的在写(批.source, 批次Id)) throw new 导入业务拒绝("同一来源还有一批正在写入或撤回，等它完了再恢复");
    await prisma.entImportBatch.updateMany({ where: { id: 批次Id, status: "reverted" }, data: { status: "restoring", revertNote: J(空账("恢复")) } });
  } else if (批.status === "done" && 解<账 | null>(批.revertNote, null)?.动作 === "恢复") return 结果(批次Id); // 已经恢复完了（两边同时点）
  else if (批.status !== "restoring") throw new 导入业务拒绝("这一批没有撤回，不用恢复");
  const 截止 = 开始 + (opts.段长毫秒 ?? 段长());
  const 状态开 = await 客户状态自动();
  // 无主客户出公海补潜客培育（M-公海-14）：开关事务外读
  const 补培育 = await 企业版只用项目();

  const 一趟 = (段: 回收行[]) =>
    查完再写((tx) =>
      看全部(async () => {
        const 碰过 = new Set<string>();
        const 项目碰过 = new Set<string>();
        let 恢复 = 0, 改挂 = 0;
        const 留: 留下明细[] = [];
        const 表 = await 段占用(tx, 段);
        for (const t of 段) {
          const n = await tx.entTrash.updateMany({ where: { id: t.id, restoredAt: null }, data: { restoredAt: new Date() } });
          if (n.count !== 1) throw new 让位();
          const row = t.rowId ? await tx.entImportRow.findUnique({ where: { id: t.rowId } }) : null;
          try {
            const 批: 改的批 = { 批次Id, 补培育, 操作人: 用户.id };
            const 查: 号查 = { 表, 话: [] };
            if (await 恢复一条(tx, t, row, 碰过, 项目碰过, 批, 查)) 恢复++; 改挂 += 批.改挂沟通 ?? 0;
            if (查.话.length) 留.push({ 实体: t.entity as 实体, 外部ID: row?.externalId ?? "", 名称: await 看名(tx, t.entity as 实体, t.targetId, 解(t.data, {})), 原因: 查.话.join("；") });
            for (const { 名, 有低价 } of 批.留下培育 ?? []) 留.push({ 实体: "customer", 外部ID: row?.externalId ?? "", 名称: 名, 原因: 有低价 ? 培育低价留下话 : 培育留下话 });
            if (批.分配留下) 留.push({ 实体: "customer", 外部ID: row?.externalId ?? "", 名称: await 看名(tx, "customer", t.targetId, 解(t.data, {})), 原因: 批.分配留下 });
            if (row) await tx.entImportRow.update({ where: { id: row.id }, data: { undo: null } });
          } catch (e) {
            if (!(e instanceof 不动)) throw e;
            // 跳过的这条仍算撤着（行上 undo 不清）；回收区里标成处理过，不再重试。因移交跳过的客户行记一笔，它的项目认（T-0935）
            if (row && e instanceof 移交留) await tx.entImportRow.update({ where: { id: row.id }, data: { undo: 移交没恢复 } });
            留.push({ 实体: t.entity as 实体, 外部ID: row?.externalId ?? "", 名称: await 看名(tx, t.entity as 实体, t.targetId, 解(t.data, {})), 原因: e.message });
          }
        }
        await 重算最近跟进(tx, 碰过);
        await 跟着项目重算(tx, 状态开, 项目碰过);
        await 项目变了(tx, [...项目碰过]); // 1213A-B4：撤回 / 恢复一批，客户分配方式按库里当时状态重算
        await 入账(tx, 批次Id, "restoring", "恢复", 改挂 ? { 恢复, 改挂 } : { 恢复 }, 留);
      }),
    );
  const 出错跳过 = (t: 回收行, e: unknown) =>
    查完再写(async (tx) => {
      const n = await tx.entTrash.updateMany({ where: { id: t.id, restoredAt: null }, data: { restoredAt: new Date() } });
      if (n.count !== 1) throw new 让位();
      await 入账(tx, 批次Id, "restoring", "恢复", {}, [{ 实体: t.entity as 实体, 外部ID: "", 名称: t.targetId, 原因: 原因(e) }]);
    });

  const 跑过 = { 有: false };
  try {
    for (const e of 实体顺序) {
      // 回收区是倒着进来的：后进的先恢复 = 照原来写的顺序
      const 取 = () => prisma.entTrash.findMany({ where: { batchId: 批次Id, entity: e, restoredAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 每趟条数 });
      if (!(await 分段跑(截止, 跑过, 取, 一趟, 出错跳过))) return 结果(批次Id);
    }
  } catch (e) {
    if (!(e instanceof 让位)) throw e;
    return 结果(批次Id);
  }

  // 企业版客户没有电话（E-260）：数据脚本之前撤回的批次，快照里客户电话不是空的，建回来又带着号（建回 照快照写）。
  // 整批都建回完再挪（这一批的联系人也建回了，号落到他们身上，不另按客户名建一位）：照回收站捞回那样落到主联系人、客户电话置空。
  // 每 100 位一个小事务；断了再调一次接着来（挪过的客户电话已经空了，不会再挪）
  await 建回的客户号落主联系人(批次Id);

  const n = await prisma.$transaction(async (tx) => {
    const n = await tx.entImportBatch.updateMany({ where: { id: 批次Id, status: "restoring" }, data: { status: "done", revertedAt: null } });
    if (n.count !== 1) return n;
    // 撤回 / 恢复让无主客户出了公海的：整批行都处理完、同一个事务末尾再补潜客培育（nurture-rows.ts）
    await 补待补的(tx, 批次Id, 用户.id);
    // 客户电话落主联系人时记进子表的号（E-260）：联系人、客户都建回了再记回去
    const 没记回 = await 恢复补的子表号(tx, 批次Id);
    if (没记回.length) await 入账(tx, 批次Id, "done", "恢复", {}, 没记回);
    // 撤回时留下没动的那几行：恢复完又是这一批的了，下次撤回照常处理
    await tx.entImportRow.updateMany({ where: { batchId: 批次Id, undo: { in: ["留下", 移交留下] } }, data: { undo: null } });
    // 冲突回到待定；同一条原系统记录之后又有一笔待定的，就不再翻出这一笔
    const 撤着 = await tx.entConflict.findMany({ where: { batchId: 批次Id, status: "已撤回" }, select: { id: true, source: true, entity: true, externalId: true } });
    for (const c of 撤着) {
      const 有新的 = await tx.entConflict.count({ where: { source: c.source, entity: c.entity, externalId: c.externalId, status: "待定" } });
      if (!有新的) await tx.entConflict.update({ where: { id: c.id }, data: { status: "待定" } });
    }
    if (批.kind === "resolve") await 冲突再定回去(tx, 批次Id, 批.plan, 批.userId);
    return n;
  });
  if (n.count === 1) {
    const r = await 结果(批次Id);
    await recordAudit({
      user: 用户,
      action: "ent-restore",
      entity: "EntImportBatch",
      entityId: 批次Id,
      summary: `恢复撤回的那一批（${来源名[批.source as 来源] ?? 批.source}${叫法(批.kind)}）：恢复 ${r.恢复} 条${r.留下数 ? `，${r.留下数} 条撤回后又有变动、跳过` : ""}`,
      detail: { batchId: 批次Id, 恢复: r.恢复, 留下数: r.留下数 },
    });
    for (const p of ["/customers", "/leads", "/projects", "/dashboard"]) revalidatePath(p);
  }
  return 结果(批次Id);
}

/** 这一批回收区里建回 / 改回的客户，客户电话不是空的：号落到主联系人、客户电话置空（restore-number-to-contact.ts，同回收站捞回） */
async function 建回的客户号落主联系人(批次Id: string): Promise<void> {
  const ids = [...new Set((await prisma.entTrash.findMany({ where: { batchId: 批次Id, entity: "customer" }, select: { targetId: true } })).map((t) => t.targetId))];
  for (let i = 0; i < ids.length; i += 100) {
    const 有号 = await 看全部(() => prisma.customer.findMany({ where: { id: { in: ids.slice(i, i + 100) }, phone: { not: "" } }, select: { id: true } }));
    if (!有号.length) continue;
    await 查完再写((tx) =>
      看全部(async () => {
        for (const c of 有号) await 捞回客户号落主联系人(tx, c.id);
      }),
    );
  }
}

/* ───────────────────────── 冲突处理那一批 ───────────────────────── */

/** 冲突处理那一批记的计划：每一笔定的是哪个冲突、选了什么、当时冲突是哪一批记的、原系统那份的指纹 */
export type 定的一笔 = { 冲突Id: string; 选: "采用原系统" | "保留我们"; 批次Id: string | null; 指纹: string };

/** 这一笔冲突在这一批里记的那一行（本地已删又保留我们的没有行） */
const 那一行 = (tx: Tx, 批次Id: string, c: { entity: string; externalId: string }) =>
  tx.entImportRow.findFirst({ where: { batchId: 批次Id, entity: c.entity, externalId: c.externalId }, select: { undo: true } });

/** 撤回冲突处理那一批：定下的冲突回到待定。那一行留下没撤的、同一条原系统记录之后又有待定的，不动 */
async function 定的冲突回待定(tx: Tx, 批次Id: string): Promise<void> {
  const 定了 = await tx.entConflict.findMany({ where: { resolveBatchId: 批次Id, status: { in: ["采用原系统", "保留我们"] } } });
  for (const c of 定了) {
    const undo = (await 那一行(tx, 批次Id, c))?.undo;
    if (undo === "留下" || undo === 移交留下) continue;
    const 有新的 = await tx.entConflict.count({ where: { source: c.source, entity: c.entity, externalId: c.externalId, status: "待定" } });
    if (!有新的) await tx.entConflict.update({ where: { id: c.id }, data: { status: "待定", resolvedById: null, resolvedAt: null } });
  }
}

/** 恢复冲突处理那一批：回到待定的冲突再定回去。撤回之后又同步过（冲突换了一份）、那一行没恢复的，仍待定 */
async function 冲突再定回去(tx: Tx, 批次Id: string, plan: string | null, userId: string | null): Promise<void> {
  for (const p of 解<定的一笔[]>(plan, [])) {
    const c = await tx.entConflict.findUnique({ where: { id: p.冲突Id } });
    if (!c || c.status !== "待定" || c.resolveBatchId !== 批次Id) continue;
    if (c.batchId !== p.批次Id || 解<{ 指纹?: string }>(c.incoming, {}).指纹 !== p.指纹) continue;
    const 行 = await 那一行(tx, 批次Id, c);
    if (行 && 行.undo !== null) continue;
    await tx.entConflict.update({ where: { id: c.id }, data: { status: p.选, resolvedById: userId, resolvedAt: new Date() } });
  }
}

async function 结果(批次Id: string): Promise<撤回结果> {
  const b = (await prisma.entImportBatch.findUnique({ where: { id: 批次Id } }))!;
  const a = 解<账 | null>(b.revertNote, null) ?? 空账("撤回");
  const { 动作, ...数 } = a;
  const 完了 = 动作 === "撤回" ? b.status === "reverted" : b.status === "done";
  return { 状态: b.status, 完了, ...数 };
}

/** 报告页用：留下的那几条按类分组的说法 */
export function 留下说法(x: 留下明细): string {
  return `${实体名[x.实体]}「${x.名称}」：${x.原因}`;
}
