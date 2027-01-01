/**
 * 财务确认取消之后，项目离开「异常状态」（改回进行中，或直接改成别的结局如交付结清；只换异常类别不算），通知按实际去向写：
 * 没进过确认过到账的批次 → 当场清掉取消标记和约定留下的金额、通知财务；进了 → 不许改回。
 * 取消了、没约定留款、净收款为 0 的单另外不能改成「交付结清」（T-1290）。
 * 拦在各改节点入口回人话（改节点、历史划转、导入）；清在节点写入收口 改项目节点 里，入口漏拦时那里抛错整笔撤回。板块关着一个库也不读。
 */
import { 存通知, 改通知们 } from "@/lib/pack-write/notice";
import { 看全部 } from "@/lib/team-scope"; import { 事务里读 } from "@/lib/pack-read";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 财务收件人们 } from "@/packs/finance/lib/board/recipients";
import { 财务收件于 } from "@/packs/finance/lib/board/finance-send";
import { 读组织于 } from "@/lib/enterprise/org";
import { 字典of, 结局叫法, 是交付 } from "@/lib/project-core/stage-dict";
import { 取消类别 } from "@/lib/project/finance-board/states";
import { 分 } from "@/packs/finance/lib/board/money";
import { 规整组织规则 } from "@/lib/project-core/org-rules";
import type { 包库型 } from "@/lib/pack-db";

const 异常 = "异常状态";
type 读库 = Pick<包库型<"财务">, "project" | "entProjectFinance" | "entPlatformSettleItem" | "entProjectPayment" | "entRefund">;

export const 取消退完话 = "这单已经取消、款也退完了，不能改成「交付结清」；取消的单留在异常状态就行";
const 取消未收话 = "这单已经取消，系统里没有登记过到账，不能改成「交付结清」；要是点错了，先改回进行中再结清";
const 取消待退话 = "这单已经取消，退款还在等确认，不能改成「交付结清」；取消的单留在异常状态就行";

/** 取消已确认、又算进了有确认到账（没作废）的批次 → 那句话；别的 = null */
export async function 算进了(db: Pick<读库, "entProjectFinance" | "entPlatformSettleItem">, projectId: string): Promise<string | null> {
  const f = await db.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true } });
  if (f?.cancelStatus !== "已核") return null;
  const 项 = await db.entPlatformSettleItem.findFirst({
    where: { projectId, settle: { status: { not: "已作废" }, receipts: { some: { confirmedAt: { not: null }, voidedAt: null } } } },
    select: { settle: { select: { batchNo: true, platform: true } } },
  });
  return 项 ? `这单已算进结算批次 ${项.settle.batchNo || 项.settle.platform}，先请财务处理` : null;
}

/**
 * 取消的单能不能交付结清（定稿 T-1290）：没约定留下金额（或 0）且净收款为 0 就拦，回那句话；别的 = null。
 * 净收款 = 项目回款 − 退款（待确认的也按已退算），按币种各算，一分没收过也算 0。
 * 平台单的到账记在批次上、不拆到单：批次里有确认过、没作废的到账就当收过钱，不拦。
 */
async function 取消结清话(db: 读库, projectId: string, f: { cancelKeepAmount: number | null } | null): Promise<string | null> {
  if ((f?.cancelKeepAmount ?? 0) > 0) return null;
  if (await db.entPlatformSettleItem.findFirst({ where: { projectId, settle: { status: { not: "已作废" }, receipts: { some: { confirmedAt: { not: null }, voidedAt: null } } } }, select: { id: true } })) return null;
  const 收 = await db.entProjectPayment.findMany({ where: { projectId }, select: { amount: true, currency: true } });
  const 退 = await db.entRefund.findMany({ where: { projectId, status: { in: ["待确认", "已确认"] } }, select: { amount: true, currency: true, status: true } });
  const 净为零 = (扣: typeof 退) => {
    const 剩 = new Map<string, number>();
    for (const x of 收) 剩.set(x.currency, (剩.get(x.currency) ?? 0) + 分(x.amount));
    for (const x of 扣) 剩.set(x.currency, (剩.get(x.currency) ?? 0) - 分(x.amount));
    return [...剩.values()].every((n) => n <= 0);
  };
  if (!净为零(退)) return null;
  if (!收.length) return 取消未收话;
  return 净为零(退.filter((x) => x.status === "已确认")) ? 取消退完话 : 取消待退话;
}

/** 入口用：项目现在是异常状态、要改成别的结局（null = 进行中）时能不能改 */
export async function 取消改回拦(db: 读库, projectId: string, 到结局: unknown): Promise<string | null> {
  if (!财务板块开着() || 到结局 === 异常) return null;
  return 看全部(async () => {
    const p = await 事务里读("财务", "项目", db).project.findUnique({ where: { id: projectId }, select: { result: true, exceptionCategoryId: true } });
    if (p?.result !== 异常) return null;
    if (typeof 到结局 === "string" && 是交付(到结局)) {
      const f = await db.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelKeepAmount: true } });
      if (取消类别.includes(p.exceptionCategoryId ?? "") || f?.cancelStatus === "已核") {
        const 话 = await 取消结清话(db, projectId, f);
        if (话) return 话;
      }
    }
    return 算进了(db, projectId);
  });
}

/** 结束确认框用（T-1215）：财务确认过取消、还留着约定金额——改成别的结局时 改回清取消 会把它清掉 */
export async function 结清会清取消金额(db: 读库, projectId: string): Promise<boolean> {
  if (!财务板块开着()) return false;
  const f = await 看全部(() => db.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelKeepAmount: true } }));
  return f?.cancelStatus === "已核" && (f.cancelKeepAmount ?? 0) > 0;
}

/** 改项目节点 用（项目已经从异常状态写成别的了）：清取消、通知财务 */
export async function 改回清取消(tx: 包库型<"财务">, projectId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelAt: true } });
    if (!f?.cancelStatus) return;
    const 拦 = await 算进了(tx, projectId);
    if (拦) throw new Error(拦);
    await tx.entProjectFinance.update({ where: { projectId }, data: { cancelStatus: null, cancelKeepAmount: null, cancelKeepCurrency: null, cancelById: null, cancelAt: null } });
    // 「请作废票」「请登记退款」不再作数（T-1432）
    await 改通知们("财务", tx, { OR: [{ dedupeKey: { startsWith: `cancel-invoice:${projectId}:` } }, { dedupeKey: { startsWith: `cancel-refund:${projectId}:` } }], readAt: null }, { readAt: 现在 });
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, result: true } });
    // 结局叫法认后台改的出口叫法；在事务里，设置走 tx 读
    let 规则: unknown = null;
    try {
      const 存 = p?.result ? await tx.setting.findUnique({ where: { key: "orgRules" }, select: { value: true } }) : null;
      规则 = 存 ? JSON.parse(存.value) : null;
    } catch (e) {
      // 读不出来按没设规则走（默认叫法），不能让改节点整笔撤回。只记错误类型，不带设置内容
      console.warn("[改回清取消] 组织规则读失败，结局用默认叫法：", e instanceof Error ? e.name : "未知错误");
    }
    const 去向 = p?.result ? `已改到「${结局叫法(p.result, 字典of(true, 规整组织规则(规则, 字典of(true)).阶段.出口叫法))}」` : "又改回进行中";
    const title = 通知文字打码(`项目「${p?.name ?? ""}」取消后${去向}，取消金额已清掉`).slice(0, 200);
    const dedupeKey = `platform-cancel-reopen:${projectId}:${(f.cancelAt ?? 现在).getTime()}`;
    for (const userId of await 财务收件于(tx, await 读组织于(tx), await 财务收件人们(tx), projectId, 现在)) {
      await 存通知("财务", tx, {
        where: { userId_dedupeKey: { userId, dedupeKey } },
        create: { userId, kind: "财务待办", title, body: "请到项目页查看。", link: `/projects/${projectId}`, dedupeKey, feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
        update: {},
        select: { id: true },
      });
    }
  });
}
