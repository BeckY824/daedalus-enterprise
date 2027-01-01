"use server";

import { 记表单结果 } from "@/lib/enterprise/ai-draft-keep";
import { 定项目 } from "@/lib/enterprise/todo-project";
import { 自己负责的项目, 自己项目上我记的 } from "@/lib/enterprise/own-project-follow"; import { 照原样搬 } from "@/lib/name-restore";
import { 服务端零散口 } from "@/packs/misc-server-steps";
import { 带卡记号, 记卡记号 } from "@/lib/enterprise/ai-card-once";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { hasVisibleText } from "@/lib/form-validation";
import { 不在了 } from "@/lib/not-there"; import { revalidatePath } from "next/cache";
import { prisma, defaultClient } from "@/lib/prisma";
import { 只读客户, 只读话, 读的我, 看全部, 同事的客户, 教练可建项目 } from "@/lib/team-scope";
import type { Prisma } from "@/generated/prisma"; import { requireUser } from "@/lib/auth";
import { FOLLOW_TYPES, FOLLOW_RECORD_STATUSES } from "@/lib/constants";
import { 客户存了推项目 } from "@/lib/project/auto-advance";
import { 客户跟进后勾掉将回收提醒 } from "@/lib/project/db"; import { recordAudit } from "@/lib/audit";
import { 联系方式文, 记联系号码改动, 前后明细 } from "@/lib/enterprise/contact-change-log";
import { 领取 } from "../pool-actions"; import { 认回其一, 打码号对不上话, 号键 } from "@/lib/phone";
import { 认回删掉的 } from "@/lib/enterprise/contact-delete-record";
import { 号码脱敏器按客户, 公海脱敏, 公海脱敏文字, 公海文字打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 有规矩 } from "@/lib/house-rules"; import { 待分配不能动 } from "@/lib/enterprise/await-assign";
import { 定沟通方式, 定发起主体 } from "@/lib/enterprise/dict";
import { 软删开着, 撤销软删, 删除挡, 看已删 } from "@/lib/enterprise/soft-delete";
import { 查完再写 } from "@/lib/check-then-write";
import { 占着待分配, 能恢复, 没设业务角色, 没业务角色不能领话, 能领公海, 不能领公海话, 只读角色, 只读话of, 能给客户建项目 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org"; import { 只看写挡话 } from "@/lib/enterprise/create-why";
import { 无效客户不能记沟通话 } from "@/lib/project-core/pool-rules"; import { 这人公海记沟通话, 记沟通卡没项目话, 领取会按线拦 } from "@/lib/enterprise/pool-follow-reason";
import type { 组织 } from "@/lib/project-core/org-core";
import { 同事项目计划挡 } from "@/lib/enterprise/plan-project-guard";
import { 能改这条沟通, 能删沟通, 不能删沟通话, 本人限时改挡, 本人限时适用, 看不到客户改不了, 看不到客户改不了话, 不能改沟通话, 改沟通的顺带, 本人改不能变待办话, 本人改只改内容话, 卡片刚记的能撤, 在卡片撤销里, 卡片撤销过时话, 客户事项挡, 本人勾完成挡, 同事名下事项挡按id } from "@/lib/enterprise/follow-perm"; import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 记沟通编号 } from "@/lib/project-core/followup-meta";
import { 删沟通带走下一步 } from "@/lib/enterprise/follow-next-step";
import { 卡点脱离沟通 } from "@/lib/project/blocker"; import { 在推项目条件 } from "@/lib/project-core/active";
import { 能记售后回访, 售后不能记话, 售后回访主题, 定沟通挂哪个项目, 可记沟通项目们, 要挂项目的类型, 免挂项目中, 能往项目记沟通, 售后公海话, 别线不能领话, 沟通项目不在话, 待办改沟通话, 沟通不是组员话, 沟通都不能记话, type 可记项目 } from "@/lib/project/follow-needs-project"; import { 联系人总闸 } from "@/lib/enterprise/follow-contact-gate";
import { 记沟通标记 } from "@/lib/project-core/stage-gates";
import { 版本冲突, 版本条件, 推进版本 } from "@/lib/edit-version"; import { dayjs } from "@/lib/utils";
import { parseScheduleDate } from "@/lib/schedule-date";
import { 是逾期 } from "@/lib/overdue"; import { parseDateInput } from "@/lib/date-input";
import { 联系人电话, 未归属联系人电话, 规整, 规整企业联系人, type 联系人字段, type 企业联系人资料 } from "./contact-input";
export type { 企业联系人资料 } from "./contact-input";
import { 验联系人号码们, 清过标, 存联系人号码, 种类叫法, 号码种类表, 联系人号码们 } from "@/lib/enterprise/customer-v2-db";
import { 联系人姓名问题 } from "@/lib/enterprise/customer-v2";
import { 摘联系人号 } from "@/lib/enterprise/contact-number-detach";
import { 联系人查重, 联系人撞号话, 联系人回收站撞, 联系人回收站撞话, type 撞到的联系人 } from "@/lib/enterprise/contact-dedupe";
import { 事务里再查, 新出现的号, 遮清过的, 遮清过的回收站, 老号撞了留原样, 联系人事务里撞了 } from "@/lib/enterprise/contact-dedupe-tx";
import { 企业版字典, 本套名, 同名们 } from "@/lib/project-core/stage-dict";
import { AI复核中带, 短沟通提示 } from "@/lib/enterprise/tri-state-detail";
import { 超时短沟通提示 } from "@/lib/enterprise/reply-overdue"; import { 备没联系上 } from "@/lib/enterprise/no-reach-save"; import { 挡缺手机号 } from "@/lib/enterprise/wa-need-phone";
import { 沟通无意义挡, 读沟通判定须知, 规整附件摘要, type 沟通判定须知 } from "@/lib/enterprise/meaningless-follow"; import { 并已存录音 } from "@/lib/enterprise/follow-rec"; import { 标没主的沟通录音 } from "@/lib/enterprise/follow-rec-clean";
import { 不算沟通的类型 } from "@/lib/enterprise/tri-state-quota"; import { 只有原文话 } from "@/lib/enterprise/follow-attach-kind";
import { 存沟通后重算三态, 记首次有效 } from "@/lib/enterprise/tri-state-db";

import { 客户显名, 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask"; import { 收起的不能改, 沟通公海码换回 } from "@/lib/enterprise/pool-mask-restore";
import { 不是同号留痕, 不是同号留痕SQL, 同号标题问题, 是同号留痕, 同号首行换回, 同号首行没了, 同号首行不能改话 } from "@/lib/project-core/same-number-mark";
import { 清历史隐藏标记 } from "@/lib/enterprise/history-hide";
import { 读客户复制上一条 } from "@/lib/enterprise/copy-hint";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup"; import { 沟通认号, 建一次 } from "@/lib/enterprise/submit-follow";
import { 点评后有进展 } from "@/lib/enterprise/review-progress-notice";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";
import { 名字打码还原 } from "@/lib/name-phone";
import { 拍快照, 号标, 封快照, 拆快照 } from "@/lib/enterprise/unassigned-snapshot";
import { 只留这一个关键, 挂上, 挂回查重, 移出前盘号 } from "@/lib/enterprise/unassigned-attach";
import { 名字打过码, 名字打码器, 按客户打过码 } from "@/lib/enterprise/name-mask";
import { 计划办结, 计划恢复, 计划日期变了 } from "@/lib/enterprise/notice-settle";
const 只有总管理能恢复话 = "只有系统管理员或回收站副手能恢复删掉的记录";

/**
 * 这一页上的写操作也要留痕。
 *
 * 跟进、待办、计划、联系人过去一条日志都不记——而它们恰恰是天天在动的东西：
 * 一条跟进被谁改了、谁把待办删了，删完界面上什么都不剩，没有任何地方能回答。
 * 「全员可见可改」成立的前提是有据可查（见 lib/audit.ts），那就不能只覆盖客户和合同。
 */
async function 客户名(id: string): Promise<string> {
  const c = await prisma.customer.findUnique({ where: { id }, select: 显名列 });
  // 日志里叫客户：全称或显名（11-19 口径）
  return c ? 全称或显名(c) : id;
}

/** 待办会出现在首页和计划页上 */
function 刷新待办(客户id: string) {
  for (const p of [`/customers/${客户id}`, "/dashboard", "/follow-ups/plans"]) revalidatePath(p);
}

/** 跟进类型在界面上叫什么。日志给人看，不写 CALL 这种值 */
function 类型名(v: string): string {
  return FOLLOW_TYPES.find((t) => t.value === v)?.label ?? v;
}

/* ---------------- 跟进记录 ---------------- */

export type FollowUpInput = {
  id?: string; /** 麦麦整理原稿的卡号（T-1830） */ 卡号?: string;
  /** 待传附件的类型摘要（E-843，前端 附件of 折出来）：带录音 / 通话记录 / 聊天记录文件算有效，不被「无意义」拦；落库后以真正的附件为准 */
  附件摘要?: import("@/lib/enterprise/tri-state-attach-type").沟通附件;
  customerId: string;
  type: string;
  /** 企业版沟通方式（企业字典 followMethod 的选项名，10-31）：有它时 type 按它对出来；没有就按 type 补。别的版本不认 */
  method?: string | null;
  /** 企业版发起主体（企业字典 followInitiator，11-01，迁移 105）：新记的没带补「我方发起」，改已有的没带不动。别的版本不认 */
  initiator?: string | null;
  /** 选填。数据库列是 NOT NULL，空的时候存空串——不为此改表结构 */
  title?: string | null;
  content: string;
  status: string;
  durationMinutes?: number | null;
  occurredAt: string;
  dueAt?: string | null;
  dueHasTime?: boolean;
  /** 新建历史提醒时，确认仍要生成已经到期的待办。 */
  确认过期待办?: boolean;
  contactId?: string | null;
  opportunityId?: string | null;
  /**
   * 企业版：新建时挂到哪个项目上（10-27 会议：「默认自动关联当前项目」，表单默认选最近在推的那个）。
   * 沟通必须挂项目（11-17）：沟通类型 undefined / null = 能记的在推项目只有一个就挂它，几个要选、没有就拦；
   * 给了就只认这位客户自己、没结束、不在公海、我是负责人或组员的项目，不对就拦（不再存成客户沟通）。编辑时忽略
   */
  projectId?: string | null;
  /**
   * 售后回访（11-25，E-283）：新记的挂在交付结清的项目上时必须带 true（不带被拦），挂在推项目上带 true 被拦；没给项目带 true 要人选（不自动挂）。
   * 带了：这条打上 FollowUp.afterSale、不跑自动推进；顺手排的计划主题带「售后回访 · 项目名」、记下 afterSaleProjectId（下次回访）。编辑时忽略，标记不给手改
   */
  售后回访?: boolean | null; /** 从首页 AI 卡、飞书卡来的：公海客户记不了时说「先到客户页点」（T-0893），只影响这句话 */ 不在客户页?: boolean; /** AI 直写、没人点过确认：每步都问的项目不写，写了也不代推（T-0662） */ 直写?: boolean;
  participants?: string | null;
  /**
   * 速记解析时粘贴的原文（聊天记录 / 口述）。只在新建且经 AI 起草时有值，
   * 存进 FollowUpSource 供简报、唤醒话术引用原话；编辑时忽略，原文不可改写
   */
  sourceText?: string | null;
  /**
   * 编辑框打开那一刻这条的 updatedAt（2026-10-04 J-105）。给了就当版本闸门：期间这条被改过（另一个窗口、同事），
   * 一格都不写、说一句；不给（AI 卡片、订单节点这些程序里调的）照旧直接写
   */
  版本?: string | null; 提交号?: string; /** 「没联系上」（T-1372，只认新记的），见 lib/enterprise/no-reach-save.ts */ 没联系上?: boolean; 再联系时间?: string | null; 已接通?: boolean;
  /** 新建跟进时的组合操作，任一项失败全部回滚（J-177）。 */
  附带?: {
    tasks: { title: string; dueAt?: string | null }[];
    plan?: { subject: string; plannedAt: string; method: string } | null;
    完成计划?: string | null;
  };
};

/** 原文最多存这么多字，与速记解析的输入上限一致 */
const SOURCE_TEXT_MAX = 5000;

/**
 * 「跟进提醒 / 跟进任务」顺带建的那条待办（2026-10-02 排查 3-2）。没有外键连着——认它靠「同一位客户、
 * 同一个标题、同一个时间、还没做」。跟进删了、改成已完成、改了时间，这条待办要跟着（复查 R：原来跟进删了待办照样到点提醒）
 */
type 带时间的跟进 = { type: string; title: string; content: string; status: string; dueAt: Date | null; dueOn?: string | null; dueHasTime?: boolean | null };
const 会带待办 = (f: 带时间的跟进) => (f.type === "TASK" || f.type === "REMIND") && Boolean(f.dueAt);
const 待办标题 = (f: 带时间的跟进) => (f.title || f.content).trim().slice(0, 60) || 类型名(f.type);
async function 跟着改待办(customerId: string, 负责人id: string, 旧: 带时间的跟进, 新: 带时间的跟进 | null, db: Prisma.TransactionClient | typeof prisma = prisma) {
  if (!会带待办(旧)) return;
  /*
    只动**一条**（第三轮复查）：原来 deleteMany / updateMany，两条同标题同时间的提醒删一条，两条待办都没了，
    人手建的同名同时间待办也被带走。一条跟进只顺带建过一条待办，就只认最早那一条
  */
  const 那条 = await db.task.findFirst({
    where: { customerId, ownerId: 负责人id, title: 待办标题(旧), dueAt: 旧.dueAt!, dueOn: 旧.dueOn ?? null, dueHasTime: 旧.dueHasTime ?? null, done: false },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!那条) return;
  if (!新 || !会带待办(新)) {
    await db.task.delete({ where: { id: 那条.id } });
  } else if (新.status === "已完成") {
    await db.task.update({ where: { id: 那条.id }, data: { done: true, doneAt: new Date() } });
  } else {
    await db.task.update({ where: { id: 那条.id }, data: { title: 待办标题(新), dueAt: 新.dueAt, dueOn: 新.dueOn ?? null, dueHasTime: 新.dueHasTime ?? null } });
  }
  刷新待办(customerId);
}

/**
 * 企业版新建沟通挂到项目上：和项目页记沟通（lib/project/db.ts 的 记项目沟通）一样挂当时的节点、编沟通号、记阶段标记，
 * 项目页的沟通里也看得到。事务外已经按「沟通必须挂项目」（lib/project/follow-needs-project.ts）定好了挂哪个，
 * 这里在事务里再核一遍（期间项目刚结束 / 进公海 / 我被移出组）：核不过返回那一句，调用方整条回滚、不存
 */
async function 挂项目(me: { id: string; role: string }, followUpId: string, customerId: string, projectId: string, db: Prisma.TransactionClient, org: 组织 | null, 售后回访 = false): Promise<string | null> {
  // 售后回访（11-25）：挂交付结清的项目，再核一遍客户不在公海、我能记（期间项目刚撤回交付结清 / 客户进了公海 / 我被移出组）
  const 条件 = 售后回访 ? { result: { in: 同名们("交付结清") } } : 在推项目条件;
  const p = await 看全部(() => db.project.findFirst({ where: { id: projectId, customerId, ...条件 }, select: { id: true, name: true, node: true, phase: true, ownerId: true, pooledAt: true, awaitAssignAt: true, result: true, members: { where: { userId: me.id }, select: { inviteStatus: true } } } }));
  if (!p) return 沟通项目不在话;
  if (售后回访) {
    const c = await 看全部(() => db.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } }));
    if (c?.pool) return 售后公海话(me.id, customerId, db, org);
    if (!能记售后回访(me, { ...p, 客户负责人: c?.salesOwnerId, 客户在公海: false }, org, p.members[0]?.inviteStatus)) return 售后不能记话;
  } else if (!能往项目记沟通(me, p, org, p.members[0]?.inviteStatus)) return 有规矩("客户") && 占着待分配(me, p) ? 待分配不能动 : 沟通不是组员话;
  // 库里存着旧节点名的按企业版的新名记（10-31 改名，写入一律新名）
  await db.followUpProject.create({ data: { followUpId, projectId: p.id, node: 本套名(p.node, 企业版字典) } });
  await 记沟通编号(db, followUpId, p.id, null);
  await 记沟通标记(db, followUpId, p.id, p.phase, false);
  revalidatePath(`/projects/${p.id}`);
  return null;
}

/** 改一条沟通前后比一比，改了哪几格（留痕用的叫法）。dueAt 只比时刻：只改了钟点有没有也算「提醒时间」 */
function 沟通改了哪些(
  前: { type: string; method: string | null; initiator: string | null; title: string; content: string; status: string; duration: number | null; occurredAt: Date; dueAt: Date | null; contactId: string | null; opportunityId: string | null; participants: string | null },
  后: { type: string; method?: string | null; initiator?: string | null; title: string; content: string; status: string; duration: number | null; occurredAt: Date; dueAt: Date | null; contactId: string | null; opportunityId: string | null; participants: string | null },
): string[] {
  const 时 = (d: Date | null) => d?.getTime() ?? null;
  const 改了: string[] = [];
  if (前.type !== 后.type || (后.method !== undefined && (前.method ?? null) !== (后.method ?? null))) 改了.push("沟通方式");
  if (后.initiator !== undefined && (前.initiator ?? null) !== (后.initiator ?? null)) 改了.push("发起主体");
  if (时(前.occurredAt) !== 时(后.occurredAt)) 改了.push("沟通时间");
  if (前.content !== 后.content) 改了.push("沟通内容");
  if (前.title !== 后.title) 改了.push("标题");
  if (前.status !== 后.status) 改了.push("状态");
  if ((前.duration ?? null) !== (后.duration ?? null)) 改了.push("时长");
  if (时(前.dueAt) !== 时(后.dueAt)) 改了.push("提醒时间");
  if ((前.contactId ?? null) !== (后.contactId ?? null)) 改了.push("联系人");
  if ((前.opportunityId ?? null) !== (后.opportunityId ?? null)) 改了.push("商机");
  if ((前.participants ?? null) !== (后.participants ?? null)) 改了.push("参与人");
  return 改了;
}

/**
 * 本人限时改（③，客户 11-19 第 32 题 A 定稿）越界了没有：标题、状态、时长、提醒时间（日期 / 钟点）、联系人、商机、参与人有一格和改前不同 = 越界。
 * 方式、发起主体、沟通时间、内容放行。空串 / 0 和空当一样（原样带回来的不误拒）；提醒只比时刻和日历日（老数据 dueHasTime 空 = 带钟点）
 */
function 限时改越界(
  前: { title: string; status: string; duration: number | null; dueAt: Date | null; dueOn: string | null; contactId: string | null; opportunityId: string | null; participants: string | null },
  后: { title: string; status: string; duration: number | null; dueAt: Date | null; dueOn: string | null; contactId: string | null; opportunityId: string | null; participants: string | null },
): boolean {
  const 空 = (v: string | null | undefined) => v?.trim() || null;
  return 空(前.title) !== 空(后.title) || 前.status !== 后.status || (前.duration || null) !== (后.duration || null)
    || (前.dueAt?.getTime() ?? null) !== (后.dueAt?.getTime() ?? null) || 空(前.dueOn) !== 空(后.dueOn)
    || 空(前.contactId) !== 空(后.contactId) || 空(前.opportunityId) !== 空(后.opportunityId) || 空(前.participants) !== 空(后.participants);
}

/** 事务里挂不上项目：抛它让整条回滚，外面接住说那一句 */
class 挂不上项目 extends Error {}

export async function saveFollowUp(input: FollowUpInput) {
  const user = await requireUser(); const 号 = await 沟通认号(user.id, input); if (号.上回) return 号.上回;
  try {
    if (!input || typeof input !== "object" || typeof input.content !== "string" || typeof input.customerId !== "string") return { ok: false as const, error: "跟进信息格式不正确" };
    // K-03：新建时带了待传附件（录音 / 聊天记录文件 / 截图…）文字可空；编辑、待办 / 提醒不放开；空文字算不算有效、拦不拦由后面的判定层定
    if (!hasVisibleText(input.content) && !(!input.id && 规整附件摘要(input.附件摘要) !== undefined && !不算沟通的类型.includes(input.type))) return { ok: false as const, error: input.附件摘要?.纪要原文 ? 只有原文话 : "请填写沟通内容" };
    // 企业版 M-权限-09（11-02 再定）：记完的沟通只有负责人能改（客户负责人或挂的项目的负责人，lib/enterprise/follow-perm.ts）；按库里那条的客户认，不信传来的
    // 例外（客户 11-19 第 32 题 A 定稿）：记这条的本人，写入 30 分钟内能改（本人限时改挡）；原本就能改的照旧不限时
    /** 走「本人限时改」放进来的（原本改不了）：只许改内容、方式、时间（③） */
    let 本人限时 = false;
    /** 记录人本人、写入 30 分钟内改（含原本就能改的管理改自己记的）：不自动推进、日志标「本人限时改」（⑤） */
    let 本人窗口内 = false;
    /** 改的那条在库里的标题（企业版编辑时读，同号标题判定用） */
    let 原标题: string | null = null;
    if (input.id && 有规矩("客户")) { await 视图写拦("FollowUp.update"); // 切换视图先说只读，不去认这条在不在（T-0821）
      // 组员记的沟通挂在别人名下的项目上，客户对他连带只读、限定层可能滤掉：限定层没给的，只再认「我记的」那一条（别人的照旧说不在了）
      const 选 = { customerId: true, ownerId: true, createdAt: true, type: true, title: true, content: true, participants: true } as const;
      const 限定给的 = await prisma.followUp.findUnique({ where: { id: input.id }, select: 选 });
      const 原那条 = 限定给的 ?? (await 看全部(() => prisma.followUp.findFirst({ where: { id: input.id!, ownerId: user.id }, select: 选 })));
      if (!原那条 || 原那条.customerId !== input.customerId) return { ok: false as const, error: !原那条 && (await 看不到客户改不了(user, input.id, input.customerId)) ? 看不到客户改不了话 : "这条跟进已经不在了，刷新看看" };
      原标题 = 原那条.title; const 收着 = await 收起的不能改(user, { id: input.id, ...原那条 }); if (收着) return { ok: false as const, error: 收着 };
      // 限定层没给的（只负责项目、看不到客户）：身为负责人的管理也只按本人 30 分钟判（T-0808）
      if (!限定给的 || !(await 能改这条沟通(user, { customerId: 原那条.customerId, id: input.id }))) {
        const 挡 = await 本人限时改挡(user, { id: input.id, ...原那条 });
        if (挡) return { ok: false as const, error: 挡 === 不能改沟通话 && (await 看不到客户改不了(user, input.id)) ? 看不到客户改不了话 : 挡 };
        本人限时 = true;
      }
      // 待办 / 提醒、导入建的、系统留痕不算本人记的（本人限时适用）
      本人窗口内 = 本人限时 || (await 本人限时适用(user, { id: input.id, ...原那条 })); const 首行回 = 是同号留痕(原标题) ? 同号首行换回(input.content, 原那条.content, (s) => 公海文字打码(s, true)) : input.content; const 换 = await 沟通公海码换回({ ...input, content: 首行回 }, 原那条); const 首行没了 = 是同号留痕(原标题) && 同号首行没了(换.ok ? 换.input.content : 首行回, 原那条.content) && (await 名字打码器(user.id)).打(原那条.customerId);
      if (首行没了) return { ok: false as const, error: 同号首行不能改话 };
      if (!换.ok) return 换; input = 换.input; // 公海里框里是打码样子：没动的换回原文，动过还带码的拒
    }
    if (!FOLLOW_TYPES.some((t) => t.value === input.type)) return { ok: false as const, error: `跟进类型「${input.type}」不是合法取值` };
    // 标题以「同号再次录入」开头会被三态、最近跟进当成系统留痕排除（same-number-mark.ts）：用户写的不许占；
    // 改的是同号留痕本身，标题必须原样（清空、改掉就成了真沟通，开始续钟、顶最近跟进）。项目详情改沟通也走这里（照带库里的标题）
    const 标题问题 = 同号标题问题(input.title, 原标题);
    if (标题问题) return { ok: false as const, error: 标题问题 };
    if (!FOLLOW_RECORD_STATUSES.includes(input.status as (typeof FOLLOW_RECORD_STATUSES)[number])) return { ok: false as const, error: `记录状态「${input.status}」不是合法取值` };
    if (input.durationMinutes != null && !(Number.isFinite(input.durationMinutes) && input.durationMinutes >= 0)) return { ok: false as const, error: "通话时长不能为负数" };
    const 有效日期 = (v: unknown) => parseDateInput(v) !== null;
    if (!有效日期(input.occurredAt) || (input.dueAt != null && !有效日期(input.dueAt))) return { ok: false as const, error: "跟进或提醒时间格式不正确" };
    const 期限 = parseScheduleDate(input.dueAt, undefined, input.dueHasTime);
    if (!期限) return { ok: false as const, error: "提醒日期或钟点选择不正确" };
    const now = new Date();
    if (parseDateInput(input.occurredAt)!.getTime() > now.getTime() + 60_000) return { ok: false as const, error: "发生时间不能在未来，预定事项请使用跟进计划" };
    if (!input.id && (input.type === "REMIND" || input.type === "TASK") && input.status !== "已完成" && input.dueAt &&
      (期限.on ? 是逾期(期限.on, now) : 期限.at!.getTime() < now.getTime() - 60_000) && input.确认过期待办 !== true) return { ok: false as const, error: "这个提醒时间已过期，请确认仍要创建过期待办，或修改时间/标记已完成" };
    const extra = input.附带;
    if (extra && (input.id || !Array.isArray(extra.tasks) || extra.tasks.length > 20 || extra.tasks.some((t) => !t || typeof t.title !== "string" || !hasVisibleText(t.title) || (t.dueAt != null && !有效日期(t.dueAt))) ||
      (extra.plan && (typeof extra.plan.subject !== "string" || !hasVisibleText(extra.plan.subject) || !有效日期(extra.plan.plannedAt) || typeof extra.plan.method !== "string" || !hasVisibleText(extra.plan.method))) ||
      (extra.完成计划 != null && (typeof extra.完成计划 !== "string" || !extra.完成计划)))) return { ok: false as const, error: "附带待办或计划信息不完整，请检查后重试" };
    /*
      同事的客户（团队开了互看，2026-10-20）：只许新记一条跟进。改已有的、顺手建待办 / 计划、完成别人的计划都不行——
      服务端同一份规矩（scope-policy 互看可加），本机先说清楚，不等推上去被拒进「待核对」
    */
    const 目标 = await prisma.customer.findUnique({ where: { id: input.customerId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
    const 只读档 = 目标 ? await 只读客户(defaultClient, 目标) : false;
    /*
      只负责项目、看不到客户的人（T-0808）：新记一条挂到自己负责的项目上（能不能记下面 定沟通挂哪个项目 核），或改自己 30 分钟内记的那条（上面 本人限时改挡 核过）。
      只写这一条沟通：不领公海、不建待办 / 计划；别的照旧当客户看不到
    */
    const 自己项目 = 目标 ? null : input.id ? (本人限时 ? await 自己项目上我记的(user, input.customerId, input.id) : null)
      : 要挂项目的类型(input.type) && !免挂项目中() && !extra?.tasks?.length && !extra?.plan && !extra?.完成计划 ? await 自己负责的项目(user, input.customerId, input.projectId) : null;
    /*
      企业版只能看的客户（虚线下属的、市场成员相关的、只因进了项目组看得到的）：照旧不能改、不能建待办 / 计划。
      唯一例外（11-17 客户定「组员能记，限本项目的组员」）：新记一条沟通、挂到我已进组的在推项目上——下面 定沟通挂哪个项目 核
      「已进组、在推、有业务角色」，核不过照旧说只读；记录人是我，客户和项目负责人不变
    */
    const 组员来记 = 只读档 === "全" && 有规矩("客户") && !input.id && 要挂项目的类型(input.type) && !免挂项目中() && !extra?.tasks?.length && !extra?.plan && !extra?.完成计划;
    /*
      本人限时改（11-19）：组员改自己 30 分钟内记的、挂在项目上的那条（上面 本人限时改挡 核过还能往那个项目记沟通），客户对他只读也放行，
      只改这一条（不建待办 / 计划，下面「附带」本来就不许和改一起来）；没挂项目的照旧按只读
    */
    const 本人改只读的 = 本人限时 && 只读档 === "全" && !!(await 看全部(() => prisma.followUpProject.count({ where: { followUpId: input.id! } })));
    if (只读档 === "全" && !组员来记 && !本人改只读的) return { ok: false as const, error: await 只读话(defaultClient) };
    const 同事的 = 只读档 === "加跟进";
    if (同事的) {
      if (input.id) return { ok: false as const, error: "这是同事的客户：只能新加跟进，改已有的跟进请找负责人" };
      if (extra?.tasks?.length || extra?.plan || extra?.完成计划 || ((input.type === "TASK" || input.type === "REMIND") && !!input.dueAt && input.status !== "已完成"))
        return { ok: false as const, error: "这是同事的客户：只能记沟通，待办、提醒和下一步计划请找负责人安排" };
    }
    /*
      企业版（审核 11-18 权限 P1-4）：顺手建待办 / 计划、带提醒时间的待办 / 提醒，同 saveTask / savePlan 过 客户事项挡（负责人本人）；
      顺手完成计划同 勾完成 走 本人勾完成挡。公海客户新记 = 先领再记（下面），领了就是自己的，不在这里挡
    */
    /** 事务里要复核 客户事项挡（审查 E-283：这里核过、进事务前客户被转走，事务里照旧建出待办 / 计划）：组织表在这里读好 */
    let 事项复核组织: Awaited<ReturnType<typeof 权限组织>> | undefined;
    if (有规矩("客户") && 目标 && !目标.pool) {
      const 建事项 = !!(extra?.tasks?.length || extra?.plan) || (!input.id && (input.type === "TASK" || input.type === "REMIND") && !!input.dueAt && input.status !== "已完成");
      if (建事项) 事项复核组织 = await 权限组织();
      const 挡 = 建事项 ? await 客户事项挡(user, input.customerId) : null;
      if (挡) return { ok: false as const, error: 挡 };
      if (extra?.完成计划) {
        const 要完成 = await prisma.followPlan.findFirst({ where: { id: extra.完成计划, customerId: input.customerId }, select: { ownerId: true } });
        const 完成挡 = 要完成 ? (await 本人勾完成挡(user, input.customerId, 要完成.ownerId)) ?? (await 同事项目计划挡(user, extra.完成计划)) : null;
        if (完成挡) return { ok: false as const, error: 完成挡 };
      }
    }
    // 公海客户：上面那一段不走（先领再记），但顺手完成的计划挂在同事项目上、我看不到那个项目时，领取之前就拒
    if (目标?.pool && extra?.完成计划) {
      const 挡 = await 同事项目计划挡(user, extra.完成计划);
      if (挡) return { ok: false as const, error: 挡 };
    }
    // 企业版沟通方式（10-31）：选的方式对出 type；改已有的、方式没变的不查停用
    const 读原 = () => prisma.followUp.findUnique({ where: { id: input.id! }, select: { customerId: true, contactId: true, opportunityId: true, method: true, initiator: true, type: true, ownerId: true, createdAt: true, projectNode: { select: { projectId: true } } } });
    const 原 = input.id ? await (本人改只读的 || 自己项目 ? 看全部(读原) : 读原()) : null;
    // 换客户后沟通跟着项目走、联系人 / 商机还是原客户的：和库里原值一样就不查（只认库里的）
    const 没换 = (格: "contactId" | "opportunityId") => 原?.customerId === input.customerId && 原[格] === input[格];
    // 挂的联系人、商机要是这位客户名下的（审核 11-18 权限 P2-7）：别的客户的联系人挂不上来；企业版挂靠到这位客户的联系人也算
    // 自己项目 改已有的：联系人、商机原样带回来（换了的由 限时改越界 拒），这个人看不到联系人，不在这里查
    const 原样带回 = !!自己项目 && !!input.id;
    if (!原样带回 && input.contactId && !没换("contactId") && typeof input.contactId === "string") {
      const 联系人在 = await prisma.contact.count({ where: { id: input.contactId, OR: [{ customerId: input.customerId }, ...(有规矩("客户") ? [{ customerLinks: { some: { customerId: input.customerId } } }] : [])] } });
      if (!联系人在) return { ok: false as const, error: "选的联系人不是这位客户的，请重新选择" };
    }
    if (!原样带回 && input.opportunityId && !没换("opportunityId") && typeof input.opportunityId === "string") {
      const 商机在 = await prisma.opportunity.count({ where: { id: input.opportunityId, customerId: input.customerId } });
      if (!商机在) return { ok: false as const, error: "选的商机不是这位客户的，请重新选择" };
    }
    const 方式 = await 定沟通方式(input.method, input.type, 原?.method);
    if (!方式.ok) return 方式;
    // 组员来记只认沟通：选的方式对出来是待办 / 提醒的照旧只读
    if ((组员来记 || (自己项目 && !input.id)) && !要挂项目的类型(方式.type)) return { ok: false as const, error: await 只读话(defaultClient) };
    // 沟通必须挂项目（11-17）：没挂项目的待办 / 提醒改成沟通 = 绕过来记了一条不挂项目的沟通，不让改（老的客户沟通照旧能改）
    if (input.id && 有规矩("客户") && 原 && !要挂项目的类型(原.type) && 要挂项目的类型(方式.type) && !原.projectNode) return { ok: false as const, error: 待办改沟通话 };
    // 本人限时改只改内容：沟通不能改成待办 / 提醒（那会带出待办、离开项目的沟通统计），待办 / 提醒也不能改成沟通（同上一条）
    if (本人限时 && 原 && 要挂项目的类型(原.type) !== 要挂项目的类型(方式.type)) return { ok: false as const, error: 要挂项目的类型(原.type) ? 本人改不能变待办话 : 待办改沟通话 };
    // 发起主体（11-01）：同上，改已有的、没变的不查停用
    const 发起 = await 定发起主体(input.initiator, 方式.type, input.id ? { 有: true, 值: 原?.initiator } : undefined);
    if (!发起.ok) return 发起;
    /*
      无意义沟通不能保存（F-052，开关默认开）：新记的判为无意义整条不存（下面挂项目、只读、公海那几道之后、领取公海之前：那几句更准，拦下的不顺手领走）；
      改已有的只在内容改了时判（事务里和改前比），原样带回来的老记录照存。AI 解析出来的同样只量最后存进去的内容（判为无意义都不能提交）
    */
    const 无意义 = async (内容: string, 没联系上?: boolean) => 沟通无意义挡(内容, 方式.type, { 没联系上, 写入: 原?.createdAt, 标题: input.title ?? 原标题, 附件: await 并已存录音(规整附件摘要(input.附件摘要), input.id) });
    const data = {
      type: 方式.type, ...(方式.method !== undefined ? { method: 方式.method } : {}), ...(发起.initiator !== undefined ? { initiator: 发起.initiator } : {}), title: input.title?.trim() ?? "", content: input.content.trim(), status: input.status,
      duration: input.durationMinutes ? Math.round(input.durationMinutes * 60) : null,
      occurredAt: parseDateInput(input.occurredAt)!, dueAt: 期限.at, dueOn: 期限.on, dueHasTime: 期限.hasTime,
      contactId: input.contactId || null, opportunityId: input.opportunityId || null,
      participants: input.participants || null, customerId: input.customerId,
    };
    /*
      公海客户：记跟进 = 领取（2026-10-19 用户拍板）。新记的跟进先领过来再记，
      领取照电脑上原来那一套（改负责人、记领取时间、原负责人没做完的活跟过来、操作日志）；同步时和别人抢，先同步上的拿到，
      后到的那台改负责人、领取和这条跟进都进「待核对」
    */
    /*
      沟通必须挂项目（11-17 客户定，取代 P-界面-35 / X-144）：企业版新记的沟通（待办、提醒除外）要挂这位客户一个在推项目，
      我得是负责人或已进组的组员；没给项目时能记的只有一个就挂它，几个要人选，没有就说先建项目（lib/project/follow-needs-project.ts）。
      背调存档（不挂项目也能存）不管。待办 / 提醒给了项目照样核那一个。拦下的整条不存
    */
    const 在公海 = !input.id && !自己项目 && !!(await prisma.customerPool.findUnique({ where: { customerId: input.customerId }, select: { customerId: true } }));
    // 没设业务角色的领不了（11-03）：记了就等于没领到却留了条沟通，直接说清楚，不记
    if (在公海 && 有规矩("客户") && 没设业务角色(await 权限组织(), user.id)) return { ok: false as const, error: 没业务角色不能领话 };
    // 角色不领公海的（市管、渠运、项目组员，V3.5.1）同样不记
    if (在公海 && 有规矩("客户") && !能领公海(user, await 权限组织())) return { ok: false as const, error: 只读角色(user, await 权限组织()) ? 只读话of(user, await 权限组织()) : (要挂项目的类型(方式.type) && !免挂项目中() ? await 这人公海记沟通话(user, input.customerId, input.不在客户页 === true) : null) ?? 不能领公海话 };
    /*
      标了无效的（公海回收站，P-公海-09）领不了（M-权限-03）：不顺手领取。真正的沟通（不是待办 / 提醒、不在背调存档那一段）
      挂不上在推项目就整条不存、说先恢复（原来照存一条、领取悄悄没成）；挂上了自己能记的在推项目（同事名下留在原处的那种）照存，
      同 记项目沟通Action。待办 / 提醒、背调存档照旧（P-沟通-03 允许只挂客户），只是不去领
    */
    const 无效公海 = 在公海 && 有规矩("客户") && !!(await prisma.customer.findUnique({ where: { id: input.customerId }, select: { poolInvalidAt: true } }))?.poolInvalidAt;
    const 无效要拦 = 无效公海 && 要挂项目的类型(方式.type) && !免挂项目中();
    // 挂哪个项目放在公海两道角色拦之后（那两句更准）、领取之前：拦下的不顺手领走
    const 给的项目 = typeof input.projectId === "string" && input.projectId ? input.projectId : null;
    let 挂到: string | null = null;
    /** 这条是售后回访（挂上了交付结清的项目，11-25）：只认沟通类型，待办 / 提醒带了也不算 */
    let 售后 = false;
    const 要售后 = !input.id && 有规矩("客户") && input.售后回访 === true && 要挂项目的类型(方式.type);
    // 客户不在 / 看不到（目标 = null）不在这里说，交给事务里那句「不在了 / 没权限」
    if (!input.id && (目标 || 自己项目) && 有规矩("客户") && !免挂项目中() && (给的项目 || 要挂项目的类型(方式.type))) {
      const 定 = await 定沟通挂哪个项目(user, input.customerId, 给的项目, 要售后, input.直写 === true);
      // 组员来记：没有我能记的在推项目 = 这位客户我只能看，照旧说只读（不叫他去建项目）；几个要选、选的不行照说。
      // 有我能记售后回访的交付结清项目（组员进了那个项目的组）照原话说，让他选
      if (!定.ok && 组员来记 && !定.售后?.length && (定.没项目 || 定.error === 沟通都不能记话)) return { ok: false as const, error: await 只读话(defaultClient) };
      // 公海客户确实没有我能记的在推项目：换成和客户页沟通卡同一句（先领取 / 领不了怎么办 / 先恢复，T-0893）；「请选一个关联项目」、带了项目但这个项目不行的照原话说
      const 公海话 = !定.ok && 在公海 && !给的项目 && (定.没项目 || 定.error === 沟通都不能记话) ? await 这人公海记沟通话(user, input.customerId, input.不在客户页 === true) : null;
      if (!定.ok && 无效要拦 && 公海话) return { ok: false as const, error: 公海话 };
      if (!定.ok) return { ok: false as const, error: 在公海 && !给的项目 && !无效公海 && 要售后 ? (await 领取会按线拦(user, input.customerId) ? 别线不能领话 : await 售后公海话(user.id, input.customerId)) : 公海话 ?? 定.error, ...(定.没项目 ? { 没项目: true as const } : {}), ...(定.售后?.length ? { 售后: 定.售后 } : {}) };
      挂到 = 定.projectId;
      售后 = 定.售后回访;
    }
    if (组员来记 && !挂到) return { ok: false as const, error: await 只读话(defaultClient) };
    if (无效要拦 && !挂到) return { ok: false as const, error: 无效客户不能记沟通话 }; const 顺延 = 挂到 && !input.id && 要挂项目的类型(方式.type) ? await 备没联系上({ ...input, userId: user.id, projectId: 挂到, 附件: 规整附件摘要(input.附件摘要), 现在: now }) : null; if (顺延?.ok === false) return 顺延;
    if (!input.id && (目标 || 自己项目)) {
      const 挡 = await 无意义(input.content.trim(), 顺延?.算);
      if (挡) return { ok: false as const, error: 挡, 无意义: true as const };
    }
    const 缺号 = (目标 || 自己项目 || 本人改只读的) ? await 挡缺手机号({ 沟通: 方式, 原, 记录人: 原?.ownerId ?? user.id, customerId: input.customerId, projectId: 挂到 ?? 原?.projectNode?.projectId }) : null; if (缺号) return 缺号;
    const 人 = 目标 || 自己项目 ? await 联系人总闸(user, input, 方式.type, !!自己项目) : null; if (人?.ok === false) return 人; if (人) data.contactId = 人.contactId; const 领取了 = 在公海 && !无效公海 && await 领取([input.customerId]).then((r) => r.ok && r.updated > 0); // 联系人闸（T-0727）：只读、先领取那几句过了才查，领取之前
    // 组员来记（上面已核过）：这位客户在限定层是「只能看」，新建沟通会被拦，这一笔按全部写——只写这条沟通、挂项目、客户最近跟进
    // 本人改只读的（上面核过）同理：只写这一条沟通（和它带的待办），按全部写
    const 这一笔 = <T,>(f: () => Promise<T>) => (组员来记 || 本人改只读的 || 自己项目 ? 看全部(f) : f());
    // 组织表在事务外读好：事务里再用全局连接去读，单连接时会等到事务超时
    const 挂时组织 = 挂到 ? await 权限组织() : null;
    // 改已有的：新内容判为无意义时那句（事务外先判好，事务里内容真改了才用；开关、词表不在事务里读）
    const 改无意义 = input.id ? await 无意义(input.content.trim()) : null;
    const result = await 这一笔(() => prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: 显名列 });
      // 客户在、只是看不到（比如项目组员）：说没权限，不说「不在了」（11-03 B5-6）
      if (!customer) return { ok: false as const, error: (await 看全部(() => tx.customer.findUnique({ where: { id: input.customerId }, select: { id: true } }))) ? "你没有权限给这个客户记沟通，请找负责人" : "这个客户已经不在了，请刷新重试" };
      // 顺手建待办 / 计划：按这一刻的客户负责人、项目负责人再核一遍（还没写任何东西，拦下整条不存）
      if (事项复核组织 !== undefined) {
        const 挡 = await 客户事项挡(user, input.customerId, { tx, org: 事项复核组织 });
        if (挡) return { ok: false as const, error: 挡 };
      }
      const plan = extra?.完成计划 ? await tx.followPlan.findFirst({ where: { id: extra.完成计划, customerId: input.customerId } }) : null;
      if (extra?.完成计划 && !plan) return { ok: false as const, error: "要完成的计划已不存在或不属于这位客户，请重新选择" };
      const audits: Parameters<typeof recordAudit>[0][] = [];
      let id = input.id ?? "";
      let 待办id: string | undefined;
      let 完成计划id = "";
      let 下次计划id: string | undefined;
      /** 改已有的：改了哪几格（留痕写进去；企业版一格没变不留痕，列表上「已修改」认这条痕） */
      let 改了: string[] = [];
      if (input.id) {
        const 改前 = await tx.followUp.findUnique({ where: { id: input.id }, select: { ownerId: true, type: true, method: true, initiator: true, title: true, content: true, status: true, duration: true, occurredAt: true, dueAt: true, dueOn: true, dueHasTime: true, contactId: true, opportunityId: true, participants: true } });
        if (!改前) return { ok: false as const, error: "这条跟进已经不在了（可能在别处删了），刷新看看" };
        // 内容改没改按去掉首尾空白比（老记录末尾带空白、只改日期的照存）；任务 / 提醒改成沟通 = 新记了一条沟通，内容没动也判
        const 内容动了 = 改前.content.trim() !== data.content || (不算沟通的类型.includes(改前.type) && !不算沟通的类型.includes(data.type));
        if (内容动了 && 改无意义) return { ok: false as const, error: 改无意义, 无意义: true as const };
        const 时间 = parseScheduleDate(input.dueAt, { at: 改前.dueAt, on: 改前.dueOn, hasTime: 改前.dueHasTime }, input.dueHasTime)!;
        Object.assign(data, { dueAt: 时间.at, dueOn: 时间.on, dueHasTime: 时间.hasTime });
        // 沟通时间按分钟比（低-2）：弹窗只到分钟，带秒的老记录原样交回来不算改、不被截掉秒
        if (Math.floor(data.occurredAt.getTime() / 60_000) === Math.floor(改前.occurredAt.getTime() / 60_000)) data.occurredAt = 改前.occurredAt;
        // ③ 本人限时改只改沟通内容、方式（含发起主体）、时间：别的格和改前不同就拒（还没写，直接返回不留东西）
        if (本人限时 && 限时改越界(改前, data)) return { ok: false as const, error: 本人改只改内容话 };
        const 写了 = await tx.followUp.updateMany({ where: { id: input.id, ...版本条件(input.版本) }, data: { ...data, ...推进版本(input.版本) } });
        if (写了.count === 0) return { ok: false as const, error: 版本冲突 };
        // 存的时候无效、这次改成有效：记下首次有效时刻（客户三态额度判「实时」用；不论三态开关，内容没变不查库）
        // 二期（P-沟通-16 ③）：改了内容重判「和自己上一条一字不差」（内容没变不查库）；放在记首次有效之前，首次有效才认得到新的重复标记
        if ((改前.content ?? "").trim() !== (data.content ?? "").trim()) await 记重复标记(tx, input.id);
        await 记首次有效(tx, input.id, 改前.content, data.content, now);
        await 跟着改待办(input.customerId, 改前.ownerId, 改前, data, tx);
        改了 = 沟通改了哪些(改前, data);
        // 改项目沟通 顺带改下一步（低-6）：和这条沟通同一个事务（follow-perm 改沟通时顺带；前端调不到）
        await 改沟通的顺带(input.id)?.(tx);
      } else {
        const sourceText = input.sourceText?.trim().slice(0, SOURCE_TEXT_MAX);
        id = (await tx.followUp.create({ data: { ...data, ownerId: user.id, afterSale: 售后, source: sourceText ? { create: { text: sourceText } } : undefined } })).id;
        await 服务端零散口.记入站编号(tx, user.id, id); // 飞书消息写成的跟进：同一个事务里把编号记到入站行（挑客户写入 放了记号才动；平时什么都不做）
        await 记卡记号(tx, user.id, { 记录: id, 客户: input.customerId, ...(挂到 ? { 项目: 挂到 } : {}) }); // AI 卡只落一次（T-1361）
        // 二期（P-沟通-16 ③）：和自己上一条 24 小时内一字不差的记标记（放行能存，不拨钟、不重置额度）
        await 顺延?.落(tx, id); await 记重复标记(tx, id);
        if (会带待办(data) && data.status !== "已完成") 待办id = (await tx.task.create({ data: { title: 待办标题(data), dueAt: data.dueAt!, dueOn: data.dueOn, dueHasTime: data.dueHasTime, customerId: input.customerId, ownerId: user.id } })).id;
      }
      // 企业版改沟通（11-19）：留痕写「改了沟通」和改了哪几格；一格没变（点了保存没改）不留，免得列表上标「已修改」
      if (!(input.id && 有规矩("客户") && !改了.length)) audits.push({ user, action: input.id ? "update" : "create", entity: "FollowUp", entityId: id,
        summary: input.id && 有规矩("客户")
          ? `改了沟通：${全称或显名(customer)}的一条${"method" in data && data.method ? data.method : 类型名(data.type)}（${dayjs(data.occurredAt).format("YYYY-MM-DD")}），改了${改了.join("、")}${本人窗口内 ? "（记录人本人提交后 30 分钟内修改）" : ""}`
          : `${input.id ? "修改" : "记了"}${全称或显名(customer)}的一条${"method" in data && data.method ? data.method : 类型名(data.type)}跟进（${dayjs(data.occurredAt).format("YYYY-MM-DD")}）${顺延?.尾 ?? ""}`,
        detail: { 客户: 全称或显名(customer), 类型: "method" in data && data.method ? data.method : 类型名(data.type), 状态: data.status, 内容: data.content.slice(0, 120), ...(input.id && 有规矩("客户") ? { 改了, ...(本人窗口内 ? { 本人限时改: true } : {}) } : {}) } });
      const 挂不上 = 挂到 ? await 挂项目(user, id, input.customerId, 挂到, tx, 挂时组织, 售后) : null;
      if (挂不上) throw new 挂不上项目(挂不上);
      // F-072：新记的沟通挂上项目 = 项目有了进展，提醒 30 天内点评过它的人（改已有沟通不算）
      if (挂到 && !input.id) await 点评后有进展(tx, { projectId: 挂到, 谁: user.id, 事件: { 种: "跟进" } });
      // 售后回访顺手排的计划 = 下次回访：主题带「售后回访 · 项目名」，记下给哪个交付结清项目排的（完成计划时默认挂回它，11-25 第十节第 15 条）
      const 回访项目名 = 售后 && 挂到 && extra?.plan ? (await 看全部(() => tx.project.findUnique({ where: { id: 挂到! }, select: { name: true } })))?.name ?? "" : null;
      const 带项目 = 挂到 && !售后 ? 挂到 : null;
      for (const item of extra?.tasks ?? []) {
        const 时间 = parseScheduleDate(item.dueAt)!;
        const task = await tx.task.create({ data: { title: item.title.trim(), dueAt: 时间.at, dueOn: 时间.on, dueHasTime: 时间.hasTime, customerId: input.customerId, ownerId: user.id, tagProjectId: 带项目 } });
        audits.push({ user, action: "create", entity: "Task", entityId: task.id, summary: `给${全称或显名(customer)}加了待办「${task.title}」` });
      }
      if (extra?.plan) {
        const 时间 = parseScheduleDate(extra.plan.plannedAt)!;
        const 头 = 回访项目名 != null ? 售后回访主题(回访项目名) : null;
        const 主题 = extra.plan.subject.trim();
        const subject = !头 || 主题.startsWith(头) ? 主题 : `${头} · ${主题}`;
        const next = await tx.followPlan.create({ data: { subject, plannedAt: 时间.at!, plannedOn: 时间.on, plannedHasTime: 时间.hasTime, method: extra.plan.method, customerId: input.customerId, ownerId: user.id, afterSaleProjectId: 头 ? 挂到 : null, tagProjectId: 带项目 } });
        下次计划id = next.id;
        audits.push({ user, action: "create", entity: "FollowPlan", entityId: next.id, summary: `给${全称或显名(customer)}排了跟进计划（${dayjs(next.plannedAt).format("YYYY-MM-DD")} ${next.method}·${next.subject}）` });
      }
      if (plan && !plan.done) {
        完成计划id = plan.id;
        await tx.followPlan.update({ where: { id: plan.id }, data: { done: true, doneAt: new Date(), ...推进版本(plan.updatedAt.toISOString()) } });
        audits.push({ user, action: "update", entity: "FollowPlan", entityId: plan.id, summary: `完成跟进计划「${plan.subject}」（${全称或显名(customer)}）` });
      }
      // 最近跟进不算同号再次录入的系统留痕（same-number-mark.ts）：那是别人又录了这个号，不替负责人续
      const latest = await tx.followUp.findFirst({ where: { customerId: input.customerId, occurredAt: { lte: new Date() }, ...不是同号留痕 }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
      // 同事的客户：最近跟进时间是派生列、本来就不同步（各台回放时重算），裸 SQL 只改本机，不动 updatedAt、不推一条改客户
      // 照回放时的重算（lib/sync/local.ts 重算派生）写，多滤软删和同号留痕；日期在库里怎么存不用这里管
      if (同事的) {
        await tx.$executeRawUnsafe(`UPDATE "Customer" SET lastFollowAt = (SELECT MAX(occurredAt) FROM "FollowUp" WHERE customerId = ? AND "deletedAt" IS NULL AND ${不是同号留痕SQL()}) WHERE id = ?`, input.customerId, input.customerId);
        await 清历史隐藏标记(tx, input.customerId);
      } else {
        await tx.customer.update({ where: { id: input.customerId }, data: { lastFollowAt: latest?.occurredAt ?? null } });
        await 清历史隐藏标记(tx, input.customerId); // 补填旧日期的跟进 lastFollowAt 不变大，标记不会自己失效
      }
      await 号.记(tx, id); return { ok: true as const, id, 待办id, 下次计划id, 完成计划id, audits };
    })).catch((e: unknown) => {
      if (e instanceof 挂不上项目) return { ok: false as const, error: e.message };
      return 号.再认().then((上) => { if (上) return { ok: false as const, error: "" }; throw e; });
    });
    if (!result.ok) return (await 号.再认()) ?? result;
    for (const audit of result.audits) await recordAudit(audit);
    刷新待办(input.customerId); await 记表单结果(result, input);
    // 客户最近跟进往后推了 = 名下项目的回收时钟续了：「再不跟进」的提醒跟着勾掉（11-03 B3-1）。按推进前的节点找提醒，放在自动推进前面
    // 售后回访不续在推项目的回收钟（E-318，回收起点不认它：lib/project/db.ts 回收认的最近跟进们），兄弟项目的提醒也不勾
    if (!售后) await 客户跟进后勾掉将回收提醒(input.customerId, now);
    // ⑤ 记录人本人 30 分钟内改（管理改自己记的也算）：不重跑「必填齐自动推进」（推进门槛按当时记的算）；管理改别人记的照旧
    // 推了哪几个回给前端说一句（记沟通推了节点不能悄悄推，11-20）
    /*
      组员记沟通不触发自动推进（P-沟通-05；项目页 记项目沟通 的 组员记 同一条，11-20 审查）：组员来记（客户对我只读）这一条不跑 客户存了推项目。
      客户我看得到时，推哪几个按项目逐个判（客户项目按必填推进 只推我能改节点的，11-20 复审）：同事负责、我只是组员的不推，
      挂到的是同事的项目也照推我自己名下齐了的；销售管理改下属记的沟通也不推下属的项目（C2）
    */
    // 售后回访不跑（11-25 口径 5：项目仍是交付结清、不重开；这条和在推项目无关，不顺手推它们）
    if (result.完成计划id) await 计划办结([result.完成计划id]);
    const 自动推进 = 本人窗口内 || 组员来记 || 售后 ? [] : await 客户存了推项目(user, input.customerId, { 沟通: result.id, 直写: input.直写 === true });
    // 客户三态：新建 / 改了一条沟通，马上重算这位的钟（不等夜扫；关着不查库，出错不影响保存）
    await 存沟通后重算三态(input.customerId);
    // 新记的这条不算有效沟通，回原因给前端一句轻提示（不拦）：挂的线索正在超时未跟进计时的，不看三态开关、说计时不会停（E-259）；
    // 不然按客户三态（C12，三态关着不查库）。两句只出一句，超时那句为准
    const 超时短沟通 = !input.id ? await 超时短沟通提示(result.id, new Date(), 规整附件摘要(input.附件摘要)) : null;
    const 短沟通 = !input.id && !超时短沟通 ? await 短沟通提示(result.id, 规整附件摘要(input.附件摘要)).catch(() => null) : null;
    return 号.交回({ ok: true as const, id: result.id, ...顺延?.回(), ...(超时短沟通 ? { 超时短沟通 } : {}), ...(短沟通 ? { 短沟通 } : {}), ...(!input.id ? await AI复核中带(result.id) : {}), ...(result.待办id ? { 待办id: result.待办id } : {}), ...(result.下次计划id ? { 下次计划id: result.下次计划id } : {}), ...(领取了 ? { 领取了: true as const } : {}), ...(自动推进.length ? { 自动推进 } : {}), ...(挂到 && !input.id && !售后 ? { 挂到 } : {}) });
  } catch (e) { return 不在了(e); }
}

/**
 * 记沟通那几处（完成计划小框、首页 AI 记沟通卡）问：这位客户我能挂沟通的在推项目、我能不能新建项目；顺带无意义沟通的判定须知（F-052）。
 * 不是企业版 项目们 = null（照旧不挂项目）
 */
export async function 沟通可选项目(customerId: string, 计划id?: string | null): Promise<{
  ok: true; 项目们: 可记项目[] | null; 能建项目: boolean; 判定?: 沟通判定须知; /** 名下有项目、只是都在公海 / 都结束了时那一句（T-0849，X³ 记沟通卡用）；没有 = 照旧「还没有项目」 */ 没项目话?: string;
  /** 售后回访（11-25）：我能记售后回访的交付结清项目，另列一组（客户在公海时为空）；选了它保存带 售后回访: true。不自动挂 */
  售后?: 可记项目[];
  /**
   * 给了 计划id（完成跟进计划小框）：这条计划是售后回访排的（afterSaleProjectId）时那个项目——还在 售后 里 = 默认选中它、带标记；
   * 计划带着项目但已核不过（项目已不是交付结清 / 删了 / 客户进了公海 / 我记不了）= 售后计划失效，框里退回普通选法、提示一句；没带 = 都不给
   */
  计划售后项目?: string; 售后计划失效?: true;
} | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要记哪位客户？" };
    if (!有规矩("客户")) return { ok: true, 项目们: null, 能建项目: false };
    if (await 别线公海只读(me, customerId)) return { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    const 计划 = typeof 计划id === "string" && 计划id
      ? prisma.followPlan.findFirst({ where: { id: 计划id, customerId }, select: { afterSaleProjectId: true } })
      : Promise.resolve(null);
    const [们, 判定, 那条计划] = await Promise.all([可记沟通项目们(me, customerId), 读沟通判定须知(), 计划]);
    const 计划项目 = 那条计划?.afterSaleProjectId ?? null; const 计划还能记 = !!计划项目 && 们.售后.some((x) => x.id === 计划项目);
    const 能建项目 = 能给客户建项目(me, await 权限组织(), (await 同事的客户(defaultClient, customerId)) && !(await 教练可建项目(defaultClient, customerId))); const 没项目话 = await 记沟通卡没项目话(me, customerId, 们, 能建项目);
    // 判定（F-052）：无意义沟通开关和占位词表，框里那一行提示用（首页 AI 卡不另调动作）
    return 按客户打过码({
      ok: true as const, 项目们: 们.可记, 能建项目, 判定, 售后: 们.售后, ...(没项目话 ? { 没项目话 } : {}),
      ...(计划还能记 ? { 计划售后项目: 计划项目! } : 计划项目 ? { 售后计划失效: true as const } : {}),
    }, customerId);
  } catch (e) { return 不在了(e); }
}

/**
 * 客户页记沟通的框打开时问一次（E-843 状态条与固化逐字一致）：同客户「上一条」沟通的内容，口径和保存时服务端 记重复标记 完全一致
 * （同一个找法：按写入时间、新口径不限作者、跳过任务 / 提醒 / 同号留痕 / 已删）。框里本地比一字不差，说出和固化同一句「和同客户上一条一字不差（复制），不算」。
 * 权限：客户我看得到才给（查客户走限定层，看不到 = 说不在了）；没有可比的一条（没有上一条、老口径下超 24 小时）= null
 */
export async function 读同客户上一条(customerId: string, 内容: string): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (await 别线公海只读(me, customerId)) return { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    return await 读客户复制上一条(me, customerId, 内容);
  } catch (e) { return 不在了(e); }
}

export async function deleteFollowUp(id: string, customerId: string) {
  try {
    const me = await requireUser();
    // 删之前先取内容：审计要记类型和内容。删了不给本人撤回（11-09 删 restoreFollowUp），要找回只能总管理去回收站恢复
    const 待删 = await prisma.followUp.findUnique({ where: { id } });
    if (!待删) return { ok: false as const, error: "这条跟进已经不在了，刷新看看" };
    // 后面重算最近跟进、撤待办、审计都按库里这条的客户，不信传来的（审核 11-18 权限 P2-7）
    customerId = 待删.customerId;
    // 企业版：系统管理员或身为负责人的管理能删沟通（软删进回收站，M-权限-09 原口径 11-09，销售负责人本人也删不了）。本人刚记的不再例外（P-沟通-01），只有 AI 卡片撤销那一条放行
    if (!(在卡片撤销里(id) && 卡片刚记的能撤(me, 待删)) && !(await 能删沟通(me, { customerId: 待删.customerId, id }))) return { ok: false as const, error: 不能删沟通话 };
    // 企业版（P9）：只记 deletedAt，进回收站；顺带的待办照旧删（回收站恢复时按跟进补回来）
    // 项目的下一步确实是这条带出来的、之后没人改过：同一个事务里一并清空（T-0788）
    const 清了项目 = 软删开着() ? await 查完再写(async (tx) => {
      const 带走 = await 删沟通带走下一步(tx, me, 待删); // 先判再删：删了以后挂项目那一行就读不到了
      await tx.followUp.update({ where: { id }, data: { deletedAt: new Date() } });
      return 带走;
    }) : (await prisma.followUp.delete({ where: { id } }), null);
    await 跟着改待办(customerId, 待删.ownerId, 待删, null);
    await recordAudit({
      user: me, action: "delete", entity: "FollowUp", entityId: id,
      summary: `删除${await 客户名(customerId)}的一条${类型名(待删?.type ?? "")}跟进（${待删 ? dayjs(待删.occurredAt).format("YYYY-MM-DD") : ""}）`,
      detail: { 类型: 类型名(待删?.type ?? ""), 内容: 待删?.content?.slice(0, 200) ?? null },
    });
  
    // 重算最近跟进：读和写放进同一个事务（代码体检 C10）。原来分两步，读完那一刻同事刚记了一条新的，这里会把旧值写回去
    await 查完再写(async (tx) => {
      const latest = await tx.followUp.findFirst({
        where: { customerId, occurredAt: { lte: new Date() }, ...不是同号留痕 },
        orderBy: { occurredAt: "desc" },
        select: { occurredAt: true },
      });
      await tx.customer.update({
        where: { id: customerId },
        data: { lastFollowAt: latest?.occurredAt ?? null },
      });
      await 清历史隐藏标记(tx, customerId);
    });
    await 存沟通后重算三态(customerId);
  
    revalidatePath(`/customers/${customerId}`);
    if (清了项目) for (const 页 of ["/projects", `/projects/${清了项目}`, "/follow-ups/plans", "/dashboard"]) revalidatePath(页);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}


/* ---------------- 待办任务 ---------------- */

/**
 * 企业版待办、计划谁能动（11-02）：跟着客户的负责人走（lib/enterprise/follow-perm 客户事项挡）。
 * 改已有的按库里那条的客户认，不信传来的；也不许借编辑把它挪到别的客户名下。不是企业版 null
 */
async function 事项挡(me: Awaited<ReturnType<typeof requireUser>>, 传的客户: string | null, 哪种: "task" | "plan" | null = null, id?: string): Promise<string | null> {
  if (!有规矩("客户")) return null;
  let 客户 = 传的客户;
  if (哪种 && id) {
    const 原 = 哪种 === "task"
      ? await defaultClient.task.findUnique({ where: { id }, select: { customerId: true } })
      : await defaultClient.followPlan.findUnique({ where: { id }, select: { customerId: true } });
    if (原) {
      if (传的客户 && 原.customerId !== 传的客户) return "不能把它挪到别的客户名下";
      客户 = 原.customerId;
    }
  }
  return 客户事项挡(me, 客户);
}

export async function saveTask(input: {
  id?: string;
  customerId: string;
  title: string;
  dueAt?: string | null;
  dueHasTime?: boolean;
  /** 编辑框打开那一刻的 updatedAt，版本闸门（同 FollowUpInput.版本，J-105） */
  版本?: string | null; 提交号?: string;
  /** T-1360：选填的项目；不传 = 不动。项目带的 = 程序顺带的，对不上就空着 */
  tagProjectId?: string | null; 项目带的?: boolean;
}) {
  try {
    const user = await requireUser();
    const 挡 = (await 事项挡(user, input.customerId, input.id ? "task" : null, input.id)) ?? (input.id ? await 同事名下事项挡按id(user, "task", input.id) : null);
    if (挡) return { ok: false as const, error: 挡 };
  // 名字只有空格不收（第二轮 r2-data：原来存出一条没有名字的）
  if (!hasVisibleText(input.title)) return { ok: false as const, error: "请填写待办内容" };
    if (input.dueAt != null && !parseDateInput(input.dueAt)) return { ok: false as const, error: "截止时间格式不正确" };
    const 原时间 = input.id ? await prisma.task.findUnique({ where: { id: input.id }, select: { dueAt: true, dueOn: true, dueHasTime: true, customerId: true, tagProjectId: true } }) : null;
    const 项目 = await 定项目(user, input.customerId, input.tagProjectId, 原时间, input.项目带的);
    if (!项目.ok) return 项目;
    const 时间 = parseScheduleDate(input.dueAt, 原时间 ? { at: 原时间.dueAt, on: 原时间.dueOn, hasTime: 原时间.dueHasTime } : undefined, input.dueHasTime);
    if (!时间) return { ok: false as const, error: "截止日期或钟点选择不正确" };
    const data = {
      title: input.title.trim(),
      dueAt: 时间.at, dueOn: 时间.on, dueHasTime: 时间.hasTime,
      customerId: input.customerId,
      tagProjectId: 项目.值,
    };
    // 同跟进记录：编辑别人的待办不该把负责人改成自己
    const 姓名 = await 客户名(input.customerId);
    if (input.id) {
      // 版本闸门（J-105）。0 行：要么这条删了，要么打开之后又变过了——分开说
      const 写了 = await prisma.task.updateMany({ where: { id: input.id, ...版本条件(input.版本) }, data: { ...data, ...推进版本(input.版本) } });
      if (写了.count === 0) {
        const 还在 = await prisma.task.findUnique({ where: { id: input.id }, select: { id: true } });
        return { ok: false as const, error: 还在 ? 版本冲突 : "这条待办已经不在了（可能在别处删了），刷新看看" };
      }
      await recordAudit({ user, action: "update", entity: "Task", entityId: input.id, summary: `修改${姓名}的待办「${data.title}」`, detail: data });
    } else {
      const t = await 建一次(user.id, input.提交号, { 哪条: "待办", ...data }, (db) => db.task.create({ data: { ...data, ownerId: user.id } })); if (!t.ok) return t;
      if (!t.已有) await recordAudit({ user, action: "create", entity: "Task", entityId: t.id, summary: `给${姓名}加了待办「${data.title}」`, detail: data });
    }
  
    刷新待办(input.customerId);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/** 只给「勾完成 / 取消完成」用：自己名下的放行（见 本人勾完成挡）。别的动作走 事项挡。不是企业版 null */
async function 勾完成挡(me: Awaited<ReturnType<typeof requireUser>>, 哪种: "task" | "plan", id: string): Promise<string | null> {
  if (!有规矩("客户")) return null;
  const 原 = 哪种 === "task"
    ? await defaultClient.task.findUnique({ where: { id }, select: { customerId: true, ownerId: true } })
    : await defaultClient.followPlan.findUnique({ where: { id }, select: { customerId: true, ownerId: true } });
  return 本人勾完成挡(me, 原?.customerId, 原?.ownerId);
}

export async function toggleTask(id: string, done: boolean) {
  try {
    const me = await requireUser();
    // 空编号会改到全部待办（updateMany 丢掉 undefined 条件），同 completePlan（T-0979）
    if (typeof id !== "string" || !id) return { ok: false as const, error: "没找到这条待办" };
    const 挡 = await 勾完成挡(me, "task", id);
    if (挡) return { ok: false as const, error: 挡 };
    // 同状态重复提交（慢时点了两下）不重写首次完成时间、不再记操作记录，同 completePlan
    const 变 = await prisma.task.updateMany({ where: { id, done: !done }, data: { done, doneAt: done ? new Date() : null } });
    // 一条没改到：状态本来就是这样，或改不了、不在了——空写一次，后两种照原样报
    const t = 变.count ? await prisma.task.findUniqueOrThrow({ where: { id } }) : await prisma.task.update({ where: { id }, data: {} });
    if (变.count) await recordAudit({
      user: me, action: "update", entity: "Task", entityId: id,
      summary: `待办「${t.title}」标记为${done ? "已完成" : "未完成"}`,
    });
    刷新待办(t.customerId);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

export async function deleteTask(id: string) {
  try {
    const me = await requireUser();
    const 挡 = (await 事项挡(me, null, "task", id)) ?? (await 同事名下事项挡按id(me, "task", id));
    if (挡) return { ok: false as const, error: 挡 };
    const t = await prisma.task.delete({ where: { id } });
    await recordAudit({
      user: me, action: "delete", entity: "Task", entityId: id,
      summary: `删除${await 客户名(t.customerId)}的待办「${t.title}」`,
      detail: { 标题: t.title, 截止: t.dueAt ? dayjs(t.dueAt).format("YYYY-MM-DD") : null, 已完成: t.done },
    });
    刷新待办(t.customerId);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/* ---------------- 下次跟进计划 ---------------- */

export async function savePlan(input: {
  id?: string;
  customerId: string;
  subject: string;
  plannedAt: string;
  plannedHasTime?: boolean;
  method: string;
  /** 编辑框打开那一刻的 updatedAt，版本闸门（同 FollowUpInput.版本，J-105） */
  版本?: string | null; 提交号?: string;
  /** T-1360：选填的项目；不传 = 不动。项目带的 = 程序顺带的，对不上就空着 */
  tagProjectId?: string | null; 项目带的?: boolean;
}) {
  try {
    const user = await requireUser();
    const 挡 = (await 事项挡(user, input.customerId, input.id ? "plan" : null, input.id)) ?? (input.id ? (await 同事名下事项挡按id(user, "plan", input.id)) ?? (await 同事项目计划挡(user, input.id)) : null);
    if (挡) return { ok: false as const, error: 挡 };
  // 名字只有空格不收（第二轮 r2-data：原来存出一条没有名字的）
  if (!hasVisibleText(input.subject)) return { ok: false as const, error: "请填写跟进主题" };
    if (!parseDateInput(input.plannedAt)) return { ok: false as const, error: "计划时间格式不正确" };
    const 原时间 = input.id ? await prisma.followPlan.findUnique({ where: { id: input.id }, select: { plannedAt: true, plannedOn: true, plannedHasTime: true, customerId: true, tagProjectId: true } }) : null;
    const 项目 = await 定项目(user, input.customerId, input.tagProjectId, 原时间, input.项目带的);
    if (!项目.ok) return 项目;
    const 时间 = parseScheduleDate(input.plannedAt, 原时间 ? { at: 原时间.plannedAt, on: 原时间.plannedOn, hasTime: 原时间.plannedHasTime } : undefined, input.plannedHasTime);
    if (!时间) return { ok: false as const, error: "计划日期或钟点选择不正确" };
    const data = {
      subject: input.subject.trim(),
      plannedAt: 时间.at!, plannedOn: 时间.on, plannedHasTime: 时间.hasTime,
      method: input.method,
      customerId: input.customerId,
      tagProjectId: 项目.值,
    };
    const 姓名 = await 客户名(input.customerId);
    const 说 = `${dayjs(data.plannedAt).format("YYYY-MM-DD")} ${data.method}·${data.subject}`;
    /*
      不带 id 永远是**另加一条**，不会顶掉这位已有的计划（一位客户可以同时欠着几条，
      记录页只摆最早那条）。计划页上就地新建时，框里照这个口径说「这条另加，不替换它」
    */
    let id = input.id ?? "";
    if (input.id) {
      // 版本闸门（J-105）。0 行：要么这条删了，要么打开之后又变过了（包括在别处点了「完成」）——分开说
      const 写了 = await prisma.followPlan.updateMany({ where: { id: input.id, ...版本条件(input.版本) }, data: { ...data, ...推进版本(input.版本) } });
      if (写了.count === 0) {
        const 还在 = await prisma.followPlan.findUnique({ where: { id: input.id }, select: { id: true } });
        return { ok: false as const, error: 还在 ? 版本冲突 : "这条计划已经不在了（可能在别处删了），刷新看看" };
      }
      await recordAudit({ user, action: "update", entity: "FollowPlan", entityId: input.id, summary: `修改${姓名}的跟进计划（${说}）`, detail: data });
      if (原时间 && 计划日期变了(原时间, { on: 时间.on, at: 时间.at! })) {
        await 计划办结([input.id]);
        await 计划恢复([input.id]); // 改回提醒过的那天 = 撤回改期
      }
    } else {
      const pl = await 建一次(user.id, input.提交号, { 哪条: "计划", ...data }, (db) => db === (prisma as unknown) ? 带卡记号(user.id, (tx) => tx.followPlan.create({ data: { ...data, ownerId: user.id } }), (行) => ({ 记录: 行.id, 客户: input.customerId, 种类: "计划" })) : db.followPlan.create({ data: { ...data, ownerId: user.id } })); if (!pl.ok) return pl;
      id = pl.id;
      if (!pl.已有) await recordAudit({ user, action: "create", entity: "FollowPlan", entityId: pl.id, summary: `给${姓名}排了跟进计划（${说}）`, detail: data });
    }
  
    revalidatePath(`/customers/${input.customerId}`);
    revalidatePath("/follow-ups/plans");
    // 带回 id：计划页新建完要把那一行点亮（和 saveFollowUp 一样）
    return { ok: true as const, id };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 删一条计划（2026-10-02 排查 3-4）。原来计划在哪儿都删不掉：排错了、客户说不用了，只能一直挂在逾期里，
 * 每天早报还数它。和删待办同一个口径：就地确认、留痕。
 */
export async function deletePlan(id: string) {
  try {
    const me = await requireUser();
    const p = await prisma.followPlan.findUnique({ where: { id } });
    if (!p) return { ok: false as const, error: "这条计划已经不在了，刷新看看" };
    const 挡 = (await 事项挡(me, p.customerId)) ?? (await 同事名下事项挡按id(me, "plan", id)) ?? (await 同事项目计划挡(me, id));
    if (挡) return { ok: false as const, error: 挡 };
    await prisma.followPlan.delete({ where: { id } });
    await 计划办结([id]);
    await recordAudit({
      user: me, action: "delete", entity: "FollowPlan", entityId: id,
      summary: `删除${await 客户名(p.customerId)}的跟进计划「${p.subject}」`,
      detail: { 主题: p.subject, 时间: dayjs(p.plannedAt).format("YYYY-MM-DD HH:mm"), 方式: p.method, 已完成: p.done },
    });
    revalidatePath(`/customers/${p.customerId}`);
    revalidatePath("/follow-ups/plans");
    revalidatePath("/dashboard");
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/** 完成一条计划。`完成 = false` 是撤销（审查 M10）：提示条里那个「撤销」走这里，改回未完成 */
export async function completePlan(id: string, 完成 = true) {
  try {
    const me = await requireUser();
    if (typeof id !== "string" || !id) return { ok: false as const, error: "没找到这条跟进计划" }; // 空编号会改到全部计划（T-0979）
    const 挡 = (await 勾完成挡(me, "plan", id)) ?? (await 同事项目计划挡(me, id));
    if (挡) return { ok: false as const, error: 挡 };
    // 同状态重复提交不重写首次完成时间。撤销时清空，再完成才记录新时刻。
    const 变 = await prisma.followPlan.updateMany({ where: { id, done: !完成 }, data: { done: 完成, doneAt: 完成 ? new Date() : null } });
    const p = await prisma.followPlan.findUniqueOrThrow({ where: { id } });
    if (变.count) await (完成 ? 计划办结([id]) : 计划恢复([id]));
    if (变.count) await recordAudit({
      user: me, action: "update", entity: "FollowPlan", entityId: id,
      summary: 完成
        // 看全部：计划主人可能已经看不到这位客户了（市场分给销售后），审计还要写客户名
        ? `完成跟进计划「${p.subject}」（${await 看全部(() => 客户名(p.customerId))}）`
        : `撤销完成跟进计划「${p.subject}」（${await 看全部(() => 客户名(p.customerId))}）`,
    });
    revalidatePath(`/customers/${p.customerId}`);
    revalidatePath("/follow-ups/plans");
    revalidatePath("/dashboard");
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 撤销完成小框里的「保存并完成」（2026-10-17 PR26 手测：点错了只能去时间线删跟进、计划页删计划）。
 * 和「跳过，直接完成」的撤销同一个意思——回到点之前：删掉刚记的那笔、删掉刚排的下一条、原计划改回待办。
 * 一个事务，三条都只认这位客户名下的。下一条要是已经被做完了（人已经在用它），不删它
 */
export async function 撤销记一笔(input: { customerId: string; 跟进id: string; 计划id: string; 下次计划id?: string | null }) {
  try {
    const user = await requireUser();
    /*
      企业版（11-18 审核 P0-3）：原来只有「跟进存在」时才核本人 10 分钟，传个不存在的跟进 id 就整段跳过，
      再真删这位客户任一条没完成的计划。现在：这位客户我得能改（同 deletePlan 的 事项挡：负责人本人、系统管理员、
      这位客户下在推项目的负责人；公海里的不行），跟进必须是这位客户名下、本人刚记的（卡片刚记的能撤）。
      删下一条计划和 deletePlan 同一道挡；计划没有回收站（FollowPlan 不软删，deletePlan 也是真删），照旧删掉
    */
    if (有规矩("客户")) {
      const 挡 = (await 事项挡(user, input.customerId)) ?? (await 同事名下事项挡按id(user, "plan", input.计划id)) ?? (await 同事项目计划挡(user, input.计划id));
      if (挡) return { ok: false as const, error: 挡 };
    }
    const result = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.findUnique({ where: { id: input.customerId }, select: 显名列 });
      if (!customer) return { ok: false as const, error: "这位客户已经不在了，撤不回来" };
      const 计划 = await tx.followPlan.findFirst({ where: { id: input.计划id, customerId: input.customerId }, select: { id: true, subject: true } });
      if (!计划) return { ok: false as const, error: "这条计划已经不在了，刷新看看" };
      const audits: Parameters<typeof recordAudit>[0][] = [];
      const 跟进 = await tx.followUp.findFirst({ where: { id: input.跟进id, customerId: input.customerId }, select: { id: true, type: true, occurredAt: true, ownerId: true, createdAt: true } });
      // 企业版：只撤自己 10 分钟内刚记的那笔，别人的、早先的去时间线（删只给总管理）。
      // 跟进找不到（不在这位客户名下、已经删了、乱填的 id）也不撤：不然这一步整个跳过，后面照删计划（11-18 审核 P0-3）
      if (有规矩("客户") && (!跟进 || !卡片刚记的能撤(user, 跟进))) return { ok: false as const, error: 卡片撤销过时话 };
      if (跟进) {
        // 11-01 卡点 B13：这条沟通上发过卡点的，卡点脱开照旧留着；老库脱不开就不撤
        if ((await 卡点脱离沟通(tx, [跟进.id])).size) return { ok: false as const, error: "这条跟进上已经发过卡点，撤不回来了，去时间线上删" };
        await tx.followUp.delete({ where: { id: 跟进.id } }); await 标没主的沟通录音(tx);
        audits.push({ user, action: "delete", entity: "FollowUp", entityId: 跟进.id, summary: `撤销：删掉${全称或显名(customer)}刚记的一条${类型名(跟进.type)}跟进（${dayjs(跟进.occurredAt).format("YYYY-MM-DD")}）` });
      }
      const 下次 = input.下次计划id ? await tx.followPlan.findFirst({ where: { id: input.下次计划id, customerId: input.customerId, done: false, ownerId: user.id }, select: { id: true, subject: true } }) : null;
      if (下次) {
        await tx.followPlan.delete({ where: { id: 下次.id } });
        audits.push({ user, action: "delete", entity: "FollowPlan", entityId: 下次.id, summary: `撤销：删掉给${全称或显名(customer)}刚排的跟进计划「${下次.subject}」` });
      }
      await tx.followPlan.updateMany({ where: { id: 计划.id, done: true }, data: { done: false, doneAt: null } });
      audits.push({ user, action: "update", entity: "FollowPlan", entityId: 计划.id, summary: `撤销完成跟进计划「${计划.subject}」（${全称或显名(customer)}）` });
      const latest = await tx.followUp.findFirst({ where: { customerId: input.customerId, occurredAt: { lte: new Date() }, ...不是同号留痕 }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
      await tx.customer.update({ where: { id: input.customerId }, data: { lastFollowAt: latest?.occurredAt ?? null } });
      await 清历史隐藏标记(tx, input.customerId);
      return { ok: true as const, audits };
    });
    if (!result.ok) return result;
    for (const audit of result.audits) await recordAudit(audit);
    await 存沟通后重算三态(input.customerId);
    revalidatePath(`/customers/${input.customerId}`);
    revalidatePath("/follow-ups/plans");
    revalidatePath("/dashboard");
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/* ---------------- 联系人 ---------------- */

function 刷新联系人(customerId?: string | null) {
  if (customerId) revalidatePath(`/customers/${customerId}`);
  revalidatePath("/contacts");
}

/**
 * 企业版号码查重（2026-10-29 P13 第 2 条）撞了：不保存，回 撞了 给表单摆成能点的链接。
 * 11-20 起号码全公司唯一（客户「号码必须是唯一值」，用户「去掉」）：原来的「照存」（确认是另一个人再交一次就不查）取消，
 * 撞了一律拦，交上来带着它也照样查
 */
/**
 * 联系人号码失焦先查（dt.contact，企业版）：填完一个号就看撞没撞，不等到点保存。只读、不写库；
 * 号码不合规的不在这里说（保存时照旧说），查不了也不挡——保存那一步还会再查一遍。
 * 除了 = 编辑时排除这位自己
 */
export async function 联系人号码先查(号码们: { kind: string; value: string }[], 除了?: string | null, 客户?: string | null): Promise<{ ok: true; 撞了: 撞到的联系人[]; 回收站?: { 类型: string; 值: string }; /** 没改过的老微信号去掉空格后撞了：先照原样留着，格旁提示 */ 老号撞?: string[] } | { ok: false; error: string }> {
  // 认人放在 try 外：没登录照常抛（按未登录处理），不被下面「号码没查成」那句盖住
  await requireUser();
  try {
    if (!有规矩("客户") || !Array.isArray(号码们)) return { ok: true, 撞了: [] };
    const 行们 = 号码们.filter((x) => x && typeof x.kind === "string" && typeof x.value === "string" && x.value.trim() && !x.value.includes("*")).slice(0, 20);
    if (!行们.length) return { ok: true, 撞了: [] };
    // 读原有号包 看全部：只负责项目的人看不到客户，带限定读回 null，原有号会被当新号误报回收站（受限详情保存那边用 看全部 能存）；读到的只拿来排除，不回前端
    const 原 = 除了 ? await 看全部(() => prisma.contact.findUnique({ where: { id: 除了 }, select: { phone: true, email: true, wechat: true, contactMethods: { select: { kind: true, value: true, numberKey: true } } } })) : null;
    const 老微信 = 原 ? (原.contactMethods.length ? 原.contactMethods : 联系人号码们(原, [])).filter((x) => x.kind === "wechat") : [];
    const 验 = await 验联系人号码们(行们, [], 老微信);
    if (!验.ok) return { ok: true, 撞了: [] };
    const 全 = await 老号撞了留原样(验.行们, 除了 ?? undefined, 客户 ?? undefined), 号行 = 全.filter((x) => !x.留原样);
    const 老号撞 = 全.flatMap((x) => (x.留原样 ? [x.value.trim()] : []));
    const 撞了 = 号行.length ? 遮清过的(await 联系人查重(defaultClient, 号行, await 读的我(defaultClient), 除了 ?? undefined, 客户 ?? undefined), 号行) : [];
    if (撞了.length) return { ok: true, 撞了, 老号撞 };
    /*
      在用的没撞、回收站里撞了（11-20 3703 实操）：失焦就说、给捞回，同建档向导（原来要点保存才拦）。
      同 saveContact：编辑时这位原来就有的号不算（原来就记着的号不因回收站里有而叫人捞）
    */
    const 新的 = 原 ? 新出现的号(号行, 原, (kind, v) => (v ? (kind === "phone" ? 号键(v) : v.trim().toLowerCase()) : "")) : 号行;
    const 回收站 = 新的.length ? await 联系人回收站撞(prisma, 新的) : null;
    return { ok: true, 撞了, 老号撞, ...(回收站 ? { 回收站: 遮清过的回收站(回收站, 新的) } : {}) };
  } catch {
    return { ok: false, error: "号码没查成，保存时会再查一遍" };
  }
}

export async function saveContact(input: 联系人字段 & { id?: string; customerId: string; isPrimary: boolean; 版本?: string | null; 企业?: 企业联系人资料 | null }) {
  try {
    const me = await requireUser();
    const 是企业版 = 有规矩("客户");
  // 名字只有空格不收（第二轮 r2-data：原来存出一条没有名字的）；企业版 11-17 起姓名和联系方式至少一项（联系人姓名问题）
  const 名问题 = 联系人姓名问题(是企业版, input.name, [...(input.企业?.号码们 ?? []).map((r) => r?.value), input.phone, input.email, input.wechat]);
  if (名问题) return { ok: false as const, error: 名问题 };
    const 原 = input.id
      ? await prisma.contact.findUnique({
          where: { id: input.id },
          select: { name: true, position: true, phone: true, email: true, wechat: true, customerId: true, isPrimary: true, contactMethods: { select: { kind: true, value: true, numberKey: true } } },
        })
      : null;
    if (input.id && !原) return { ok: false as const, error: "这位联系人已经不在这儿了，刷新看看" };
    if (原) input = { ...input, name: 名字打码还原(input.name, 原.name) };
    /*
      企业版：挂的那位客户（编辑看主客户）要看得到、且不是只读的（项目组员、虚线上级、市场相关）。
      原来新建一路不判客户可见：随便拿一个看不到的客户 id 也建得进去（11-12 查实）。只负责项目的人另走受限详情的专门动作
    */
    if (是企业版) {
      const 挂的 = 原 ? 原.customerId : input.customerId;
      const 客 = typeof 挂的 === "string" && 挂的
        ? await prisma.customer.findUnique({ where: { id: 挂的 }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } })
        : null;
      if (!客) return { ok: false as const, error: "这位客户已经不在了（或你看不到），刷新看看" };
      if (await 只读客户(defaultClient, 客)) return { ok: false as const, error: await 只读话(defaultClient) };
      /*
        看得到、不只读还不够（11-18 审核 P0-1）：限定层的写范围是「自己 + 实线下属 + 公海」，销管能借它改下属客户的联系人，
        谁都能改公海客户的联系人。和 detachContact、待办计划同一道 客户事项挡（核心是 能改客户：负责人本人或系统管理员；
        另放这位客户下在推项目的负责人；公海里的先领）。AI 卡「改联系人」也转进这里
      */
      const 挡 = await 客户事项挡(me, 客.id);
      if (挡) return { ok: false as const, error: 挡 };
    }
    /*
      企业版联系人挂多位客户（2026-10-29 P13 第 1 条）：编辑不换主客户——从挂靠的那位客户页上编辑时，交上来的 customerId 是那一位，
      主客户和「主要联系人」照原样（主要联系人说的是主客户那边的）。换主客户走 换主客户（contact-link-actions.ts）
    */
    const 从挂靠编辑 = 是企业版 && !!原 && 原.customerId !== input.customerId;
    const 主客户 = 从挂靠编辑 && 原 ? 原.customerId : input.customerId;
    const 主要 = 从挂靠编辑 && 原 ? 原.isPrimary : input.isPrimary;
    // 企业版新几格和号码几行：事务外先验（号码类型要读字典）
    const 企 = 是企业版 && input.企业 ? 规整企业联系人(input.企业) : null;
    if (企 && !企.ok) return 企;
    /*
      打了码给人看的号（共享试用区、字段权限里电话「看不到」的角色）原样交回来：认回原号再验（同 联系人电话 的 认回打码号）。
      子表里还没有行的老联系人，号码几行是拿老三格拼的，电话也从联系人表认回
    */
    const 原号们 = [...(原?.contactMethods ?? []), ...(原?.phone ? [{ kind: "phone", value: 原.phone }] : []), ...(原?.wechat && !原.contactMethods.length ? [{ kind: "wechat", value: 原.wechat }] : [])];
    let 打码对不上 = false;
    const 用过 = new Map<string, number>();
    const 交的号们 = 是企业版 && input.企业 && Array.isArray(input.企业.号码们)
      ? input.企业.号码们.map((r) => {
          if (!(r && typeof r.value === "string" && r.value.includes("*"))) return r;
          const 认 = 认回其一(r.value, r.kind, 原号们, 用过);
          if ("不认" in 认) { 打码对不上 = true; return r; }
          return { ...r, value: 认.号 };
        })
      : null;
    if (打码对不上) return { ok: false as const, error: 打码号对不上话 };
    // 只验新加的、改过的行（11-17）：原来就有、一字没动的老号（导入进来的、改规矩之前存的）照原样留着，不挡改别的格
    const 号 = 交的号们 ? await 验联系人号码们(交的号们, 原?.contactMethods.map((x) => x.kind) ?? [], 原 ? (原.contactMethods.length ? 原.contactMethods : 联系人号码们(原, [])) : []) : null;
    if (号 && !号.ok) return 号;
    if (号) 号.行们 = await 老号撞了留原样(号.行们, input.id, 主客户);
    const 电话 = 号 ? ({ ok: true, phone: null } as const) : 联系人电话(input.phone, 原?.phone);
    if (!电话.ok) return 电话;
    /*
      全部联系方式查重（同类型 + 规整值，全公司联系人）：只查这次新出现的号——这位原来就有的不再查，
      不然老数据里本来就重的号，改个职位也存不下。
      没交号码几行、只交老三格的（联系人页原来的表单）也查：原来只查号码几行，从联系人页新增同一个号能挂到两位客户下（11-03 完成度 B7-1）
    */
    const 老键 = (kind: string, v: string | null | undefined) => (v ? (kind === "phone" ? 号键(v) : v.trim().toLowerCase()) : "");
    const 查的行们 = 号
      ? 号.行们
      : 是企业版
        ? ([["phone", 电话.phone], ["email", input.email], ["wechat", 规整(input, 原?.wechat).wechat]] as const)
            .map(([kind, v]) => ({ kind, value: (v ?? "").trim(), numberKey: 老键(kind, v), ...(kind === "wechat" && 原 ? 清过标([...原.contactMethods, ...联系人号码们(原, [])], v ?? "") : {}) }))
            .filter((x) => x.numberKey)
        : [];
    /** 这次新出现的号：事务里写之前再查一遍，两个人同时存同一个号只成一个 */
    const 新的 = 新出现的号(查的行们, 原, 老键);
    const 读我 = 新的.length ? await 读的我(defaultClient) : null;
    if (新的.length) {
      const 撞了 = 遮清过的(await 联系人查重(defaultClient, 新的, 读我, input.id, 主客户), 新的);
      if (撞了.length) {
        const 表 = await 号码种类表();
        return { ok: false as const, error: 联系人撞号话(撞了, (k) => 种类叫法(表, k), 主客户, !input.id), 撞了 };
      }
      // 在用的没撞、回收站里撞了（审核 11-18 新建入口 P2-6，P-删-08，同建档入口）：拦下给捞回
      const 回收站 = 是企业版 ? await 联系人回收站撞(prisma, 新的) : null;
      if (回收站) return { ok: false as const, error: 联系人回收站撞话, 回收站: 遮清过的回收站(回收站, 新的) };
    }
    const data = { ...规整(input, 原?.wechat), phone: 电话.phone, ...(企?.ok ? 企.data : {}), isPrimary: 主要, customerId: 主客户 };
    const 落库id = await prisma.$transaction(async (tx) => {
      // 编辑走版本闸门（排查 D3）：期间有人改过就一行不写
      if (input.id) {
        const 写了 = await tx.contact.updateMany({ where: { id: input.id, ...版本条件(input.版本) }, data });
        if (写了.count === 0) return null;
      }
      // 企业版记下谁建的（迁移 135）：受限客户详情里只负责项目的人只能改自己建的
      // 贡献人（P-挂靠-03）：首次录入的账号，只在新建时写，编辑不碰
      const savedId = input.id ?? (await tx.contact.create({ data: { ...data, createdById: me.id } })).id;
      if (是企业版) await 事务里再查(tx, 新的, 读我, savedId, 主客户); // 上面那句已经拿到写锁，撞了整笔回滚
      // 企业版：新建的联系人在主客户上记一行挂靠（客户页的联系人卡片、联系人页都按挂靠表 + 主客户列出来）
      if (!input.id && 是企业版) await tx.contactCustomer.create({ data: { contactId: savedId, customerId: 主客户 } });
      /*
        企业版交了号码几行：整组换掉，第一个手机 / 邮箱 / 微信写回联系人老三格（列表、查重、导出、老版本还读这三格）。
        老三格按号码几行算，表单上的 phone / email / wechat 这时不看
      */
      if (号) {
        const 三 = await 存联系人号码(tx, 主客户, savedId, 号.行们, 原?.phone);
        await tx.contact.update({ where: { id: savedId }, data: 三 });
        Object.assign(data, 三);
      }
      if (主要 && !从挂靠编辑) await 只留这一个关键(tx, 主客户, savedId);
      return savedId;
    });
    if (!落库id) return { ok: false as const, error: 版本冲突 };
    const 号码说 = 号 ? await (async () => {
      const 表 = await 号码种类表();
      return 号.行们.map((x) => `${种类叫法(表, x.kind)} ${x.value}`).join("；") || "（空）";
    })() : undefined;
    // E-628 四-3：编辑记改前 / 改后（号码、类型、职位都在里面），号码变了的另在客户上记一行资料修改，历史变更页看得到。
    // 改后从库里重读（号码几行写进去之后的样子），不按表单拼：表单没带号码几行时按老三格拼会把子表里的号记成假改动
    const 改前后 = input.id && 原 ? await (async () => {
      const 现 = await prisma.contact.findUnique({ where: { id: 落库id }, select: { name: true, position: true, phone: true, email: true, wechat: true, contactMethods: { select: { kind: true, value: true } } } });
      if (!现) return null;
      const 前文 = await 联系方式文(原);
      const 后文 = await 联系方式文(现);
      await 记联系号码改动({ user: me, customerId: 主客户, 姓名: 现.name ?? "", 前: 前文, 后: 后文 });
      return 前后明细({ 姓名: 原.name, 职位: 原.position, 联系方式: 前文 }, { 姓名: 现.name, 职位: 现.position, 联系方式: 后文 });
    })() : null;
    await recordAudit({
      user: me, action: input.id ? "update" : "create", entity: "Contact", entityId: 落库id,
      summary: `${input.id ? "修改" : "新建"}${await 客户名(主客户)}的联系人「${data.name}」${主要 ? "（主要联系人）" : ""}`,
      detail: {
        ...(改前后 ?? {}),
        姓名: data.name, 职位: data.position, 电话: data.phone, 微信: data.wechat, 主要联系人: data.isPrimary,
        ...(企?.ok ? { 性别: 企.data.gender, 生日: 企.data.birthday, 爱好: 企.data.hobby, 地址: 企.data.address } : {}),
        ...(号码说 !== undefined ? { 联系方式: 号码说 } : {}),
      },
    });
  
    刷新联系人(主客户);
    if (从挂靠编辑) 刷新联系人(input.customerId);
    await 客户存了推项目(me, 主客户);
    // 新建的带回 id：记录页把刚加的这位排到最前、闪一下（11-03 C1-8）
    return { ok: true as const, id: 落库id };
  } catch (e) {
    if (e instanceof 联系人事务里撞了) { const 表 = await 号码种类表(), 撞 = await 名字打过码(e.撞了); return { ok: false as const, error: 联系人撞号话(撞, (k) => 种类叫法(表, k), input.customerId, !input.id), 撞了: 撞 }; }
    return 不在了(e);
  }
}

/* ---------- 未归属：从客户上移出、人留着（2026-10-01 用户反馈） ---------- */

/**
 * 只从这位客户上移出，人留着：联系人页里写「未归属」，以后能挂到哪一位下面。
 * 回的 `原来是关键` 给撤销用。
 */
export async function detachContact(id: string) {
  try {
    const me = await requireUser();
    const c = await prisma.contact.findUnique({ where: { id }, include: { customer: { select: 显名列 } } });
    if (!c) return { ok: false as const, error: "这位联系人已经不在这儿了，刷新看看" };
    const 挡 = await 客户事项挡(me, c.customerId);
    if (挡) return { ok: false as const, error: 挡 };
    const 跟进 = await prisma.followUp.findMany({ where: { contactId: id }, select: { id: true } });
    const { 移出备注, 全号, 免查, 免查回收, lines } = await 移出前盘号(id, c);
    // 函数式事务：数组式在托管版的工作区代理下会抛错（见 lib/enterprise/carry-over-db.ts 带走没做完的）
    await 照原样搬(() => prisma.$transaction(async (tx) => {
      const 快 = await 拍快照(tx, id, { lines, 免查, 免查回收 });
      await tx.unassignedContact.create({
        data: {
          id: c.id, name: c.name, position: c.position, phone: c.phone, email: c.email, wechat: c.wechat, remark: 移出备注,
          // 存进库的文字：全称或显名（11-19 口径）
          fromCustomerId: c.customerId, fromCustomerName: 全称或显名(c.customer),
          wasPrimary: c.isPrimary,
          createdById: c.createdById,
          ownerId: me.id,
          followUpIds: 跟进.length ? JSON.stringify(跟进.map((f) => f.id)) : null,
          createdAt: c.createdAt,
          snapshot: JSON.stringify(快),
        },
      });
      // 他挂在联系方式子表里的号先摘掉：移出了就不是这位客户的号，留着会一直撞号（审核 11-18 P1-4）；多出来的几行号记进上面那行的备注
      await 摘联系人号(tx, [id]);
      // 摘完还在客户上的号（和客户主号相同）：记进免查
      for (const m of 全号) if (await tx.contactMethod.findFirst({ where: { customerId: c.customerId, contactId: null, kind: m.kind, numberKey: m.numberKey }, select: { id: true } })) 快.免查.push(号标(m));
      await tx.unassignedContact.update({ where: { id }, data: { snapshot: JSON.stringify(快) } });
      // 原来那条删掉。跟进记录上的 contactId 由外键置空，id 记在上面那行里，挂回来时接上
      await tx.contact.delete({ where: { id } });
    }));
    await recordAudit({
      user: me, action: "update", entity: "Contact", entityId: id,
      summary: `把联系人「${c.name}」从${全称或显名(c.customer)}移出（联系人页里还留着）`,
      detail: { 姓名: c.name, 所属客户id: c.customerId },
    });
    刷新联系人(c.customerId);
    return { ok: true as const, 原来是关键: c.isPrimary };
  } catch (e) {
    return 不在了(e);
  }
}

/** 撤销移出：挂回原来那位，关键联系人原样回去 */
export async function undoDetachContact(id: string, 原来是关键: boolean) {
  try {
    const me = await requireUser();
    const u = await 看全部(() => prisma.unassignedContact.findUnique({ where: { id } }));
    if (!u) return { ok: true as const };
    // 先过权限挡再看客户在不在：没权限的人（市场 / 渠道运营）拿 403，不因客户不在而回 400
    if (u.fromCustomerId) {
      const 挡 = 只看写挡话(await 权限组织(), me.id) ?? (await 客户事项挡(me, u.fromCustomerId));
      if (挡) return { ok: false as const, error: 挡 };
    }
    // 看全部读到的行不都是自己拆出的：不是自己拆出的这条，不写库、静默成功
    if (u.ownerId && u.ownerId !== me.id) return { ok: true as const };
    if (!u.fromCustomerId || !(await prisma.customer.findUnique({ where: { id: u.fromCustomerId }, select: { id: true } }))) {
      return { ok: false as const, error: "原来那位客户已经不在了，撤不回去" };
    }
    const 查 = await 挂回查重(u, u.fromCustomerId);
    if (查.挡) return 查.挡;
    await 照原样搬(() => prisma.$transaction(async (tx) => {
      await 挂上(tx, u, u.fromCustomerId!, u.wasPrimary ?? 原来是关键);
      await 事务里再查(tx, 查.新的, 查.读我, u.id, u.fromCustomerId!);
    }));
    await recordAudit({
      user: me, action: "update", entity: "Contact", entityId: id,
      summary: `撤销移出：联系人「${u.name}」回到${u.fromCustomerName ?? "原来那位"}`,
      detail: { 姓名: u.name },
    });
    刷新联系人(u.fromCustomerId);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 联系人页上改一位未归属的人。给了 `customerId` 就是挂到那位下面，不给就还留在未归属、只改资料。
 */
export async function saveUnassignedContact(input: 联系人字段 & { id: string; customerId?: string | null; isPrimary?: boolean; 版本?: string | null }) {
  try {
    const me = await requireUser();
    // 企业版：挂到哪位客户下面就按那位的负责人挡；只改资料（不挂）只挡没业务角色、管理员；设了「只看某人」的一律不能改（T-0957）
    const 挡 = 只看写挡话(await 权限组织(), me.id) ?? (await 客户事项挡(me, input.customerId));
    if (挡) return { ok: false as const, error: 挡 };
    const 名问题 = 联系人姓名问题(有规矩("客户"), input.name, [input.phone, input.email, input.wechat]);
    if (名问题) return { ok: false as const, error: 名问题 };
    if (input.isPrimary != null && typeof input.isPrimary !== "boolean") return { ok: false as const, error: "关键联系人选项格式不正确" };
    const u = await prisma.unassignedContact.findUnique({ where: { id: input.id } });
    if (!u) return { ok: false as const, error: "这位联系人已经不在了，刷新看看" };
    // 版本闸门（排查 D3）：打开编辑框之后有人改过（或已经被别人挂走），不盖掉
    if (input.版本 && 版本条件(input.版本).updatedAt?.getTime() !== u.updatedAt.getTime()) return { ok: false as const, error: 版本冲突 };
    // 企业版：和联系人卡号码几行同一套规矩（11-18，22A）；原样没动的老号照存
    const 电话 = 未归属联系人电话(input.phone, u.phone, 有规矩("客户"));
    if (!电话.ok) return 电话;
    const data = { ...规整(input, u.wechat ?? undefined), phone: 电话.phone };
    if (input.customerId) {
      const 客户 = await prisma.customer.findUnique({ where: { id: input.customerId }, select: { ...显名列, pool: { select: { customerId: true } } } });
      if (!客户) return { ok: false as const, error: "那位客户已经不在了，换一位" };
      const 查 = await 挂回查重({ ...u, ...data }, input.customerId);
      if (查.挡) return 查.挡;
      let 没带回 = 0;
      const 挂 = () => prisma.$transaction(async (tx) => {
        // 页面没交关键这一格时：移出前是关键、这家这会儿还没另设关键的，才还原
        const 关键 = input.isPrimary ?? (input.customerId === u.fromCustomerId && u.wasPrimary === true
          && !(await tx.contact.count({ where: { customerId: input.customerId!, isPrimary: true, deletedAt: null } })));
        没带回 = await 挂上(tx, { ...u, ...data }, input.customerId!, 关键);
        await 事务里再查(tx, 查.新的, 查.读我, u.id, input.customerId!);
      });
      await (data.name === u.name ? 照原样搬(挂) : 挂()); // 名字一个字没改：库里本来就这么存着
      await recordAudit({
        user: me, action: "update", entity: "Contact", entityId: u.id,
        summary: `把未归属的联系人「${data.name}」挂到${全称或显名(客户)}`,
        detail: { 姓名: data.name, 职位: data.position, 电话: data.phone, 微信: data.wechat },
      });
      刷新联系人(input.customerId);
      await 客户存了推项目(me, input.customerId);
      // 界面提示「已挂到 X」叫显名（11-19 客户名称选填）
      return { ok: true as const, 挂到: 公海名打码(客户显名(客户), !!客户.pool), 没带回 };
    }
    await prisma.unassignedContact.update({ where: { id: u.id }, data });
    await recordAudit({
      user: me, action: "update", entity: "Contact", entityId: u.id,
      summary: `修改未归属的联系人「${data.name}」`,
      detail: {
        ...(前后明细({ 姓名: u.name, 职位: u.position, 联系方式: await 联系方式文(u) }, { 姓名: data.name, 职位: data.position, 联系方式: await 联系方式文(data) }) ?? {}),
        姓名: data.name, 职位: data.position, 电话: data.phone, 微信: data.wechat,
      },
    });
    刷新联系人();
    return { ok: true as const, 挂到: null };
  } catch (e) {
    return 不在了(e);
  }
}

/* ---------- 彻底删除 + 撤销 ---------- */

/** 彻底删掉之后撤销要用的：原样的那一行（挂着的或未归属的），加上原来指着他的跟进记录 */
export type 删掉的联系人 =
  | {
      哪种: "挂着";
      id: string; name: string; position: string | null; phone: string | null; email: string | null;
      wechat: string | null; remark: string | null; isPrimary: boolean; customerId: string; createdAt: string;
      跟进: string[];
    }
  | {
      哪种: "未归属";
      id: string; name: string; position: string | null; phone: string | null; email: string | null;
      wechat: string | null; remark: string | null; fromCustomerId: string | null; fromCustomerName: string | null;
      followUpIds: string | null; detachedAt: string; createdAt: string;
      ownerId?: string | null;
      wasPrimary?: boolean | null;
      /** 移出时的整份快照，密文（封快照） */
      封存?: string | null;
    };

/** 彻底删除：联系人页里也没了。他名下的跟进记录留着，只是不再写「跟谁谈的」 */
export async function deleteContact(id: string) {
  try {
    const me = await requireUser();
    // 别人刚删了 / 刚移出了：说一句，不抛（原来抛出去，界面上什么反应都没有）
    const 在 = await prisma.contact.findUnique({ where: { id }, select: { customer: { select: { salesOwnerId: true } } } });
    if (!在) return { ok: false as const, error: "这位联系人已经不在这儿了，刷新看看" };
    // 企业版：系统管理员，或所属客户的负责人本人（V3.5.1）
    const 挡 = await 删除挡(me, [在.customer?.salesOwnerId]);
    if (挡) return { ok: false as const, error: 挡 };
    const 跟进 = await prisma.followUp.findMany({ where: { contactId: id }, select: { id: true } });
    // 企业版（P9）：只记 deletedAt，进回收站；跟进记录还挂着他，回来时「跟谁谈的」照旧
    const c = 软删开着()
      ? await prisma.contact.update({ where: { id }, data: { deletedAt: new Date() } })
      : await prisma.contact.delete({ where: { id } });
    await recordAudit({
      user: me, action: "delete", entity: "Contact", entityId: id,
      summary: `删除${await 客户名(c.customerId)}的联系人「${c.name}」`,
      detail: { 姓名: c.name, 职位: c.position, 电话: c.phone, 所属客户id: c.customerId, ...(c.createdById ? { 贡献人id: c.createdById } : {}) },
    });
    刷新联系人(c.customerId);
    // 公海里的客户：撤销快照交回界面的联系方式也打公海码（删 + 撤销不能当成取号的口子）；企业版撤销按回收站原行拿回，不读快照里的号
    const 在公海 = 有规矩("客户") && (await 在公海的客户们([c.customerId])).has(c.customerId);
    const 字 = 公海脱敏文字(在公海);
    const 快照: 删掉的联系人 = {
      哪种: "挂着",
      id: c.id, name: c.name, position: c.position, phone: await 快照号码(c.phone, 在公海, c.customerId), email: 字(c.email), wechat: 字(c.wechat), remark: 公海文字打码(c.remark, 在公海),
      isPrimary: c.isPrimary, customerId: c.customerId, createdAt: c.createdAt.toISOString(),
      跟进: 跟进.map((f) => f.id),
    };
    return { ok: true as const, 快照, 能撤: !有规矩("客户") || 能恢复(me, await 权限组织()) }; // 没有恢复权的不摆「撤销」（T-0987）
  } catch (e) {
    return 不在了(e);
  }
}

/** 联系人页上彻底删一位未归属的人 */
export async function deleteUnassignedContact(id: string) {
  try {
    const me = await requireUser();
    const 在 = await prisma.unassignedContact.findUnique({ where: { id }, select: { ownerId: true } });
    if (!在) return { ok: false as const, error: "这位联系人已经不在了，刷新看看" };
    const 挡 = 只看写挡话(await 权限组织(), me.id) ?? (await 删除挡(me, [在.ownerId]));
    if (挡) return { ok: false as const, error: 挡 };
    const u = await prisma.unassignedContact.delete({ where: { id } });
    await recordAudit({
      user: me, action: "delete", entity: "Contact", entityId: id,
      summary: `删除未归属的联系人「${u.name}」`,
      detail: { 姓名: u.name, 职位: u.position, 电话: u.phone, ...(u.createdById ? { 贡献人id: u.createdById } : {}) },
    });
    刷新联系人();
    const 快照: 删掉的联系人 = {
      哪种: "未归属",
      id: u.id, name: u.name, position: u.position, phone: await 快照号码(u.phone), email: u.email, wechat: u.wechat, remark: u.remark,
      fromCustomerId: u.fromCustomerId, fromCustomerName: u.fromCustomerName, followUpIds: u.followUpIds,
      ownerId: u.ownerId,
      wasPrimary: u.wasPrimary,
      封存: 封快照(u.snapshot),
      detachedAt: u.detachedAt.toISOString(), createdAt: u.createdAt.toISOString(),
    };
    return { ok: true as const, 快照, 能撤: !有规矩("客户") || 能恢复(me, await 权限组织()) }; // 没有恢复权的不摆「撤销」（T-0987）
  } catch (e) {
    return 不在了(e);
  }
}

/**
 * 撤销快照会交回界面：企业版里号码和页面上一样过一遍打码（字段权限藏电话的角色直接调接口也拿不到原号），撤销时按删除记录认回。
 * 不是企业版照旧给原号，个人版 / 团队版不变。
 */
async function 快照号码(p: string | null, 在公海 = false, 客户id: string | null = null) {
  return 有规矩("客户") ? 公海脱敏((await 号码脱敏器按客户(客户id ? [客户id] : []))(客户id), 在公海)(p) : p; // 按客户版（T-0527）：隔级才看得到的客户一律藏；未归属联系人无客户 id 按角色
}

/** 撤销删除：同一个 id 原样建回来；挂着的那种连原来的跟进记录一起接回去 */
export async function restoreContact(快照: 删掉的联系人) {
  try {
    const me = await requireUser();
    // 企业版：删联系人 = 负责人本人或系统管理员（删除挡），恢复 = 系统管理员、回收站副手；挂着的只认回收站里那一条，不照快照新建
    if (有规矩("客户")) {
      if (!能恢复(me, await 权限组织())) return { ok: false as const, error: 只有总管理能恢复话 }; // 只认能恢复（P-删-02）：副手兼「只看某人」也能，和回收站「恢复」一致
      if (快照.哪种 !== "未归属") {
        const 行 = await 看已删(() => defaultClient.contact.findUnique({ where: { id: 快照.id }, select: { customerId: true } }));
        if (!行 || 行.customerId !== 快照.customerId) return { ok: false as const, error: "这位联系人已经不在了，撤不回来" };
      }
    }
    const { 号, 贡献人, 记名 } = await 认回删掉的(快照.id, 快照.phone);
    const 搬 = <T,>(f: () => Promise<T>) => (记名 === 快照.name ? 照原样搬(f) : f()); // 快照是浏览器交来的：名字和删除记录一字不差才照收（T-1099）
    const 在 = await Promise.all([
      prisma.contact.findUnique({ where: { id: 快照.id }, select: { id: true } }),
      prisma.unassignedContact.findUnique({ where: { id: 快照.id }, select: { id: true } }),
    ]);
    if (在[0] || 在[1]) return { ok: true as const };
    if (快照.哪种 === "未归属") {
      await 搬(() => prisma.unassignedContact.create({
        data: {
          id: 快照.id, name: 快照.name, position: 快照.position, phone: 号, email: 快照.email, wechat: 快照.wechat,
          remark: 快照.remark, fromCustomerId: 快照.fromCustomerId, fromCustomerName: 快照.fromCustomerName,
          followUpIds: 快照.followUpIds, detachedAt: new Date(快照.detachedAt), createdAt: new Date(快照.createdAt),
          ownerId: 快照.ownerId ?? me.id,
          createdById: 贡献人,
          wasPrimary: typeof 快照.wasPrimary === "boolean" ? 快照.wasPrimary : null,
          snapshot: 拆快照(快照.封存),
        },
      }));
    } else {
      if (!(await prisma.customer.findUnique({ where: { id: 快照.customerId }, select: { id: true } }))) {
        return { ok: false as const, error: "原来那位客户已经不在了，撤不回来" };
      }
      // 企业版（P9）：删的时候只进了回收站，拿回来就行；关键联系人按快照还原
      const 拿回来了 = await 撤销软删("Contact", 快照.id);
      await 搬(() => prisma.$transaction(async (tx) => {
        if (拿回来了) await tx.contact.update({ where: { id: 快照.id }, data: { isPrimary: 快照.isPrimary } });
        else await tx.contact.create({
          data: {
            id: 快照.id, name: 快照.name, position: 快照.position, phone: 号, email: 快照.email, wechat: 快照.wechat,
            remark: 快照.remark, isPrimary: 快照.isPrimary, customerId: 快照.customerId, createdAt: new Date(快照.createdAt),
            createdById: 贡献人,
          },
        });
        await 记主客户挂靠(tx, 快照.id, 快照.customerId); // 主客户挂靠行（T-0445）：拿回来的、新建回来的都核一遍
        if (快照.isPrimary) await 只留这一个关键(tx, 快照.customerId, 快照.id);
        if (快照.跟进.length) {
          await tx.followUp.updateMany({
            where: { id: { in: 快照.跟进 }, customerId: 快照.customerId, contactId: null },
            data: { contactId: 快照.id },
          });
        }
      }));
    }
    await recordAudit({
      user: me, action: "create", entity: "Contact", entityId: 快照.id,
      summary: `撤销删除：联系人「${快照.name}」回来了`,
      detail: { 姓名: 快照.name },
    });
    刷新联系人(快照.哪种 === "挂着" ? 快照.customerId : null);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}
