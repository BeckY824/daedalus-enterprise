/**
 * 接手人确认交接的那一段，和审核两个动作共用的几样（T-1752 从 handover-actions.ts 拆出）。
 * 这里不带 "use server"：接手() 带着调用人参数，不能变成浏览器可直接调的动作
 */
import type { Prisma } from "@/generated/prisma";
import { 客户冷却问题, 项目冷却问题, 名下冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import { 客户历史口 } from "@/packs/customer-history";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 看全部 } from "@/lib/team-scope";
import { 点名打过码 } from "@/lib/biz-core/name-mask";
import { 去掉过的, 少转了 } from "@/lib/enterprise/handover-missed";
import { 待分配转让不能生效, 待分配占位的客户 } from "@/lib/enterprise/await-assign";
import { 有规矩 } from "@/lib/house-rules";
import { 进公海挂靠通知 } from "@/lib/enterprise/attach-approval";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 读附言 } from "@/lib/biz-core/reject-reason";
import { 停用分拣, 停用方式们, type 停用方式 } from "@/lib/biz-core/offboard-db";
import { 离职转给接手人, 离职放进公海 } from "@/lib/enterprise/offboard-move"; import { 人退回录音通知 } from "@/lib/enterprise/recording/rec-notice";
import { 交接卡点 } from "@/lib/biz-core/blocker";
import { 带走并记下在事务里 } from "@/lib/enterprise/carry-over-db";
import { 原归项目, 按人留组 } from "@/lib/enterprise/keep-in-team";
import { 交接分出后只能销售 } from "@/lib/biz-core/owner-sales-only";
import { 交接跨线挡 } from "@/lib/enterprise/handover-line-confirm";
import { 是项目单, 发起人怎么办, 移交落点 } from "@/lib/biz-core/handover-object";
import { 确认项目单, 项目单变了 } from "@/lib/flows/handover-accept";
import { 旧单跨线, 旧单要确认话, 线变过话 } from "@/lib/enterprise/cross-line-transfer";
import { 确认时跨线拒, 记确认线审计 } from "@/lib/enterprise/handover-cross-line";
import { 写确认线, 线已变, type 线确认 } from "@/lib/biz-core/cross-line-confirm";
import { 留别线话, 换成本人话 } from "@/lib/biz-core/owner-same-line-core";
import { 持有上限起点, 整批核上限 } from "@/lib/biz-core/holding-cap";
import { 整批或不做, 整批超上限 } from "@/lib/project-core/db";
import { 查完再写 } from "@/lib/check-then-write";
import { 客户有验证中线索 } from "@/lib/biz-core/lead-verify-guard";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 权限组织 } from "@/lib/biz-core/org";
import { 尽力读名单, type 接手名单 } from "@/lib/enterprise/handover-taken-list";
import { 待审核, 待确认, 了结, 读ids, 分线全部 } from "@/lib/biz-core/handover-db";
import { 确认离职交接, 确认超上限尾, 留交接备注 } from "@/lib/enterprise/offboard-handover";
import { 公海分不给话 } from "@/lib/biz-core/permissions";
import { getBusiness } from "@/lib/business";
import type { 同事待分配条 } from "@/lib/enterprise/notice-sources";
import { 交接通知, 同事待分配随客户通知, 离职带走待分配通知 } from "@/lib/enterprise/notice-sources";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 本人不接收问题 } from "@/lib/enterprise/receive-self";
import { 是人工指定 } from "@/lib/enterprise/leave-manual-assign";
import { notify } from "@/lib/enterprise/notify";
import { 客户有未裁定异议 } from "@/lib/biz-core/objection-guard";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 交接渠道名 } from "@/lib/enterprise/handover-channel-names";
import { 分片, 分段查 } from "@/lib/sql-chunk";

export type 结果 = { ok: true; 客户: number; 说?: string; 接手?: 接手名单; /** 少转了时：真转成的名单，行上的「N 位客户」跟着换 */ 现名单?: string[] } | { ok: false; error: string };
/**
 * 确认成功后事务已提交、客户已经转了：后面的通知、取落点名单出错不能再让前端看到「没办成，刷新再试」（F-078b / T-0305）。
 * 通知失败只记日志；名单失败就不返回 接手（横幅照样出「已接手」，只是不列落点）
 */
export async function 尽力(名: string, 做: () => Promise<unknown>): Promise<void> {
  try { await 做(); } catch (e) { console.error(`[确认交接] ${名}失败（客户已转成，只记日志）`, e); }
}
export const 已处理 = "这笔交接已经处理过了（被确认、撤回或拒收），刷新看看";

export function 刷新() {
  // 事务已提交，刷新缓存出错不能让前端看到「没办成」：只记日志
  try {
    revalidatePath("/customers");
    revalidatePath("/projects");
    revalidatePath("/settings");
  } catch (e) { console.error("[确认交接] 刷新缓存失败（客户已转成，只记日志）", e); }
}
/** 原负责人名：只用在审计一句话里，查不到不影响已办成，退回 id */
export async function 读原负责人名(id: string): Promise<string> {
  try { return (await prisma.user.findUnique({ where: { id }, select: { name: true } }))?.name ?? id; } catch (e) { console.error("[确认交接] 取原负责人名失败（只记日志）", e); return id; }
}

/**
 * 确认了超持有上限（M-公海-18，11-09 拦；11-11 起核和转在同一个事务里）：交接回滚成待确认，那句话的后半句。
 * 拦的范围照旧：离职 = 此刻分拣给接手人的、转让 = 此刻还归原负责人的客户一起带过来的（他自己的、线索公海里的、同事待分配的；同事在推的 12-22 起不转），
 * 都是真转进接手人手上的，所以写完再数（整批核上限）就是原来事务外先数的那个数
 */

/** 审核时单上的接手人和确认线：过审那一下照这个比，对不上不写；线有改动就同一条写进单子 */
export type 过审条件 = { 接手人: string; 原确认: string | null; 新确认: string | null };

/** 起 = 待审核：审核人本人就是接手人，审核通过和接手在同一个事务里（T-1752），任何一步不成单子仍待审核 */
export async function 接手(me: Awaited<ReturnType<typeof requireUser>>, id: string, 起态: typeof 待确认 | typeof 待审核, 审?: 过审条件, 附言原?: string): Promise<结果> {
  if (!有规矩("移交") || typeof id !== "string" || !id) return { ok: false, error: 已处理 };
  const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id } }));
  if (!h || h.status !== 起态 || (起态 === 待审核 && h.kind !== "转让")) return { ok: false, error: 已处理 };
  if (h.toUserId !== me.id) return { ok: false, error: "只有接手人自己能确认" };
  const 附 = 读附言(附言原);
  if (!附.ok) return { ok: false, error: 附.error };
  const 附记 = 附.附言 ? { 附言: 附.附言 } : {};
  const 项目单 = 是项目单(h); // T-1777：只转项目、客户不动
  if (项目单) { const 变 = await 项目单变了(prisma, h); if (变) return { ok: false, error: 变 }; }
  // 接手人此刻还得能接（发起之后被停用、摘了业务角色、改成只读的，确认不了），同看板发起时那道闸；交接留在待确认。
  // 转让 / 申请移交同样复查（审核 11-18 权限 P2-6：原来只查离职）
  {
    const 不行 = (await prisma.user.findUnique({ where: { id: me.id }, select: { active: true } }))?.active === false
      ? "该成员已停用"
      : (公海分不给话(me, await 权限组织(), me.id) ?? (h.kind === "离职" && 是人工指定(h.reason) ? await 本人不接收问题(me.id, undefined, "主动") : await 回收暂停问题(me.id, undefined, "主动"))); // 本人确认交接 = 主动：休息日不拦，只拦「接收 = 关」；系统管理员人工指定的单（T-0384）管理员暂停那一道不再拦，否则被暂停的人永远确认不了
    if (不行) {
      // 1215A-06b：确认那一刻才被暂停 / 禁止 / 回收满：交接留在待确认，通知发起人原因（和跨业务线拒收同一做法）
      await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的${h.kind === "离职" ? "离职交接" : "移交"}：${不行}。请${发起人怎么办(h)}`, link: 移交落点(h, h.fromUserId, true), key: `handover:${h.id}:暂停:${me.id}` }).catch((e) => console.warn("[通知] 暂停拒收没发出：", e));
      return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${不行}）；交接还在等确认，已通知发起人${发起人怎么办(h)}` };
    }
  }
  // T-0226：已分出的客户 / 项目，接手人只能是销售（确认那一刻再核；发起时没拦住的、发起后被改了角色的都在这里挡）
  {
    const 非销售 = await 交接分出后只能销售(me.id, { 客户: 读ids(h.customerIds), 项目: 读ids(h.projectIds), ...(h.kind === "离职" && h.way === "全部" ? { 名下全部: h.fromUserId } : {}) });
    if (非销售) return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${非销售}）；交接还在等确认，请发起人${发起人怎么办(h)}` };
  }
  const 单 = { fromUserId: h.fromUserId, customerIds: 读ids(h.customerIds), projectIds: 读ids(h.projectIds), lineConfirm: 审 ? 审.新确认 : h.lineConfirm, 项目单 };
  const 线拒 = await 确认时跨线拒(me, h, 单);
  if (线拒) return { ok: false, error: 项目单 ? 线拒.replace("客户的业务线", "项目的业务线") : 线拒 };
  // E-926 二：公海转回冷却（先回收暂停、再冷却）：这笔里有被收回过的、冷却期内的，接手人不能是原负责人
  {
    const 经上级 = h.byUserId !== h.fromUserId;
    const 冷 = (h.kind === "离职" && h.way === "全部" ? await 名下冷却问题(h.fromUserId, me.id, h.byUserId, undefined, 经上级) : null) ?? (await 客户冷却问题(读ids(h.customerIds), me.id, h.byUserId, undefined, 经上级)) ?? (await 项目冷却问题(读ids(h.projectIds), me.id, h.byUserId, undefined, 经上级));
    if (冷) return { ok: false, error: `你现在接不了这笔${h.kind === "离职" ? "离职" : ""}交接（${冷}）；交接还在等确认，请发起人${发起人怎么办(h)}` };
  }
  if (项目单) {
    const r = await 确认项目单(me, h, 单.lineConfirm, (项目) => 客户历史口.告诉接手人退回的开票(me.id, { 项目 }), 起态 === 待审核 ? (tx) => 过审(tx, h.id, me.id, 审) : undefined, 附.附言);
    if (!r) return { ok: false, error: 已处理 };
    if (!r.ok) return r;
    刷新();
    return { ok: true, 客户: 0, 说: `已接手 ${r.项目.length} 个项目`, ...(await 尽力读名单([], r.项目)) };
  }
  const b = await getBusiness();
  // 规则、组织在事务外读（事务占着库的唯一连接，事务里读设置会等到超时）
  const 规则 = await 生效组织规则();
  await 钉住老签约();

  // 11-13 起「项目 → 离职交接」发起的（交一位客户 / 交一个项目 / 全部交给）：照当场交的老规矩转，转不了的跳过并说清
  if (h.kind === "离职" && ["客户", "项目", "全部", 分线全部].includes(h.way ?? "")) {
    const 整批 = await 整批或不做(() => 确认离职交接(me, h));
    if (!整批.ok) return { ok: false, error: 整批.超 };
    if (!整批.值) return { ok: false, error: 已处理 };
    if ("跨线" in 整批.值) {
      // 1212A-70f：写入同一事务里判到跨线（事务外那道闸之后线又被改了）：整笔没写，交接还在等确认；通知发起人，和事务外那道一样
      await notify([...new Set([h.byUserId, h.fromUserId])].filter((u) => u !== me.id), { kind: "交接", title: `${me.name} 现在接不了你发起的离职交接（跨业务线）：${整批.值.跨线}。请改接手人或撤回`, link: "/customers", key: `handover:${h.id}:跨线:${me.id}` }).catch((e) => console.warn("[通知] 跨线拒收没发出：", e));
      return { ok: false, error: `你现在接不了这笔离职交接（${await 点名打过码(整批.值.跨线, 整批.值.点, me.id)}）；交接还在等确认，已通知发起人改接手人或撤回` };
    }
    const r = 整批.值;
    const 从 = await 读原负责人名(h.fromUserId);
    const 渠道名 = await 交接渠道名(r.分).catch(() => ({}));
    await 尽力("写审计", () => recordAudit({
      user: me, action: "handover", entity: "User", entityId: h.fromUserId,
      summary: `确认接手离职成员「${从}」的交接：${r.段 || "没有转成的"}` + (r.跳过 ? `（${r.跳过}在交接期间已退回公海、换了人或结束了，没转）` : "") + (r.留别线 ? `；${留别线话(r.留别线)}` : ""),
      detail: { ...附记, 留别线: r.留别线 ?? 0, 交接: h.id, way: h.way, from: h.fromUserId, to: me.id, 发起人: h.byUserId, 客户: r.客户, 项目: r.项目, 跳过: r.跳过, ...(r.分 ? { 待办: r.分.待办.length, 计划: r.分.计划.length, 线索: r.分.线索.length, 渠道: r.分.渠道.length, 主渠道: r.分.主渠道.length, 渠道清单: r.分.渠道, 主渠道清单: r.分.主渠道, ...渠道名 } : {}) },
    }));
    if (r.改线?.length) await 尽力("写审计", () => 记确认线审计(me, h.id, 从, r.改线!, h.byUserId));
    // 随客户带走了在职同事待分配的项目：事务提交了告诉这位同事（E-339）
    if (r.同事待分配.length) await 尽力("带走待分配通知", () => 离职带走待分配通知(h.fromUserId, me.id, r.同事待分配));
    await 尽力("交接通知", () => 交接通知(me, h.id, "已确认", undefined, r.客户, { 段: r.段, 跳过: r.跳过 }, undefined, undefined, 附.附言));
    await 客户历史口.告诉接手人退回的开票(me.id, r);
    刷新();
    try { revalidatePath("/projects/handover"); } catch (e) { console.error("[确认交接] 刷新缓存失败（客户已转成，只记日志）", e); }
    const 说 = r.段 ? `已接手 ${r.段}` : "这笔交接里的都在交接期间已被处理（退回公海、换了人或结束了），没有转到你名下";
    const 留话 = r.留别线 ? `；${留别线话(r.留别线)}` : "";
    return { ok: true, 客户: r.客户.length, 说: (r.段 && r.跳过 ? `${说}；另有 ${r.跳过}在交接期间已被处理，没转` : 说) + 留话, ...(await 尽力读名单(r.客户, r.项目)) };
  }

  if (h.kind === "离职") {
    const 方式: 停用方式 = (停用方式们 as readonly string[]).includes(h.way ?? "") ? (h.way as 停用方式) : "转交";
    const 记分配 = await 规则开着("线索分配");
    // 持有上限和转在同一个事务里（M-公海-18）：先记下接手人名下原有几个，全部转完再数，超了抛错整笔回滚，交接还是待确认
    const 同事待分配: 同事待分配条[] = [];
    let 录音项目: string[] = [];
    const 整批 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
      同事待分配.length = 0; // 重试时清掉上一轮收的
      if (!(await 了结(tx, h.id, "已确认", me))) return null;
      const 起 = await 持有上限起点(tx, 规则, me.id);
      const 分 = await 停用分拣(tx, h.fromUserId, 方式, true);
      const 项目 = await 离职转给接手人(tx, 分, h.fromUserId, me.id, h.byUserId, 记分配, 同事待分配);
      // 发起到确认之间又该进公海的（方式 = 公海），这时一起放
      录音项目 = await 离职放进公海(tx, 分, h.byUserId);
      // 企业版卡点：确认了才跟着转给接手人；项目在公海里的回看板
      await 交接卡点(tx, h.fromUserId, me.id, h.byUserId, 分.进公海项目);
      await 整批核上限(tx, 起, "交接", 确认超上限尾);
      // 老行确认也在客户备注留一行（客户 11-13：别「悄悄转过去没人知道」）
      await 留交接备注(tx, 分.客户, h.fromUserId, me.id, h.byUserId);
      return { 分, 项目 };
    }, { timeout: 30_000 })));
    if (!整批.ok) return { ok: false, error: 整批.超 };
    if (!整批.值) return { ok: false, error: 已处理 };
    const { 分, 项目 } = 整批.值;
    await 人退回录音通知(h.byUserId, 录音项目); // T-1173：放进公海是发起人选的
    await 尽力("进公海挂靠通知", () => 进公海挂靠通知(分.进公海客户)); // 进公海关掉的挂靠申请，事务提交了再通知申请人（P-挂靠-01 / 02）
    if (同事待分配.length) await 尽力("带走待分配通知", () => 离职带走待分配通知(h.fromUserId, me.id, 同事待分配)); // E-339
    const 从 = await 读原负责人名(h.fromUserId);
    await 尽力("写审计", () => recordAudit({
      user: me, action: "deactivate", entity: "User", entityId: h.fromUserId,
      summary: `确认接手离职成员「${从}」的交接：${分.客户.length} 位${b.customer}、${分.商机.length} 个进行中商机、` +
        `${分.计划.length + 分.待办.length} 条没完成的计划和待办、${分.线索.length} 条线索、${分.渠道.length} 个渠道` + (项目.length ? `、${项目.length} 个项目` : ""),
      detail: { ...附记, 交接: h.id, userId: h.fromUserId, transferToId: me.id, 方式, 客户: 分.客户, 商机: 分.商机, 待办: 分.待办, 计划: 分.计划, 线索: 分.线索, 渠道: 分.渠道, 项目, 进公海客户: 分.进公海客户, 进公海项目: 分.进公海项目 },
    }));
    await 尽力("交接通知", () => 交接通知(me, h.id, "已确认", undefined, 分.客户, undefined, undefined, undefined, 附.附言));
    await 客户历史口.告诉接手人退回的开票(me.id, { 客户: 分.客户, 项目 });
    刷新();
    return { ok: true, 客户: 分.客户.length, ...(await 尽力读名单(分.客户, 项目)) };
  }

  const ids = 读ids(h.customerIds);
  // 待分配期间建的人不能转让（P-转-21、29M）：他自己发起的这笔，确认那一刻客户下他还占着待分配项目就不生效；交接留在待确认，分配后他再发起。
  // 只看他本人发起的（byUserId = fromUserId）：上级发起的老转让交接不受这条管
  if (h.byUserId === h.fromUserId && (await 待分配占位的客户(prisma, h.fromUserId, ids)).size) return { ok: false, error: 待分配转让不能生效 };
  // 发起之后名下线索进了验证（X-77）：先不确认，验证走完或撤回验证再来；交接留在待确认
  const 验 = await 客户有验证中线索(prisma, (await 分段查(ids, (段) => 看全部(() => prisma.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId }, select: { id: true } })))).map((c) => c.id));
  if (验) return { ok: false, error: 验 };
  const org = await 权限组织();
  // 改客户负责人、名下的活和项目跟着走、核持有上限，一个事务做完（M-公海-18，11-11）：超了整笔回滚，交接还是待确认、什么都没转
  const 整批 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
    // 名单以事务里这一刻为准：上面读完之后，离职交接可能从这笔旧转让里去掉了几位（离职前了结旧转让），去掉的不归接手人
    const 现行 = await tx.entHandover.findUnique({ where: { id: h.id }, select: { customerIds: true, counts: true } });
    const 名单 = 读ids(现行?.customerIds ?? "[]");
    // 12-22 审查 M5：交出人名下这几位客户（或名下随客户走的项目）上有转让异议还在「待裁定」的，不能再转；裁定后再确认，交接留在待确认。
    // 查在事务里、了结之前（拦下就什么都不写）；只查此刻还归交出人的（已换了人的本来就不转）。离职交接（上面两条分支）照常放行：人走了总要有人接，撤回时转手工退回（口径 B3 默认）
    const 名下 = await 分段查(名单, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId }, select: { ...显名列, pool: { select: { customerId: true } } } }));
    // 整批查一次（交接几十上百位时不逐位各查一次）；命中了才逐位找第一个，名字用在拦话里
    if (名下.length && (await 客户有未裁定异议(tx, 名下.map((c) => c.id)))) {
      for (const c of 名下) {
        const 拦 = await 客户有未裁定异议(tx, [c.id]);
        if (拦) return { 名: { 字: 公海名打码(客户显名(c), !!c.pool), 编号: c.id }, 话: `「${公海名打码(客户显名(c), !!c.pool)}」有${拦.includes("合并异议") ? "合并" : "转让"}异议待裁定；交接留在待确认，裁定后再确认` };
      }
    }
    // 1212A-70f：判线和写入在同一个事务里（了结之前判，挡了一行不写；组织事务外读好）；事务外那道（上面，会通知发起人）是提前拦
    // 只判此刻还归交出人的（已换人 / 进公海的下面照旧跳过，不拦确认，1212A-70i）
    const 点: { 字?: string; 编号?: string } = {};
    const 改线: 线确认[] | null = org ? await 旧单跨线(tx, org, me.id, { ...单, customerIds: 名单 }) : [];
    if (改线 === null) return { 名: undefined, 话: `你现在接不了这笔交接（${单.lineConfirm ? "客户的业务线变过了" : 旧单要确认话}）；交接还在等确认，请发起人撤回后重新发起` };
    const 原跨线 = org && !改线.length ? await 交接跨线挡(me.id, h.fromUserId, { 客户: 名单, 项目: 读ids(h.projectIds), 还归: h.fromUserId }, tx, org, 点) : null;
    const 跨线 = 原跨线 === null ? null : 换成本人话(原跨线, true);
    if (跨线) return { 名: 点.编号 ? (点 as { 字: string; 编号: string }) : undefined, 话: `你现在接不了这笔交接（${跨线}）；交接还在等确认，请发起人改接手人或撤回` };
    if (起态 === 待审核 && !(await 过审(tx, h.id, me.id, 审))) return null;
    if (!(await 了结(tx, h.id, "已确认", me))) return null;
    const 起 = await 持有上限起点(tx, 规则, me.id);
    // 交接期间进了公海的不转（11-03 完成度 C3-2）：转了负责人是接手人、人却在公海里，他看不到也领不到
    const 还归他 = (await 分段查(名单, (段) => tx.customer.findMany({ where: { id: { in: 段 }, salesOwnerId: h.fromUserId, pool: null }, select: { id: true } }))).map((c) => c.id);
    try { await 写确认线(tx, 改线); } catch (e) { throw e instanceof 线已变 ? new 整批超上限(线变过话) : e; }
    for (const 段 of 分片(还归他)) await tx.customer.updateMany({ where: { id: { in: 段 } }, data: { salesOwnerId: me.id } });
    // 名下的活、项目跟着走，每位记一行换负责人（操作人记发起的那位：是他定的转给谁）
    const 换 = 还归他.map((customerId) => ({ customerId, 旧: h.fromUserId })), 原归 = h.keepInTeam ? await 原归项目(tx, 换) : null;
    const 带 = await 带走并记下在事务里(tx, 换, me.id, h.byUserId, "assign", org, { 已确认的项目: (改线 ?? []).filter((x) => x.种 === "项目").map((x) => x.id) });
    await 整批核上限(tx, 起, "交接", 确认超上限尾);
    const 进组 = 原归 ? await 按人留组(tx, 原归, 带.记下.项目 ?? [], h.byUserId) : [];
    return { 进组, 换: 还归他, 带, 名单, 改线, 去掉: 去掉过的(现行?.counts ?? "") };
  }, { timeout: 30_000 })));
  if (!整批.ok) return { ok: false, error: 整批.超 };
  if (!整批.值) return { ok: false, error: 已处理 };
  if ("话" in 整批.值 && 整批.值.话 !== undefined) { const { 话, 名 } = 整批.值 as { 话: string; 名?: { 字: string; 编号: string } }; return { ok: false, error: await 点名打过码(话, 名 ?? {}, me.id) }; } // 拦话里的客户名按看的人打：在 看全部 和事务外认人
  const { 进组, 换, 名单, 去掉, 改线, 带: { 数, 记下, 没转成, 留下, 同事待分配 } } = 整批.值;
  // 转客户带走了同事的项目（待分配的、在推的）：事务提交了才告诉这位同事（P-转-19）
  if (同事待分配.length) await 尽力("同事待分配通知", () => 同事待分配随客户通知(h.byUserId, me.id, 同事待分配));
  // 确认后又被别人改走的不算接手（带走并记下 什么都没动）
  const 转成了 = 换.filter((id) => !没转成.includes(id));
  const 从 = await 读原负责人名(h.fromUserId);
  await 尽力("写审计", () => recordAudit({
    user: me, action: "assign", entity: "Customer", targets: { ids: 转成了 },
    summary: `确认接手「${从}」转来的 ${转成了.length} 名${b.customer}，销售负责人改为「${me.name}」` + (名单.length > 转成了.length ? `（${名单.length - 转成了.length} 名在交接期间已换了人或进了公海，没动）` : ""),
    detail: { ...附记, 交接: h.id, ids: 转成了, salesOwnerId: me.id, 原负责人: 转成了.map((id) => ({ id, salesOwnerId: h.fromUserId })), 带走: 数, 带过来: 记下, ...(改线.length ? { 改线: 改线.map((x) => ({ 种: x.种, id: x.id, 原线: x.原线, 新线: x.新线 })), 确认人: me.id } : {}), ...(进组.length ? { 进项目组: 进组 } : {}) },
  }));
  await 尽力("交接通知", () => 交接通知(me, h.id, "已确认", 留下, 转成了, undefined, undefined, undefined, 附.附言));
  await 客户历史口.告诉接手人退回的开票(me.id, { 客户: 转成了 });
  刷新();
  return { ok: true, 客户: 转成了.length, ...(await 尽力读名单(转成了)), ...(await 少转了(me.id, [...去掉, ...名单], 转成了)) };
}

/** 待审核 → 待确认，带着条件改：和撤回、驳回、另一位审核人同时点只成一个 */
export async function 过审(db: Pick<Prisma.TransactionClient, "entHandover">, id: string, 审核人: string, 审?: 过审条件): Promise<boolean> {
  const r = await db.entHandover.updateMany({
    where: { id, status: 待审核, ...(审 ? { toUserId: 审.接手人, lineConfirm: 审.原确认 } : {}) },
    data: { status: 待确认, reviewerId: 审核人, reviewedAt: new Date(), ...(审 && 审.新确认 !== 审.原确认 ? { lineConfirm: 审.新确认 } : {}) },
  });
  return r.count === 1;
}
