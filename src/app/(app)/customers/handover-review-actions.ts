"use server";

/** 企业版移交审核（T-1752）：审核通过、审核驳回两个动作（从 handover-actions.ts 拆出） */
import { 读附言, 附言尾 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 审核人们 } from "@/lib/enterprise/handover-review";
import { 是项目单, 移交几个, 移交名单, 移交审计, 移交物, 移交落点 } from "@/lib/enterprise/handover-object";
import { 客户冷却问题, 项目冷却问题 } from "@/lib/enterprise/return-cooldown-db";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 点名打过码 } from "@/lib/enterprise/name-mask";
import { 有规矩 } from "@/lib/house-rules";
import { 交接分出后只能销售 } from "@/lib/enterprise/owner-sales-only";
import { 交接跨线挡 } from "@/lib/enterprise/handover-line-confirm";
import { 旧单跨线, 旧单要确认话, 线变过话 } from "@/lib/enterprise/cross-line-transfer";
import { 权限组织 } from "@/lib/enterprise/org";
import { 拒绝原因上限 } from "@/lib/enterprise/merge-request-words";
import { 算市场转客户 } from "@/lib/enterprise/market-transfer";
import { 待审核, 读ids } from "@/lib/enterprise/handover-db";
import { 确认超上限尾 } from "@/lib/enterprise/offboard-handover";
import { 公海分不给话 } from "@/lib/enterprise/permissions";
import { 交接通知 } from "@/lib/enterprise/notice-sources"; import { 交接客户名 } from "@/lib/enterprise/handover-names";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { notify } from "@/lib/enterprise/notify";
import { 接手, 过审, 尽力, 刷新, 已处理, type 结果 } from "./handover-accept";
import { 审核改线, 记审核改线, type 改线项 } from "@/lib/enterprise/handover-review-line";

const 审过了 = "这条已经处理过了，刷新看看";
const 换人了 = "接手人换过了，刷新再审";

/** 审核两个动作共同的门：先认人（不是审核人的一律同一句），再看单子还在不在待审核 */
async function 审核门(me: { id: string }, id: string) {
  if (!有规矩("移交") || typeof id !== "string" || !id) return { 错: 审过了 };
  const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id } }));
  const org = await 权限组织();
  if (!h || h.kind !== "转让" || !org) return { 错: 审过了 };
  if (!(await 审核人们(org, h)).includes(me.id)) return { 错: "只有这笔移交的审核人能审" };
  if (h.status !== 待审核) return { 错: 审过了 };
  return { h, org };
}

/** 审核通过那一刻接手人接不接得了：和他确认时的闸同一批（持有上限留到确认时核）。接得了 = null */
async function 接手人接不了(me: Awaited<ReturnType<typeof requireUser>>, h: { kind: string; toUserId: string; byUserId: string; fromUserId: string; customerIds: string; projectIds: string; lineConfirm: string | null }, org: NonNullable<Awaited<ReturnType<typeof 权限组织>>>): Promise<string | null> {
  const to = h.toUserId;
  if (!(await prisma.user.findUnique({ where: { id: to }, select: { active: true } }))?.active) return "该成员已停用";
  const 单 = { fromUserId: h.fromUserId, customerIds: 读ids(h.customerIds), projectIds: 读ids(h.projectIds), lineConfirm: h.lineConfirm, 项目单: 是项目单(h) };
  const 不行 = 公海分不给话(me, org, to) ?? (await 回收暂停问题(to, undefined, "主动"))
    ?? (await 交接分出后只能销售(to, { 客户: 单.customerIds, 项目: 单.projectIds }))
    ?? (await 客户冷却问题(单.customerIds, to, h.byUserId, undefined, false))
    ?? (单.项目单 ? await 项目冷却问题(单.projectIds, to, h.byUserId, undefined, false) : null);
  if (不行) return 不行;
  const 已确认线 = await 旧单跨线(prisma, org, to, 单);
  if (已确认线 === null) return 单.lineConfirm ? 线变过话.replace("客户", 移交物(h)) : 旧单要确认话;
  if (已确认线.length) return null;
  const 点: { 字?: string; 编号?: string } = {};
  const 跨线 = await 交接跨线挡(to, h.fromUserId, { 客户: 单.customerIds, 项目: 单.projectIds, 还归: h.fromUserId }, undefined, undefined, 点);
  return 跨线 ? 点名打过码(跨线, 点, me.id) : null;
}

const 审核已读 = (id: string) => prisma.entNotice.updateMany({ where: { dedupeKey: `handover:${id}:审核`, readAt: null }, data: { readAt: new Date() } });

/** 审核人接手走的是确认那段：拦话里「等确认 / 改接手人」换成待审核单能做的事 */
const 改成待审核的话 = (话: string) => 话
  .replace("交接还在等确认", "单子仍待审核")
  .replace("请发起人改接手人或撤回", "请发起人撤回后重新发起")
  .replace("交接留在待确认，裁定后再确认", "单子仍待审核，裁定后再审")
  .replace(确认超上限尾, "单子仍待审核；先推进或退回一些再审，或者请发起人撤回后重新发起");

/** 审核通过（T-1752）：变待确认、通知接手人；审核人自己就是接手人的，通过即接手 */
export async function 审核通过交接(id: string, 看到的接手人: string, 改线?: 改线项[], 附言?: string): Promise<结果> {
  const me = await requireUser();
  const 门 = await 审核门(me, id);
  if (!门.h) return { ok: false, error: 门.错 };
  const { h, org } = 门;
  const 附 = 读附言(附言);
  if (!附.ok) return { ok: false, error: 附.error };
  if (看到的接手人 !== h.toUserId) return { ok: false, error: 换人了 };
  const 改 = 审核改线(h.lineConfirm, 改线);
  if (!改) return { ok: false, error: "刷新再审" };
  const 审 = { 接手人: h.toUserId, 原确认: h.lineConfirm, 新确认: 改.新确认 };
  const 改后 = { ...h, lineConfirm: 改.新确认 };
  if (h.toUserId === me.id) {
    // 审核人就是接手人：先过一遍不发通知的闸。确认那一套的话和通知叫人「改接手人」，待审核的单子改不了
    const 接不了 = await 接手人接不了(me, 改后, org);
    if (接不了) return { ok: false, error: `你现在接不了这笔移交（${接不了}）；单子仍待审核` };
    const r = await 接手(me, h.id, 待审核, 审, 附.附言);
    if (r.ok) {
      await 尽力("审核通知已读", () => 审核已读(h.id));
      await 记审核改线(me, h, 改.改了, true);
    }
    else if (r.error === 已处理) return { ok: false, error: 审过了 };
    return r.ok ? r : { ok: false, error: 改成待审核的话(r.error) };
  }
  const 不行 = await 接手人接不了(me, 改后, org);
  if (不行) return { ok: false, error: `接手人现在接不了这笔移交（${不行}）；单子仍待审核` };
  if (!(await 看全部(() => 过审(prisma, h.id, me.id, 审)))) return { ok: false, error: 审过了 };
  const ids = 读ids(h.customerIds);
  await 尽力("写审计", () => recordAudit({
    user: me, action: "assign", ...移交审计(h),
    summary: `审核通过移交申请（${移交几个(h)}），等接手人确认后才换${是项目单(h) ? "" : "销售"}负责人`,
    detail: { 交接: h.id, 审核: "通过", fromUserId: h.fromUserId, toUserId: h.toUserId, ...移交名单(h), ...(附.附言 ? { 附言: 附.附言 } : {}) },
  }));
  await 尽力("审核通知已读", () => 审核已读(h.id));
  await 记审核改线(me, h, 改.改了);
  // 市场转销售（P-转-10）：接手人确认前就要知道客户上还有多少活留在原负责人手里
  const 算市场 = 算市场转客户(org, { salesOwnerId: h.fromUserId, pool: null }, h.toUserId);
  const 发起人 = (await prisma.user.findUnique({ where: { id: h.byUserId }, select: { name: true } }))?.name ?? h.byUserId;
  // 换来换去又换回同一位的：TA 那条「等你确认」重新标未读（唯一键挡着不会再记一条）
  await 尽力("交接通知重标未读", () => prisma.entNotice.updateMany({ where: { userId: h.toUserId, dedupeKey: `handover:${h.id}:发起` }, data: { readAt: null } }));
  await 尽力("交接通知", () => 交接通知({ id: h.byUserId, name: 发起人 }, h.id, "发起", 算市场 ? ids.map((customerId) => ({ customerId, 原: h.fromUserId })) : undefined));
  // 审核通过原本不通知申请人：写了附言才发这一条（T-1853）
  if (附.附言) await 尽力("附言通知", () => notify([h.byUserId].filter((x) => x !== me.id), {
    kind: "交接",
    title: `${me.name} 审核通过了移交申请`,
    body: `等接手人确认后才换${是项目单(h) ? "" : "销售"}负责人。${附言尾(通知文字打码(附.附言))}`,
    link: 移交落点(h, h.byUserId),
    key: `handover:${h.id}:审核通过`,
  }));
  刷新();
  return { ok: true, 客户: 0 };
}

/** 审核驳回（T-1752）：变已驳回，归属一处不动，通知发起人；理由必填 */
export async function 审核驳回交接(id: string, 理由: string, 看到的接手人: string): Promise<结果> {
  const me = await requireUser();
  const 门 = await 审核门(me, id);
  if (!门.h) return { ok: false, error: 门.错 };
  const { h } = 门;
  if (看到的接手人 !== h.toUserId) return { ok: false, error: 换人了 };
  const 因 = typeof 理由 === "string" ? 理由.trim() : "";
  if (!因) return { ok: false, error: "请写驳回理由" };
  if (因.length > 拒绝原因上限) return { ok: false, error: `驳回理由最多 ${拒绝原因上限} 字` };
  const 现在 = new Date();
  const r = await 看全部(() => prisma.entHandover.updateMany({ where: { id: h.id, status: 待审核, toUserId: h.toUserId }, data: { status: "已驳回", reviewerId: me.id, reviewedAt: 现在, doneAt: 现在, doneById: me.id } }));
  if (r.count !== 1) return { ok: false, error: 审过了 };
  const ids = 读ids(h.customerIds);
  await 尽力("写审计", () => recordAudit({
    user: me, action: "assign", ...移交审计(h),
    summary: `驳回移交申请（${移交几个(h)}），数据留在原负责人名下`,
    detail: { 交接: h.id, 审核: "驳回", fromUserId: h.fromUserId, toUserId: h.toUserId, ...移交名单(h), 原因: 因 },
  }));
  await 尽力("审核通知已读", () => 审核已读(h.id));
  await 尽力("驳回通知", async () => notify([h.byUserId].filter((u) => u !== me.id), {
    kind: "交接", title: `${me.name} 驳回了你的移交申请${await 交接客户名(ids)}`, body: `${移交物(h)}仍在原负责人名下。理由：${因}`, link: 移交落点(h, h.byUserId), key: `handover:${h.id}:已驳回`,
  }));
  刷新();
  return { ok: true, 客户: 0 };
}
