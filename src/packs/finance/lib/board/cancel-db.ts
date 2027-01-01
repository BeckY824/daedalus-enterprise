/**
 * 普通单取消（T-1056）：项目转「异常状态」纠纷取消 / 作废后，财务确认留下多少（没约定 = 空，一分不留 = 0），确认后应收按它算。
 * 规矩照 platform-db 的 确认平台单取消；平台单走那一套，这里拒。改回进行中由 cancel-revert.ts 清。
 */
import { 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读项目 } from "@/lib/pack-read";
import { 取消对一下 } from "@/packs/finance/lib/board/todo-notice";
import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 查完再写 } from "@/lib/check-then-write";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 看全部 } from "@/lib/team-scope";
import { 按单办, 看不到项目话, 公海话 } from "@/packs/finance/lib/board/write";
import { 分, 元 } from "@/packs/finance/lib/board/money";
import { 合同格币种, 合同格列, type 项目合同格 } from "@/lib/project/order-amount";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 调平付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 读应收 } from "@/packs/finance/lib/board/stage-receivable";
import { 已取消项目, 登记话 } from "@/packs/finance/lib/board/refund-new";
import { 能核取消 } from "@/packs/finance/lib/board/cancel-pending";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 退款话, type 退款操作人 } from "@/packs/finance/lib/board/refund-db";

const prisma = 包库("财务");

type 结果 = { ok: true; projectId: string } | { ok: false; error: string };
const 拒 = (error: string) => ({ ok: false as const, error });
export const 取消话 = {
  只财务: "只有财务和系统管理员能确认取消",
  没取消: "负责人先把订单转成「异常状态」里的纠纷取消或作废",
  平台单: "平台单在「财务办理」里的平台单上确认取消",
  金额不对: "留下的金额不能小于 0；没约定就空着",
  零要确认: "留下 0 元等于这单一分不留，要清掉请再确认一次",
  清掉要确认: "填一下留下多少；要清成没有点「清掉」",
  超了: "留下的金额不能比订单金额大",
  到账没确认: "还有没确认的到账，先确认或退回",
  没核过: "这一单还没核过取消",
  不用确认: "这一单不用确认取消；要退钱直接登记退款",
} as const;
export type 取消入参 = { keep?: unknown; 清掉?: unknown; 看到留下?: unknown };

/** 空 = 没约定；0 = 约定一分不留（照存 0）；认不出 = undefined */
const 留下 = (v: unknown): number | null | undefined => (v == null ? null : v === 0 ? 0 : typeof v === "number" && Number.isFinite(v) && 分(v) > 0 ? 元(分(v)) : undefined);

/** 这一单按 币 签了多少（分）：结算确认过的按结算金额；没有就生效合同合计，没录合同看合同金额那格；对不上币种 = null，不拿它卡 */
export async function 订单额分(tx: 包库型<"财务">, p: 项目合同格 & { id: string; currency: string; settleStatus: string | null; settleAmount: number | null; settleCurrency: string | null }, 币: string): Promise<number | null> {
  if (结算开着() && p.settleStatus === "已确认" && p.settleAmount != null) return (p.settleCurrency || p.currency) === 币 ? 分(p.settleAmount) : null;
  const 合同们 = await 事务里读("财务", "金额", tx).entProjectContract.findMany({ where: { projectId: p.id, status: "生效", amount: { not: 0 } }, select: { amount: true, currency: true } });
  if (合同们.length) {
    const 同 = 合同们.filter((c) => c.currency === 币);
    return 同.length ? 同.reduce((n, c) => n + 分(c.amount), 0) : null;
  }
  const 格 = 取项目合同金额(p).数;
  return 格 != null && 合同格币种(p) === 币 ? 分(格) : null;
}

async function 改取消(me: 退款操作人, projectId: string, x: 取消入参, 首次: boolean, 现在: Date): Promise<结果> {
  if (!财务板块开着()) return 拒(退款话.关着);
  const org = await 权限组织();
  if (!能办("财务", me, org)) return 拒(取消话.只财务);
  const id = String(projectId ?? "");
  const keep = 留下(x?.keep);
  if (keep === undefined) return 拒(取消话.金额不对);
  if (x.keep === 0 && x.清掉 !== true) return 拒(取消话.零要确认);
  if (!首次 && keep == null && x.清掉 !== true) return 拒(取消话.清掉要确认);
  if (!(await 看全部(() => 读项目("财务").project.findFirst({ where: { id, deletedAt: null }, select: { id: true } })))) return 拒(看不到项目话);
  const r = await 按单办(me, org, id, () => 查完再写((tx) => 看全部(async (): Promise<结果> => {
    // 在事务里读项目：负责人可能刚改回进行中
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id }, select: { id: true, name: true, deletedAt: true, pooledAt: true, result: true, exceptionCategoryId: true, currency: true, settleStatus: true, settleAmount: true, settleCurrency: true, ...合同格列 } });
    if (!p || p.deletedAt) return 拒(看不到项目话);
    if (p.pooledAt) return 拒(公海话);
    const f = await tx.entProjectFinance.findUnique({ where: { projectId: id }, select: { platformOrder: true, cancelStatus: true, cancelKeepAmount: true, cancelKeepCurrency: true } });
    if (f?.platformOrder) return 拒(取消话.平台单);
    if (首次 && !已取消项目(p)) return 拒(取消话.没取消);
    if (首次 && f?.cancelStatus === "已核") return 拒(登记话.别人先点);
    if (首次 && !(await 能核取消(id, tx))) return 拒(取消话.不用确认);
    // 丢单：到账先确认或退回再核（「财务确认」没开时没人能点确认，不拦）
    if (首次 && p.result === "丢单" && 凭证开着() && (await tx.entProjectPayment.count({ where: { projectId: id, confirmedAt: null } }))) return 拒(取消话.到账没确认);
    if (!首次) {
      if (f?.cancelStatus !== "已核") return 拒(取消话.没核过);
      const 看到 = x.看到留下;
      if (看到 !== undefined && (看到 == null ? f.cancelKeepAmount != null : typeof 看到 !== "number" || f.cancelKeepAmount == null || 分(看到) !== 分(f.cancelKeepAmount))) return 拒(登记话.别人先点);
    }
    // 币种跟取消前的应收走；应收几种币时记合同格的币种
    const 原 = await 读应收(tx, id);
    const 行 = !首次 || 原 === "平台单" ? null : 原?.行们;
    const 币 = (首次 ? (行?.length === 1 ? 行[0].币种 : null) : f!.cancelKeepCurrency) || 合同格币种(p);
    // 改的时候应收已经是留下的数了，上限另按合同算
    const 顶 = !keep ? null : await 订单额分(tx, p, 币);
    if (keep && 顶 != null && 分(keep) > 顶) return 拒(取消话.超了);
    const data = { cancelStatus: "已核", cancelKeepAmount: keep, cancelKeepCurrency: keep == null ? null : 币, cancelById: me.id, ...(首次 ? { cancelAt: 现在 } : {}) };
    if (!f) await tx.entProjectFinance.create({ data: { projectId: id, ...data } });
    else if ((await tx.entProjectFinance.updateMany({ where: { projectId: id, cancelStatus: f.cancelStatus, cancelKeepAmount: f.cancelKeepAmount }, data })).count !== 1) return 拒(登记话.别人先点);
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: 首次 ? "project-cancel-confirm" : "project-cancel-keep", entity: "Project", entityId: id, at: 现在, summary: `${首次 ? "确认了订单取消" : "改了订单取消后留下的金额"}（${p.name}）`, detail: JSON.stringify({ 金额: "已隐藏" }) });
    return { ok: true, projectId: id };
  })));
  if (r.ok) await 调平付款阶段(me, id);
  if (r.ok) await 取消对一下(id);
  if (r.ok) await 取消后对一下(id, 现在);
  return r;
}

export const 确认取消 = (me: 退款操作人, projectId: string, x: 取消入参, 现在: Date = new Date()) => 改取消(me, projectId, x, true, 现在);
export const 改留下金额 = (me: 退款操作人, projectId: string, x: 取消入参, 现在: Date = new Date()) => 改取消(me, projectId, x, false, 现在);
