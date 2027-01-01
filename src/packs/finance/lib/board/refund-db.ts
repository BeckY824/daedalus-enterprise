/**
 * 退款单的后半程（T-1074）：撤销回款确认时怎么办、确认、作废、撤销确认。建单在 stage-db.ts 的 退多收。
 * 确认只减实收、不动应收，原到账行不改；日志和给负责人的通知不写金额。总开关关着全部拒。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读人员 } from "@/lib/pack-read";
import { 到卡, 退款卡落点 } from "@/lib/project/proof-card";
import { 金额改过话, type 看到的钱 } from "@/lib/project/finance-board/states";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import { 财务板块写, 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 能撤销结算确认, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { notify } from "@/lib/enterprise/notify";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 读附言, 附言尾 } from "@/lib/enterprise/reject-reason";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 按单办, 看不到项目话, 公海话 } from "@/packs/finance/lib/board/write";
import { 老单吗, 重冲付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 读能退, 缺话 } from "@/packs/finance/lib/board/stage-view-db";
import { 原到账编号 } from "@/packs/finance/lib/board/money";
import { 退款办结, 退款恢复 } from "@/packs/finance/lib/board/notice-settle-finance";
import { 发项目通知 } from "@/packs/finance/lib/board/owner-notify";
import { 告诉收到过的人 } from "@/packs/finance/lib/board/told-correction";
import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";

const prisma = 包库("财务");

export const 退款话 = {
  关着: "财务板块没打开",
  只财务确认: "只有财务和系统管理员能确认退款",
  只财务作废: "只有财务和系统管理员能作废退款单",
  只管理员撤: "只有系统管理员能撤销退款确认",
  不在: "这张退款单不在了",
  公海: 公海话,
  处理过: "这张退款单已经处理过了，刷新看看",
  没确认: "这张退款单还没确认，不用撤销",
  到账没确认: "这笔回款没有确认，不能退款",
  不够: "现在的多收不够退这张单，请作废后按现在的数重新登记",
  要原因: "要写原因（200 字以内）",
  随回款: "对应回款撤销了确认",
  不够盖: "撤销回款确认后多收不够退这张单",
  结算不够盖: "结算确认后多收不够退这张单",
  撤结不够盖: "撤销结算后多收不够退这张单",
  已退过: "这笔回款名下有已经确认的退款，不能撤销确认；要先请系统管理员撤销那笔退款确认",
} as const;

export type 退款操作人 = 谁 & { name: string };
type Tx = 包库型<"财务">;
type 结果 = { ok: true; projectId: string } | { ok: false; error: string };
const 拒 = (error: string) => ({ ok: false as const, error });
type 项目 = { id: string; name: string };

async function 记日志(tx: Tx, me: 退款操作人, action: string, p: 项目, 话: string, 记: object, at: Date) {
  await 记操作("财务", tx, { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, at, summary: `${话}（${p.name}）`, detail: JSON.stringify(记) });
}

export const 有已确认退款 = async (tx: Tx, projectId: string, paymentId: string): Promise<boolean> =>
  (await tx.entRefund.findMany({ where: { projectId, status: "已确认" }, select: { paymentId: true } })).some((r) => 原到账编号(r.paymentId) === paymentId);

/**
 * 待确认的单按登记先后占现在的多收，占不下的整张作废，回这些单号（要通知财务）。
 * 算不出（缺汇率、平台单、没应收）就不猜，留着；确认那一步会再拦
 */
async function 理待退(tx: Tx, me: 退款操作人, p: 项目, 老: boolean, 原因: string, 现在: Date): Promise<string[]> {
  const 待 = await tx.entRefund.findMany({ where: { projectId: p.id, status: "待确认" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!待.length) return [];
  const 能退 = await 读能退(tx, p.id, 老);
  if (!能退) return [];
  const 占 = [] as typeof 待, 盖不住: string[] = [];
  for (const r of 待) {
    if (能退(r, 占) === "不够") 盖不住.push(r.id);
    else 占.push(r);
  }
  // 财务的业务角色是只读管理员，结算确认那一笔事务本身写不了退款单：身份各入口已判过，这里只放开这一单
  await 财务板块写("财务", [p.id], () => 作废们(tx, me, p, 盖不住, 原因, 现在));
  return 盖不住;
}

async function 作废们(tx: Tx, me: 退款操作人, p: 项目, ids: readonly string[], 原因: string, 现在: Date) {
  for (const id of ids) {
    await tx.entRefund.updateMany({ where: { id, projectId: p.id, status: "待确认" }, data: { status: "已撤回", returnReason: 原因 } });
    await 记日志(tx, me, "refund-void", p, "作废了一张待确认退款单", { 退款单: id, 原因 }, 现在);
  }
}

/** 撤销一笔回款确认的同一事务里调（回款行已经撤了）：这笔名下待确认的单一起作废，别的盖不住才作废 */
export async function 撤销后理退款(tx: Tx, me: 退款操作人, p: 项目, paymentId: string, 老: boolean, 现在: Date): Promise<string[]> {
  const 随 = (await tx.entRefund.findMany({ where: { projectId: p.id, status: "待确认" }, select: { id: true, paymentId: true } })).filter((r) => 原到账编号(r.paymentId) === paymentId);
  await 作废们(tx, me, p, 随.map((r) => r.id), 退款话.随回款, 现在);
  return 理待退(tx, me, p, 老, 退款话.不够盖, 现在);
}

/** 结算确认的同一事务里调：结算前登记的待确认单，还盖得住的留着 */
export const 结算后理退款 = (tx: Tx, me: 退款操作人, p: 项目, 老: boolean, 现在: Date): Promise<string[]> => 理待退(tx, me, p, 老, 退款话.结算不够盖, 现在);

/**
 * 撤销结算确认的同一事务里调：结算期间登记的待确认单盖不住的作废；因那次结算确认作废的单再恢复成待确认，恢复前按现在的数核一次，
 * 盖不住的留着作废。两种盖不住的单号都回（通知财务）。
 * 人手作废的、别的原因作废的不在 ids 里或原因对不上，不动
 */
export async function 撤结后恢复退款(tx: Tx, me: 退款操作人, p: 项目, ids: readonly string[], 老: boolean, 现在: Date, 回来了: string[] = []): Promise<string[]> {
  const 新废 = await 理待退(tx, me, p, 老, 退款话.撤结不够盖, 现在);
  if (!ids.length) return 新废;
  const 全 = await tx.entRefund.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 能退 = await 读能退(tx, p.id, 老);
  const 占 = 全.filter((r) => r.status === "待确认"), 盖不住: string[] = [];
  await 财务板块写("财务", [p.id], async () => {
    for (const r of 全) {
      if (!ids.includes(r.id) || r.status !== "已撤回" || r.returnReason !== 退款话.结算不够盖) continue;
      const 在 = await tx.entProjectPayment.findFirst({ where: { id: 原到账编号(r.paymentId), projectId: p.id, confirmedAt: { not: null } }, select: { id: true } });
      if (!在 || 能退?.(r, 占) === "不够") { 盖不住.push(r.id); continue; }
      占.push(r);
      回来了.push(r.id);
      await tx.entRefund.updateMany({ where: { id: r.id, projectId: p.id, status: "已撤回" }, data: { status: "待确认", returnReason: null } });
      await 记日志(tx, me, "refund-restore", p, "撤销结算，作废的退款单恢复待确认", { 退款单: r.id }, 现在);
    }
  });
  return [...新废, ...盖不住];
}

async function 发(收: () => Promise<(string | null)[]>, n: Parameters<typeof notify>[1]) {
  try { await notify(await 收(), n); } catch (e) { console.warn("[退款] 通知没发出：", e); }
}

/** 通知财务：只写单号，不带项目名（项目名常带客户名） */
export async function 通知作废(projectId: string, ids: readonly string[], 事: "撤销回款确认" | "结算确认" | "撤销结算" = "撤销回款确认"): Promise<void> {
  const org = await 权限组织();
  await 发(async () => 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), projectId), {
    kind: "财务待办", title: "有待确认退款单被作废", body: `${事}后多收不够，退款单 ${ids.join("、")} ${事 === "撤销结算" ? "是作废状态" : "已作废"}，还要退的按现在的数重新登记。`, link: 到卡(projectId, 退款卡落点), key: `refund-void:${事 === "撤销结算" ? "撤结:" : ""}${ids.join(",")}`,
  });
}

/** 三个动作共用：判开关和身份 → 查单 → 财务写段里一个事务。改状态都带原状态，两人同时点只成一次 */
async function 办(
  me: 退款操作人, refundId: string, 能: (org: 组织 | null) => boolean, 不能话: string,
  做: (tx: Tx, 单: NonNullable<Awaited<ReturnType<Tx["entRefund"]["findUnique"]>>>, p: 项目 & { ownerId: string }, 老: boolean) => Promise<string | null>,
): Promise<结果> {
  if (!财务板块开着()) return 拒(退款话.关着);
  const org = await 权限组织();
  if (!能(org)) return 拒(不能话);
  const id = String(refundId ?? "");
  const 单0 = await 看全部(() => prisma.entRefund.findUnique({ where: { id }, select: { projectId: true, project: { select: { deletedAt: true } } } }));
  if (!单0) return 拒(退款话.不在);
  if (单0.project.deletedAt) return 拒(看不到项目话);
  const 老 = await 老单吗(单0.projectId);
  return 按单办(me, org, 单0.projectId, () => 查完再写((tx) => 看全部(async (): Promise<结果> => {
    const 单 = await tx.entRefund.findUnique({ where: { id } });
    if (!单) return 拒(退款话.不在);
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: 单.projectId }, select: { id: true, name: true, ownerId: true, pooledAt: true, deletedAt: true } });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (p.pooledAt) return 拒(退款话.公海);
    const 错 = await 做(tx, 单, p, 老);
    return 错 ? 拒(错) : { ok: true, projectId: p.id };
  })));
}

/** 确认退款：财务和系统管理员。确认那一刻重算多收，不够就拒 */
export async function 确认退款(me: 退款操作人, refundId: string, 现在: Date = new Date(), 看到的?: 看到的钱, 附言?: unknown): Promise<结果> {
  let 负责人 = "", 单号 = "", 项目名 = "", 登记人 = "", 说 = "";
  const r = await 办(me, refundId, (org) => 能办("财务", me, org), 退款话.只财务确认, async (tx, 单, p, 老) => {
    if (单.status !== "待确认") return 退款话.处理过;
    const 附 = 读附言(附言);
    if (!附.ok) return 附.error;
    if (看到的 && (看到的.金额 !== 单.amount || 看到的.币种 !== 单.currency)) return 金额改过话;
    if (!(await tx.entProjectPayment.findFirst({ where: { id: 原到账编号(单.paymentId), projectId: p.id, confirmedAt: { not: null } }, select: { id: true } }))) return 退款话.到账没确认;
    const 能 = (await 读能退(tx, p.id, 老))?.(单) ?? "不够";
    if (能 !== "够") return 能 === "不够" ? 退款话.不够 : 缺话(能)!;
    if ((await tx.entRefund.updateMany({ where: { id: 单.id, projectId: p.id, status: "待确认" }, data: { status: "已确认", confirmedById: me.id, confirmedAt: 现在 } })).count !== 1) return 退款话.处理过;
    await 记日志(tx, me, "refund-confirm", p, "确认了一笔退款", { 退款单: 单.id, 回款: 单.paymentId, ...(附.附言 ? { 附言: 附.附言 } : {}) }, 现在);
    负责人 = p.ownerId; 单号 = 单.id; 项目名 = p.name; 登记人 = 单.byUserId; 说 = 附.附言;
    return null;
  });
  if (r.ok) {
    await 退款办结(单号);
    await 重冲付款阶段(me, r.projectId);
    await 取消后对一下(r.projectId, 现在);
    await 发项目通知({ id: r.projectId, ownerId: 负责人 }, [负责人], { kind: "财务待办", title: `项目「${项目名}」有一笔退款已确认`, body: `请到项目页查看。${附言尾(通知文字打码(说))}`, link: 到卡(r.projectId, 退款卡落点), key: `refund-confirm:${单号}:${现在.getTime()}` });
    // 登记的人不是负责人也不是本人：原来不发，写了附言才发一条；打不开项目的照旧不发
    if (说 && 登记人 !== me.id && 登记人 !== 负责人) {
      const 登 = await 读人员("财务").user.findFirst({ where: { id: 登记人, active: true }, select: { id: true, name: true, role: true } });
      if (登 && (await 打得开的(await 权限组织(), [登], r.projectId)).length > 0) await 发(async () => [登.id], { kind: "财务待办", title: `项目「${项目名}」你登记的退款已确认`, body: `请到项目页查看。${附言尾(通知文字打码(说))}`, link: `/projects/${r.projectId}` });
    }
  }
  return r;
}

const 理原因 = (x: unknown): string | null => { const s = typeof x === "string" ? x.trim() : ""; return s && [...s].length <= 200 ? s : null; };

/** 作废待确认的退款单：财务和系统管理员 */
export async function 作废退款单(me: 退款操作人, refundId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  const 说 = 理原因(原因);
  let 登记人 = "", 项目名 = "";
  const r = await 办(me, refundId, (org) => 能办("财务", me, org), 退款话.只财务作废, async (tx, 单, p) => {
    登记人 = 单.byUserId; 项目名 = p.name;
    if (!说) return 退款话.要原因;
    if ((await tx.entRefund.updateMany({ where: { id: 单.id, projectId: p.id, status: "待确认" }, data: { status: "已撤回", returnReason: 说 } })).count !== 1) return 退款话.处理过;
    await 记日志(tx, me, "refund-void", p, "作废了一张待确认退款单", { 退款单: 单.id, 原因: 说 }, 现在);
    return null;
  });
  if (r.ok) {
    await 退款办结(String(refundId));
    await 取消后对一下(r.projectId, 现在);
    // 和退回一样告诉登记的人（T-1626）；已经打不开这个项目的不带项目名和原因
    const 登 = 登记人 !== me.id ? await 读人员("财务").user.findFirst({ where: { id: 登记人, active: true }, select: { id: true, name: true, role: true } }) : null;
    const 带名 = !!登 && (await 打得开的(await 权限组织(), [登], r.projectId)).length > 0;
    if (登) await 发(async () => [登.id], { kind: "财务待办", title: 带名 ? `项目「${项目名}」你登记的退款被财务作废` : "你登记的退款被财务作废", body: 带名 ? `原因：${说}。还要退的请重新登记。` : "这个项目现在由别人负责。", link: 带名 ? 到卡(r.projectId, 退款卡落点) : null, key: `refund-voided:${String(refundId)}` });
  }
  return r;
}

/** 撤销退款确认：同撤销回款确认，只有系统管理员、原因必填；回到待确认 */
export async function 撤销退款确认(me: 退款操作人, refundId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  const 说 = 理原因(原因);
  let 原确认 = 0, 项目名 = "";
  const r = await 办(me, refundId, (org) => 能撤销结算确认(me, org), 退款话.只管理员撤, async (tx, 单, p) => {
    if (!说) return 退款话.要原因;
    const 赢 = await tx.entRefund.updateMany({ where: { id: 单.id, projectId: p.id, status: "已确认" }, data: { status: "待确认", confirmedById: null, confirmedAt: null } });
    if (赢.count !== 1) return 退款话.没确认;
    await 记日志(tx, me, "refund-revoke", p, "撤销了一笔退款确认", { 退款单: 单.id, 原因: 说, 改前: { 确认人: 单.confirmedById, 确认时刻: 单.confirmedAt?.toISOString() ?? null } }, 现在);
    原确认 = 单.confirmedAt?.getTime() ?? 0; 项目名 = p.name;
    return null;
  });
  if (r.ok) {
    await 退款恢复([String(refundId)]);
    await 重冲付款阶段(me, r.projectId);
    // 告诉过「已确认」的人再告诉一声（T-1545）；键带确认那一刻，再确认、再撤各算各的
    await 告诉收到过的人(`refund-confirm:${String(refundId)}:${原确认}`, r.projectId, me.id, { kind: "财务待办", title: `项目「${项目名}」有一笔退款的确认被撤销了`, body: `原因：${说}。这笔退款回到待财务确认，请到项目页查看。`, link: 到卡(r.projectId, 退款卡落点), key: `refund-unconfirm:${String(refundId)}:${原确认}` });
  }
  return r;
}
