/** 在项目上记一条沟通。从 lib/project/db.ts 搬来（T-1798）：它要引企业版的拦法，放流程层；只给页面、接口、夜扫引 */
import { 记卡记号 } from "@/lib/biz-core/ai-card-once";
import { 记时转走话 } from "@/lib/biz-core/own-project-follow";
import { 项目沟通闸 } from "@/lib/biz-core/follow-contact-gate";
import type { 缺联系人 } from "@/lib/biz-core/follow-contact-gate-words";
import { 记重复标记 } from "@/lib/enterprise/meaningless-dup";
import { 能往项目记沟通, 核售后回访, 沟通项目在公海话, 沟通项目已结束话, 沟通不是组员话, 售后只在交付结清话 } from "@/lib/biz-core/follow-needs-project";
import { 售后回访主题, 下次回访日期不对话, 下次回访早于今天话 } from "@/lib/project-core/follow-needs-project-text";
import { 客户事项挡 } from "@/lib/enterprise/follow-perm";
import { parseScheduleDate, calendarDay, type ScheduleDate } from "@/lib/schedule-date";
import { 留下被顶的, type 被顶的下一步 } from "@/lib/project/next-step-clash";
import { Prisma } from "@/generated/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 字典of, 本套名, 是交付 } from "@/lib/project-core/nodes";
import { 规整沟通, type 向导跟进 } from "@/lib/project/wizard";
import { 记沟通阶段问题 } from "@/lib/biz-core/stage-gates";
import { 记沟通标记 } from "@/lib/project-core/stage-gates";
import { 有规矩 } from "@/lib/house-rules";
import { 同号标题问题 } from "@/lib/project-core/same-number-mark";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看的人, 只看某人话 } from "@/lib/biz-core/permissions";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 挡缺手机号 } from "@/lib/biz-core/wa-need-phone";
import { 认跟进方式 } from "@/lib/biz-core/dict";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 记沟通要下一步时间 } from "@/lib/project-core/timeout";
import { 看全部 } from "@/lib/team-scope";
import { FOLLOW_RECORD_STATUSES, FOLLOW_TYPE_MAP } from "@/lib/constants";
import { 记沟通编号 } from "@/lib/project-core/followup-meta";
import { 记推记号 } from "@/lib/project-core/follow-push-mark";
import { 客户状态自动, 跟着项目重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 待分配占位, 待分配不能动 } from "@/lib/biz-core/await-assign";
import { 清历史隐藏标记 } from "@/lib/biz-core/history-hide";
import { 点评后有进展 } from "@/lib/biz-core/review-progress-notice";
import { type 谁 } from "@/lib/project-core/db";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 勾掉将回收提醒 } from "@/lib/biz-core/reclaim-day";
import { 按必填推进详, 带推进, type 结果, type 推前 } from "@/lib/project/db";

/**
 * 在项目上记一条沟通：负责人、老板、主管、项目组成员能记；在公海里的先领取。
 * 开了超时回收、项目在线索 / 商机阶段（还没结局）时必须填下一步时间。
 * 跟进挂在客户上（客户页也看得到）+ 挂上项目当时的节点；客户的最近跟进往后推；填了下一步（文字 / 时间）写到项目上。
 * 要下一步文字 = 项目详情「记一条」那条路（10-29）：下一步做什么必填一句话。
 * 售后回访（11-25，P-沟通-03 的例外）：企业版交付结清的项目上只能记 input.售后回访 = true 的；谁能记见 follow-needs-project.ts 能记售后回访（公海按客户判）。
 * 这一支只写沟通和它连带的几样（挂项目、编号、阶段标记、客户最近跟进），项目照旧交付结清、不重开：不要下一步、不写项目任何一格（三态结束日会回落到
 * project.updatedAt，tri-state-db.ts）、不跑按必填推进、不勾回收提醒
 */
export async function 记项目沟通(
  me: 谁, projectId: string, input: 向导跟进, now: Date = new Date(),
  /** 无意义：调用方判好的无意义沟通那句（F-052，meaningless-follow.ts 沟通无意义挡）；核完项目、权限后才拦（那几句更准） */
  opt: { 要下一步文字?: boolean; 无意义?: string | null; /** 这条带了待传附件（K-03）：文字可空 */ 带附件?: boolean; /** 和这条沟通同一个事务里跟着写（T-1372 没联系上） */ 同事务?: (tx: Prisma.TransactionClient, followUpId: string) => Promise<void> } = {},
): Promise<结果 & { followUpId?: string; 自动推到?: string[]; 推前?: 推前; 写了下一步?: boolean; /** 这条写到项目上的下一步（调用方记进日志，删这条时认，T-0788） */ 带出?: { nextStepText: string | null; nextStepAt: Date | null }; /** 写的时候顶下了同事刚改的那件（T-1472） */ 顶下?: 被顶的下一步; 无意义?: true; 售后回访?: true; 缺联系人?: 缺联系人 } & 下次回访结果> {
  if (!input || typeof input !== "object") return { ok: false, error: "要记什么？" };
  const 认 = await 认跟进方式(input);
  if ("error" in 认) return { ok: false, error: 认.error };
  input = 认;
  /*
    下次回访（E-283 第 1 条）：售后回访顺手排一条客户跟进计划。谁能排同客户页的待办 / 计划（客户事项挡：客户负责人、这位客户下项目的负责人；
    组员、上级只看的、公海里的不给，P-沟通-04 组员不能建计划）。挡在事务里核（审查：事务外核过、进事务前客户被转走，组员身份照样建出计划），
    用 tx 读这一刻的客户负责人、项目负责人；排不了的不拦这条回访，回 下次没排 一句；排得了才认日期（日历日、不早于今天），日期不对整条不记。
    日期在这里先解析好，事务里只按挡的结果取用
  */
  const 带了下次 = 有规矩("项目") && input.售后回访 === true && typeof input.下次回访 === "string" && !!input.下次回访.trim();
  let 下次日期: ScheduleDate | { error: string } | null = null;
  if (带了下次) {
    const t = parseScheduleDate(input.下次回访!.trim(), undefined, false);
    下次日期 = !t?.on || !t.at ? { error: 下次回访日期不对话 } : t.on < calendarDay(now) ? { error: 下次回访早于今天话 } : t;
  }
  const 规则 = await 生效组织规则();
  const [状态开, 要号] = [await 客户状态自动(), await 规则开着("WhatsApp要手机号")];
  const org = await 权限组织();
  return 查完再写(async (tx) => {
    /*
      企业版项目不跟客户走（team-scope 看得到的项目）：客户负责人不一定看得到自己客户名下别人负责的项目。
      售后回访放开了客户负责人（11-25），所以限定层没给的再按 id 取全、只认交付结清的（下面 核售后回访 再核人），别的照旧说不在了
    */
    const 取 = () => tx.project.findUnique({ where: { id: String(projectId ?? "") } });
    const p = (await 取()) ?? (有规矩("项目") ? await 看全部(取).then((x) => (x && 是交付(x.result) ? x : null)) : null);
    if (!p) return { ok: false as const, error: (org ? await 记时转走话(tx, me.id, String(projectId ?? "")) : null) ?? "这个项目已经不在了，刷新看看" };
    if (p.pooledAt) return { ok: false as const, error: 有规矩("项目") ? 沟通项目在公海话 : "这个项目在公海里，先领取再记" };
    // 售后回访（11-25）：交付结清的项目只认标了售后回访的，谁能记按客户判公海（交付结清项目的 pooledAt 永远空）
    const 售后 = 有规矩("项目") && 是交付(p.result);
    /** 下次回访排不了的那句（事务里按这一刻的负责人核，见上） */
    let 下次挡: string | null = null;
    if (售后) {
      const 组员 = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
      const 错 = await 核售后回访(me, p, input.售后回访 === true, 组员?.inviteStatus, { tx, org });
      if (错) return { ok: false as const, error: 错 };
      if (带了下次) {
        下次挡 = await 客户事项挡(me, p.customerId, { tx, org });
        if (!下次挡 && 下次日期 && "error" in 下次日期) return { ok: false as const, error: 下次日期.error };
      }
    }
    // 沟通必须挂在推项目（11-17 客户定）：已结束的项目不再记沟通
    if (有规矩("项目") && p.result && !售后) return { ok: false as const, error: 沟通项目已结束话 };
    if (有规矩("项目") && !售后 && input.售后回访 === true) return { ok: false as const, error: 售后只在交付结清话 };
    // 待分配期间占着负责人一格的建的人只能看和改字段，不能记沟通（P-转-21、29M）
    if (!售后 && 待分配占位(me, p)) return { ok: false as const, error: 待分配不能动 };
    const 能管 = 能管项目(me, p, org);
    if (!能管 && !售后) {
      const 组员 = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId: p.id, userId: me.id } }, select: { inviteStatus: true } });
      // 企业版（11-17 客户定，改 11-01 规则 6）：已进组的项目组员也能把沟通记到别人名下的项目上，记录上是谁记的就是谁，负责人不变
      // 设了「只看某人」的进了组也只能看（P-看-19 只放开看），说只读那句
      if (有规矩("项目") && 只看的人(org, me.id)) return { ok: false as const, error: 只看某人话 };
      if (有规矩("项目") && !能往项目记沟通(me, p, org, 组员?.inviteStatus)) return { ok: false as const, error: 沟通不是组员话 };
      if (组员?.inviteStatus !== "JOINED") return { ok: false as const, error: "只有项目负责人、项目组成员、老板或主管能记沟通" };
    }
    if (opt.无意义) return { ok: false as const, error: opt.无意义, 无意义: true as const };
    const 缺号 = await 挡缺手机号({ 沟通: input, 记录人: me.id, projectId: p.id }, { tx, org, 开: 要号 }); if (缺号) return 缺号; /*
      企业版组员（11-17 客户定）：上面核过「已进组、在推、有业务角色」，这条沟通该记。组员看客户是连带只读的（P-看-08，限定层把这位客户
      记在「只能看」里，在下面新建沟通会被拦），这一笔按全部写：只写这条沟通和它连带的几样（挂项目、编号、标记、项目下一步、客户最近跟进和跟着算的状态），
      客户资料、项目负责人不动
    */
    const 写 = 有规矩("项目") && !能管 ? <T,>(f: () => Promise<T>) => 看全部(f) : <T,>(f: () => Promise<T>) => f();
    return 写(async () => {
      /*
        组员记（11-19 客户答复；P-沟通-04「只能新记沟通」）：下一步是项目上的格、归负责人管——组员交来的下一步不认、不要求，
        不写项目的下一步文字 / 时间，也不跑按必填推进
      */
      const 组员记 = 有规矩("项目") && !能管;
      // 售后回访同组员记：下一步不认、不要求，不写项目，不推进（项目已有结局）
      const 不写项目 = 组员记 || 售后;
      // 仅记录用的不回收时不强制（X-147 待定 6，timeout.ts 记沟通要下一步时间）
      const 要下一步 = !不写项目 && 记沟通要下一步时间(规则, p);
      const 好 = 规整沟通(不写项目 ? { ...input, 下一步: null, 下一步时间: null } : input, { 要下一步, now, 要下一步文字: !不写项目 && opt.要下一步文字, 内容可空: opt.带附件 });
      if ("error" in 好) return { ok: false as const, error: 好.error };
      // 售后回访没带阶段的不拦（项目已结束，阶段只是记一笔）；带了照核
      const 阶段问题 = 售后 && input.阶段 == null ? null : 记沟通阶段问题(input, p);
      if (阶段问题) return { ok: false as const, error: 阶段问题 };
      const 额外 = await 认沟通额外(tx, input.额外, p.customerId);
      if ("error" in 额外) return { ok: false as const, error: 额外.error };
      const 联 = await 项目沟通闸(tx, p, 好.type, 额外.contactId === undefined ? p.contactId : 额外.contactId); if (!联.ok) return 联; // 沟通须有联系人（T-0727）
      const 跟进 = await tx.followUp.create({
        data: { type: 好.type, method: 好.method, initiator: 好.initiator, content: 好.content, occurredAt: 好.occurredAt, title: 额外.title, status: 额外.status, duration: 额外.duration, participants: 额外.participants, customerId: p.customerId, contactId: 联.contactId, ownerId: me.id, afterSale: 售后 },
      });
      // 挂的节点写新名（库里存着旧名的企业版项目按 本套名 对上）
      await tx.followUpProject.create({ data: { followUpId: 跟进.id, projectId: p.id, node: 本套名(p.node, 字典of(有规矩("项目"))) } });
      await 点评后有进展(tx, { projectId: p.id, 谁: me.id, 事件: { 种: "跟进" }, 现在: now }); // F-072
      await 记沟通编号(tx, 跟进.id, p.id, 好.nextStepAt, now);
      await 记卡记号(tx, me.id, { 记录: 跟进.id, 客户: p.customerId, 项目: p.id }); // AI 卡只落一次（T-1361）
      await 记沟通标记(tx, 跟进.id, p.id, p.phase, false);
      // 二期（P-沟通-16 ③）：和自己上一条 24 小时内一字不差的记标记（放行能存，不拨钟、不重置额度）
      await opt.同事务?.(tx, 跟进.id); await 记重复标记(tx, 跟进.id);
      // 企业版组员不一定看得到这位客户（客户是负责人的）：最近跟进时间只是跟着记一笔，不按范围拦
      const c = await 看全部(() => tx.customer.findUnique({ where: { id: p.customerId }, select: { lastFollowAt: true } }));
      if (!c?.lastFollowAt || c.lastFollowAt < 好.occurredAt) await 看全部(() => tx.customer.update({ where: { id: p.customerId }, data: { lastFollowAt: 好.occurredAt } }));
      await 清历史隐藏标记(tx, p.customerId); // 补填旧日期的沟通不推进 lastFollowAt，也要清
      // 下一步：写了文字就文字 + 时间一起换（时间可空，空就清掉上一次的时间）；老入口只给时间，照旧只改时间、文字不动
      const 顶下 = 好.nextStepText && !售后 ? await 留下被顶的(tx, me, p.id, input.下一步版, { nextStepText: 好.nextStepText, nextStepAt: 好.nextStepAt }, now) : null; // 同事刚改的那件留成计划（T-1472）
      if (好.nextStepText && !售后) await tx.project.update({ where: { id: p.id }, data: { nextStepText: 好.nextStepText, nextStepAt: 好.nextStepAt } });
      else if (好.nextStepAt && !售后) await tx.project.update({ where: { id: p.id }, data: { nextStepAt: 好.nextStepAt } });
      // 这次写了下一步：自动推进不清它（按必填推进详 留下一步，11-20 审查）；推前 回给前端，撤销回到这一格、带回这份下一步
      const 写了下一步 = !!(好.nextStepText || 好.nextStepAt);
      const 推 = 不写项目 ? { 到: [] as string[] } : await 按必填推进详(tx, 规则, me, p.id, { 留下一步: 写了下一步 });
      if (推.到.length) await 记推记号(tx, me, 跟进.id, p.id); // T-0814：同一条沟通自动填不再推第二格
      if (推.到.length) await 跟着项目重算(tx, 状态开, [p.customerId]);
      if (!售后) await 勾掉将回收提醒(tx, 规则, p, now);
      // 下次回访（E-283）：和这条回访同一个事务；客户负责人不一定看得到这个项目、项目负责人不一定是客户负责人——上面 客户事项挡 核过人，按全部写
      const 下次时间 = 下次日期 && !("error" in 下次日期) ? 下次日期 : null;
      const 下次: 下次回访结果 = !售后 ? {} : 下次挡 ? { 下次没排: 下次挡 } : 下次时间 ? await 看全部(async () => {
        const 计划 = await tx.followPlan.create({ data: { subject: 售后回访主题(p.name), plannedAt: 下次时间!.at!, plannedOn: 下次时间!.on, plannedHasTime: false, method: 好.method ?? FOLLOW_TYPE_MAP[好.type]?.label ?? "电话沟通", customerId: p.customerId, ownerId: me.id, afterSaleProjectId: p.id } });
        return { 下次计划id: 计划.id, 下次回访: 下次时间!.on!, 下次计划主题: 计划.subject };
      }) : {};
      // 写了项目上的下一步（文字或时间）：调用方在「记了一条沟通」日志里打标记，30 分钟内改这条时下一步才跟着改（follow-perm 下一步跟着改of）
      return { ok: true as const, followUpId: 跟进.id, 写了下一步, ...(写了下一步 ? { 带出: { nextStepText: 好.nextStepText, nextStepAt: 好.nextStepAt } } : {}), ...(顶下 ? { 顶下 } : {}), ...带推进(推.到), ...(推.推前 ? { 推前: 推.推前 } : {}), ...(售后 ? { 售后回访: true as const } : {}), ...下次 };
    });
  });
}

/** 记项目沟通 顺手排的下次回访（E-283）：排上了回 id 和日子（YYYY-MM-DD）；带了但这个人排不了回原因（这条回访照记） */
export type 下次回访结果 = { 下次计划id?: string; 下次回访?: string; 下次计划主题?: string; 下次没排?: string };

/**
 * 记项目沟通带的额外格子（客户页选了关联项目，10-31）：标题、联系人、状态、时长、参与人。
 * 联系人只认这位客户名下的；没传联系人 = undefined（用项目的联系人）
 */
async function 认沟通额外(
  tx: Prisma.TransactionClient,
  x: 向导跟进["额外"],
  customerId: string,
): Promise<{ title: string; status: string; duration: number | null; participants: string | null; contactId: string | null | undefined } | { error: string }> {
  const 空 = { title: "", status: "已完成", duration: null, participants: null, contactId: undefined };
  if (x == null) return 空;
  if (typeof x !== "object") return { error: "沟通信息格式不正确" };
  const title = typeof x.title === "string" ? x.title.trim().slice(0, 200) : "";
  // 标题不许冒充同号再次录入的系统留痕（same-number-mark.ts：三态、最近跟进按标题排除它）；这里只新记，没有「改留痕本身」的情形
  const 标题问题 = 同号标题问题(title);
  if (标题问题) return { error: 标题问题 };
  const status = x.status == null || x.status === "" ? "已完成" : x.status;
  if (!(FOLLOW_RECORD_STATUSES as readonly string[]).includes(status)) return { error: `记录状态「${status}」不是合法取值` };
  const 分 = x.durationMinutes;
  if (分 != null && !(typeof 分 === "number" && Number.isFinite(分) && 分 >= 0)) return { error: "通话时长不能为负数" };
  const participants = typeof x.participants === "string" && x.participants.trim() ? x.participants.trim().slice(0, 500) : null;
  let contactId: string | null | undefined = undefined;
  if (typeof x.contactId === "string" && x.contactId) {
    const c = await 看全部(() => tx.contact.findFirst({ where: { id: x.contactId!, customerId }, select: { id: true } }));
    if (!c) return { error: "选的联系人不在这位客户名下，刷新看看" };
    contactId = c.id;
  }
  return { title, status, duration: 分 ? Math.round(分 * 60) : null, participants, contactId };
}
