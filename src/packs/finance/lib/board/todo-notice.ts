/** 到账、结算、取消三类财务待办的消息（T-1237）：只发站内；收件 = 能办财务 + 看得到这单，动手的人自己不收。办没办由 notice-live 现读 */
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 存通知, 改通知们 } from "@/lib/pack-write/notice";
import { 事务里读, 读项目 } from "@/lib/pack-read";
import type { 查库 } from "@/packs/finance/lib/board/cancel-pending";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织, 读组织于 } from "@/lib/enterprise/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 启用时间 } from "@/packs/finance/lib/board/settings";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 财务收件, 财务收件于 } from "@/packs/finance/lib/board/finance-send";
import { 是待核取消 } from "@/packs/finance/lib/board/cancel-pending";
import { 平台待核取消们, 平台单卡链, 平台退货对一下 } from "@/packs/finance/lib/board/platform-todo";

const prisma = 包库("财务");

const 能办的 = (org: 组织 | null, 除: string | null) => 指定人们("财务", org).filter((id) => id !== 除 && 能办("财务", { id, role: "" }, org));
const 链 = (类: string, id: string) => `/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`${类}:${id}`)}`;

/** 换财务时超过 20 笔合成的那一条（finance-swap.ts）；没有待确认的了就标已读 */
export const 积压键 = "pay-backlog:";
/** 平时会发提醒、还没确认的回款（条件同 到账待办）；凭证没开或没启用 = null。清积压和换人补发共用 */
export async function 等确认回款条件() {
  const 打开 = await 启用时间();
  return 凭证开着() && 打开 ? { confirmedAt: null, createdAt: { gte: 打开 }, project: 项目不在公海 } : null;
}
export const 等确认批款条件 = { confirmedAt: null, voidedAt: null, settle: { voidedAt: null } };
export async function 清积压(): Promise<void> {
  const 回款 = await 等确认回款条件();
  const n = await 看全部(async () => (回款 ? await prisma.entProjectPayment.count({ where: 回款 }) : 0) + (await prisma.entPlatformReceipt.count({ where: 等确认批款条件 })));
  if (!n) await 标这些已读({ 键: [积压键] });
}

/** 回款记上 / 确认之后调（事务外）：没确认 = 发；确认了 = 标已读。从不抛 */
export async function 到账待办(byId: string, paymentId: string, 现在: Date = new Date(), 只给?: readonly string[]): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const r = await 看全部(() => prisma.entProjectPayment.findUnique({ where: { id: paymentId }, select: { projectId: true, confirmedAt: true, createdAt: true, project: { select: { name: true, pooledAt: true } } } }));
    if (!r) return;
    const key = `pay-confirm:${paymentId}`;
    if (r.confirmedAt) { await 标这些已读({ 键: [key] }); return await 清积压(); }
    const 打开 = await 启用时间();
    if (!凭证开着() || !打开 || r.createdAt < 打开 || r.project.pooledAt) return;
    const org = await 读组织();
    const 收 = await 财务收件(org, 能办的(org, byId), r.projectId, 现在);
    await notify(只给 ? 收.filter((id) => 只给.includes(id)) : 收, { kind: "财务待办", title: `项目「${r.project.name}」有一笔到账等确认`, link: 链("到账", paymentId), key, 不推飞书: true });
  } catch (e) {
    console.warn("[到账待办] 没做成：", e);
  }
}

/** 改项目节点里调（事务里，只用 tx）：刚结清、结算还没确认 = 结算；刚取消、要财务核 = 取消 */
export async function 节点财务待办(tx: 查库, projectId: string, 从: { result: string | null }, 到: { result: string | null }, byId: string, 现在: Date = new Date(), 发 = true): Promise<void> {
  if (!财务板块开着() || 从.result === 到.result) return;
  const 结清 = (r: string | null) => r === "交付结清" || r === "成功交付";
  await 看全部(async () => {
    // 改回进行中 / 换了结局：上一条办不了了，标已读（哪条路改的都算）
    const 过时 = [结清(从.result) && !结清(到.result) ? "settle" : null, 从.result === "异常状态" ? "cancel" : null].filter(Boolean);
    if (从.result === "异常状态") await 改通知们("财务", tx, { dedupeKey: { startsWith: `plat-cancel:${projectId}:` }, readAt: null }, { readAt: 现在 });
    for (const 头 of 过时) await 改通知们("财务", tx, { dedupeKey: { startsWith: `${头}-todo:${projectId}:` }, readAt: null }, { readAt: 现在 });
    // 新消息只给页面上点出来的发：导入、合并、数据迁移批量带出来的一条都不发
    if (!发) return;
    let 类: "结算" | "取消", 话: string;
    const 打开 = await 启用时间(tx);
    if (!打开) return;
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, settleStatus: true, closedAt: true } });
    if (!p) return;
    if (结清(到.result) && !结清(从.result) && p.settleStatus !== "已确认" && p.closedAt && p.closedAt >= 打开) [类, 话] = ["结算", "结清了，结算等确认"];
    else if ((到.result === "异常状态" || 到.result === "丢单") && await 是待核取消(projectId, tx)) [类, 话] = ["取消", 到.result === "丢单" ? "丢单了，收过的钱等财务核" : "取消了，等财务确认"];
    else if (到.result === "异常状态" && (await 平台待核取消们(projectId, tx)).length) [类, 话] = ["取消", "平台单取消了，等财务确认"];
    else return;
    const 平台 = 类 === "取消" && !(await 是待核取消(projectId, tx));
    const org = await 读组织于(tx);
    const dedupeKey = `${平台 ? "plat-cancel" : 类 === "结算" ? "settle-todo" : "cancel-todo"}:${projectId}:${现在.getTime()}`;
    for (const userId of await 财务收件于(tx, org, 能办的(org, byId), projectId, 现在)) {
      await 存通知("财务", tx, {
        where: { userId_dedupeKey: { userId, dedupeKey } }, update: {}, select: { id: true },
        create: { userId, dedupeKey, kind: "财务待办", title: 通知文字打码(`项目「${p.name}」${话}`), body: "", link: 平台 ? 平台单卡链(projectId) : 链(类, projectId), feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
      });
    }
  });
}

/** 结算确认 / 撤销确认之后调：确认了标已读，撤了清回未读。从不抛 */
export async function 结算对一下(projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId }, select: { settleStatus: true } }));
    const 头 = `settle-todo:${projectId}:`;
    if (p?.settleStatus === "已确认") await 标这些已读({ 前缀: [头] });
    else await 改通知们("财务", prisma, { dedupeKey: { startsWith: 头 }, readAt: { not: null } }, { readAt: null });
  } catch (e) {
    console.warn("[结算待办] 没对上：", e);
  }
}

/** 平台批款登记 / 确认 / 作废之后调（事务外）：还等确认 = 发；办了或作废 = 标已读。从不抛 */
export async function 平台到账待办(byId: string, receiptId: string, 只给?: readonly string[]): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const r = await 看全部(() => prisma.entPlatformReceipt.findUnique({ where: { id: receiptId }, select: { confirmedAt: true, voidedAt: true, settle: { select: { platform: true, batchNo: true, voidedAt: true } } } }));
    if (!r) return;
    const key = `plat-pay:${receiptId}`;
    if (r.confirmedAt || r.voidedAt || r.settle.voidedAt) { await 标这些已读({ 键: [key] }); return await 清积压(); }
    // 批款没有单个项目：能办财务的都看得到（同待办页的平台批款行）
    await notify(能办的(await 读组织(), byId).filter((id) => !只给 || 只给.includes(id)), { kind: "财务待办", title: `平台批次「${[r.settle.platform, r.settle.batchNo].filter(Boolean).join(" ")}」有一笔到账等确认`, link: 链("到账", receiptId), key, 不推飞书: true });
  } catch (e) {
    console.warn("[平台到账待办] 没做成：", e);
  }
}

/** 整批作废后：批里各笔到账的消息一起标已读 */
export async function 平台批对一下(settleId: string): Promise<void> {
  if (!财务板块开着()) return;
  const ids = (await 看全部(() => prisma.entPlatformReceipt.findMany({ where: { settleId }, select: { id: true } }))).map((x) => x.id);
  await 标这些已读({ 键: ids.map((id) => `plat-pay:${id}`) });
  await 清积压();
  for (const x of await 看全部(() => prisma.entPlatformSettleItem.findMany({ where: { settleId }, select: { projectId: true } }))) await 平台退货对一下(settleId, x.projectId);
}

/** 取消确认之后调：不用再核了就标已读 */
export async function 取消对一下(projectId: string): Promise<void> {
  if (!财务板块开着() || (await 看全部(() => 是待核取消(projectId)))) return;
  await 标这些已读({ 前缀: [`cancel-todo:${projectId}:`] });
}
