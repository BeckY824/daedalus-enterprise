/**
 * 退款单的前半程（T-1056）：负责人或财务登记、财务退回、发起人或现负责人撤回。确认、作废、撤销确认在 refund-db.ts。
 * 能退多少沿用 读能退（只能退多收的部分），在等确认的单先占掉。日志和通知不写金额。总开关关着全部拒。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读人员 } from "@/lib/pack-read";
import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";
import { 到卡, 退款卡落点 } from "@/lib/project/proof-card";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 取消类别, 已取消项目 } from "@/lib/project/finance-board/states";
import { 能核取消 } from "@/packs/finance/lib/board/cancel-pending";
import { 看得到金额 } from "@/packs/finance/lib/fee-values";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 按身份写, 按单办, 看不到项目话 } from "@/packs/finance/lib/board/write";
import { 看全部 } from "@/lib/team-scope";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 分 } from "@/packs/finance/lib/board/money";
import { 原到账编号 } from "@/packs/finance/lib/board/money";
import { 查同款退款, 同款退款话, type 同款退款 } from "@/packs/finance/lib/board/refund-dup";
import { 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 读能退, 缺话 } from "@/packs/finance/lib/board/stage-view-db";
import { 退款话, type 退款操作人 } from "@/packs/finance/lib/board/refund-db";
import { 退款办结 } from "@/packs/finance/lib/board/notice-settle-finance";
import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 打得开的 } from "@/lib/project/finance-board/visible";

const prisma = 包库("财务");

type Tx = 包库型<"财务">;
type 结果 = { ok: true; projectId: string } | { ok: false; error: string; 同款?: 同款退款 };
const 拒 = (error: string) => ({ ok: false as const, error });
export const 登记话 = {
  只登记: "只有项目负责人、财务和系统管理员能登记退款",
  只财务退回: "只有财务和系统管理员能退回退款单",
  只发起人: "只有登记的人和项目现在的负责人能撤回",
  金额不对: "退款金额要大于 0",
  币种不对: "币种要和那笔到账一样",
  平台单: "平台单不在这里退款",
  超了: "超过了现在能退的金额",
  别单在等: "超过了现在能退的金额：已经有退款单在等财务确认，占着这份多收",
  登记过: "这笔已经登记过一张退款，等财务确认，不会再多出一张",
  变更不对: "这次合同变更不能用来退款，刷新再看",
  先核: "先请财务核留下多少",
  别人先点: "已经被别人处理了，刷新看看",
} as const;

export type 退款申请 = { paymentId?: unknown; amount?: unknown; currency?: unknown; reason?: unknown; contractChangeId?: unknown; /** 点过「照记」：看过的那几张同款单的 id（refund-dup.ts） */ 照记?: unknown };

const 理原因 = (x: unknown): string | null => { const s = typeof x === "string" ? x.trim() : ""; return s && [...s].length <= 200 ? s : null; };
/** 这次改合同是往下减钱的 */
export const 是减款 = (c: { kind: string; oldAmount: number | null; newAmount: number | null }): boolean =>
  c.kind === "作废" || (c.kind === "补充协议" ? (c.newAmount ?? 0) < 0 : c.newAmount != null && c.oldAmount != null && c.newAmount < c.oldAmount);
export { 取消类别, 已取消项目 };

const 记日志 = (tx: Tx, me: 退款操作人, action: string, p: { id: string; name: string }, 话: string, 记: object, at: Date) =>
  记操作("财务", tx, { userId: me.id, userName: me.name, action, entity: "Project", entityId: p.id, at, summary: `${话}（${p.name}）`, detail: JSON.stringify(记) });

async function 发(收: () => Promise<string[]>, n: Parameters<typeof notify>[1]) {
  try { await notify(await 收(), n); } catch (e) { console.warn("[退款] 通知没发出：", e); }
}
export async function 发起退款(me: 退款操作人, projectId: string, x: 退款申请, 现在: Date = new Date()): Promise<结果> {
  if (!财务板块开着()) return 拒(退款话.关着);
  const org = await 权限组织();
  const id = String(projectId ?? "");
  if (!(await 看得到金额(me, org, id))) return 拒(看不到项目话);
  const 财 = 能办("财务", me, org);
  const amount = typeof x?.amount === "number" && Number.isFinite(x.amount) && 分(x.amount) > 0 ? 分(x.amount) / 100 : null;
  if (amount == null) return 拒(登记话.金额不对);
  const reason = 理原因(x.reason);
  if (!reason) return 拒(退款话.要原因);
  const paymentId = String(x.paymentId ?? ""), currency = String(x.currency ?? "");
  const 变更id = typeof x.contractChangeId === "string" && x.contractChangeId ? x.contractChangeId : null;
  const 老 = await 老单吗(id);
  let 单号 = "";
  const 做 = () => 查完再写(async (tx): Promise<结果> => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id }, select: { id: true, name: true, ownerId: true, pooledAt: true, deletedAt: true, result: true, exceptionCategoryId: true } });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (p.pooledAt) return 拒(退款话.公海);
    if (!财 && p.ownerId !== me.id) return 拒(登记话.只登记);
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: id }, select: { platformOrder: true, cancelStatus: true } });
    if (f?.platformOrder) return 拒(登记话.平台单);
    const 款 = await tx.entProjectPayment.findFirst({ where: { id: 原到账编号(paymentId), projectId: id, confirmedAt: { not: null } }, select: { currency: true } });
    if (!款) return 拒(退款话.到账没确认);
    if (款.currency !== currency) return 拒(登记话.币种不对);
    if (变更id) {
      const c = await tx.entContractChange.findFirst({ where: { id: 变更id, projectId: id, status: "已生效" }, select: { kind: true, oldAmount: true, newAmount: true } });
      if (!c || !是减款(c)) return 拒(登记话.变更不对);
    }
    const 占 = await tx.entRefund.findMany({ where: { projectId: id, status: "待确认" }, select: { id: true, paymentId: true, amount: true, currency: true, byUserId: true, createdAt: true } });
    const 盖 = await 读能退(tx, id, 老);
    const 能 = 盖?.({ paymentId, amount, currency }, 占) ?? "不够";
    if (能 !== "够") {
      // 这笔到账已经有单在等：没那几张就够、且金额一样或一分不剩了 = 重复点；别的照旧说超了
      const 在等 = 占.filter((x) => 原到账编号(x.paymentId) === 原到账编号(paymentId));
      const 重复 = 能 === "不够" && 在等.length > 0 && 盖?.({ paymentId, amount, currency }, 占.filter((x) => !在等.includes(x))) === "够"
        && (在等.some((x) => 分(x.amount) === 分(amount)) || 盖({ paymentId, amount: 0.01, currency }, 占) !== "够");
      // 换了另一笔到账点同一份多收：说明已经有单在等
      const 别单 = 能 === "不够" && !在等.length && 占.length > 0 && 盖?.({ paymentId, amount, currency }) === "够";
      if (能 === "不够" && p.result === "丢单" && f?.cancelStatus !== "已核" && await 能核取消(id, tx)) return 拒(登记话.先核);
      return 拒(重复 ? 登记话.登记过 : 别单 ? 登记话.别单在等 : 能 === "不够" ? 登记话.超了 : 缺话(能)!);
    }
    const 同款 = await 查同款退款(tx, 占, { paymentId, amount }, x.照记);
    if (同款) return { ok: false, error: 同款退款话(同款), 同款 };
    const kind = 变更id ? "减合同" : 已取消项目(p) || f?.cancelStatus === "已核" ? "取消订单" : "退多付";
    const r = await tx.entRefund.create({ data: { projectId: id, kind, paymentId, contractChangeId: 变更id, amount, currency, reason, byUserId: me.id } });
    单号 = r.id;
    await 记日志(tx, me, "refund-request", p, "登记了一笔退款，等财务确认", { 退款单: r.id, 回款: 原到账编号(paymentId) }, 现在);
    return { ok: true, projectId: id };
  });
  const r = await (财 ? 按身份写("财务", me, org, 做, [id]) : 做());
  if (r.ok) await 取消后对一下(id, 现在);
  if (r.ok) {
    let 收: string[] = [];
    try { 收 = (await 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), id, 现在)).filter((u) => u !== me.id); } catch (e) { console.warn("[退款] 收件人没读成：", e); }
    for (const 组 of 按财务页分(org, 收, `/projects/${id}`, "待办", `退款:${单号}`)) await 发(async () => 组.人们, { kind: "财务待办", title: "有一笔退款等确认", body: 组.直达 ? "请到财务页处理。" : "请到项目页查看。", link: 组.link, key: `refund-new:${单号}` });
  }
  return r;
}

/** 退回（财务和系统管理员）、撤回（登记的人、项目现在的负责人）：都只动待确认的单 */
async function 结掉(me: 退款操作人, refundId: string, x: { 状态: "已退回" | "已撤回"; 原因: string | null; 现在: Date }): Promise<结果 & { 发起人?: string; 单号?: string; 项目名?: string }> {
  if (!财务板块开着()) return 拒(退款话.关着);
  const org = await 权限组织();
  const 财 = 能办("财务", me, org);
  const 退回 = x.状态 === "已退回";
  if (退回 && !财) return 拒(登记话.只财务退回);
  if (退回 && !x.原因) return 拒(退款话.要原因);
  const id = String(refundId ?? "");
  const 读单 = () => prisma.entRefund.findUnique({ where: { id }, select: { projectId: true, byUserId: true, project: { select: { name: true, deletedAt: true, ownerId: true } } } });
  const 单0 = await (财 ? 看全部(读单) : 读单());
  if (!单0) return 拒(退款话.不在);
  if (!退回 && 单0.byUserId !== me.id && 单0.project.ownerId !== me.id) return 拒(登记话.只发起人);
  // 退回是财务办交到手里的单，看不看得到项目都能办；撤回是登记人、负责人自己的动作，照旧要看得到
  if (单0.project.deletedAt || (!退回 && !(await 看得到金额(me, org, 单0.projectId)))) return 拒(看不到项目话);
  const 做 = () => 查完再写(async (tx): Promise<结果> => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: 单0.projectId }, select: { id: true, name: true, pooledAt: true, deletedAt: true } });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (p.pooledAt) return 拒(退款话.公海);
    const n = (await tx.entRefund.updateMany({ where: { id, projectId: p.id, status: "待确认" }, data: { status: x.状态, ...(x.原因 ? { returnReason: x.原因 } : {}) } })).count;
    if (n !== 1) return 拒(登记话.别人先点);
    await 记日志(tx, me, 退回 ? "refund-return" : "refund-withdraw", p, 退回 ? "退回了一张退款单" : "撤回了一张退款单", { 退款单: id, ...(x.原因 ? { 原因: x.原因 } : {}) }, x.现在);
    return { ok: true, projectId: p.id };
  });
  const r = await (财 ? 按单办(me, org, 单0.projectId, () => 看全部(做)) : 做());
  if (r.ok) { await 退款办结(id); await 取消后对一下(r.projectId, x.现在); }
  return r.ok ? { ...r, 发起人: 单0.byUserId, 单号: id, 项目名: 单0.project.name } : r;
}

export async function 退回退款(me: 退款操作人, refundId: string, 原因: unknown, 现在: Date = new Date()): Promise<结果> {
  const r = await 结掉(me, refundId, { 状态: "已退回", 原因: 理原因(原因), 现在 });
  // 登记的人可能已经不管这个项目了：打得开的才带项目名和原因（T-1545）
  const 登 = r.ok && r.发起人 !== me.id ? await 读人员("财务").user.findUnique({ where: { id: r.发起人! }, select: { id: true, name: true, role: true } }) : null;
  const 带名 = !!登 && r.ok && (await 打得开的(await 权限组织(), [登], r.projectId)).length > 0;
  if (r.ok) await 发(async () => [r.发起人!].filter((u) => u !== me.id), { kind: "财务待办", title: 带名 ? `项目「${r.项目名}」你登记的退款被财务退回` : "你登记的退款被财务退回", body: 带名 ? `原因：${理原因(原因)}。请到项目页查看。` : "这个项目现在由别人负责。", link: 带名 ? 到卡(r.projectId, 退款卡落点) : null, key: `refund-return:${r.单号}` });
  return r.ok ? { ok: true, projectId: r.projectId } : r;
}

export async function 撤回退款(me: 退款操作人, refundId: string, 现在: Date = new Date()): Promise<结果> {
  const r = await 结掉(me, refundId, { 状态: "已撤回", 原因: null, 现在 });
  return r.ok ? { ok: true, projectId: r.projectId } : r;
}
