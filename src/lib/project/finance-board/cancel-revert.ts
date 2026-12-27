/**
 * 财务确认取消之后，项目离开「异常状态」（改回进行中，或直接改成别的结局如交付结清；只换异常类别不算），通知按实际去向写：
 * 没进过确认过到账的批次 → 当场清掉取消标记和约定留下的金额、通知财务；进了 → 不许改回。
 * 拦在各改节点入口回人话（改节点、历史划转、导入）；清在节点写入收口 改项目节点 里，入口漏拦时那里抛错整笔撤回。板块关着一个库也不读。
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 财务板块开着 } from "./switch";
import { 财务收件人们 } from "./recipients";
import { 财务收件于 } from "./finance-send";
import { 读组织于 } from "@/lib/enterprise/org";
import { 字典of, 结局叫法 } from "../stage-dict";
import { 规整组织规则 } from "../org-rules";

const 异常 = "异常状态";
type 读库 = Pick<Prisma.TransactionClient, "project" | "entProjectFinance" | "entPlatformSettleItem">;

/** 取消已确认、又算进了有确认到账（没作废）的批次 → 那句话；别的 = null */
export async function 算进了(db: Omit<读库, "project">, projectId: string): Promise<string | null> {
  const f = await db.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true } });
  if (f?.cancelStatus !== "已核") return null;
  const 项 = await db.entPlatformSettleItem.findFirst({
    where: { projectId, settle: { status: { not: "已作废" }, receipts: { some: { confirmedAt: { not: null }, voidedAt: null } } } },
    select: { settle: { select: { batchNo: true, platform: true } } },
  });
  return 项 ? `这单已算进结算批次 ${项.settle.batchNo || 项.settle.platform}，先请财务处理` : null;
}

/** 入口用：项目现在是异常状态、要改成别的结局（null = 进行中）时能不能改 */
export async function 取消改回拦(db: 读库, projectId: string, 到结局: unknown): Promise<string | null> {
  if (!财务板块开着() || 到结局 === 异常) return null;
  return 看全部(async () => {
    const p = await db.project.findUnique({ where: { id: projectId }, select: { result: true } });
    return p?.result === 异常 ? 算进了(db, projectId) : null;
  });
}

/** 结束确认框用（T-1215）：财务确认过取消、还留着约定金额——改成别的结局时 改回清取消 会把它清掉 */
export async function 结清会清取消金额(db: 读库, projectId: string): Promise<boolean> {
  if (!财务板块开着()) return false;
  const f = await 看全部(() => db.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelKeepAmount: true } }));
  return f?.cancelStatus === "已核" && (f.cancelKeepAmount ?? 0) > 0;
}

/** 改项目节点 用（项目已经从异常状态写成别的了）：清取消、通知财务 */
export async function 改回清取消(tx: Prisma.TransactionClient, projectId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const f = await tx.entProjectFinance.findUnique({ where: { projectId }, select: { cancelStatus: true, cancelAt: true } });
    if (!f?.cancelStatus) return;
    const 拦 = await 算进了(tx, projectId);
    if (拦) throw new Error(拦);
    await tx.entProjectFinance.update({ where: { projectId }, data: { cancelStatus: null, cancelKeepAmount: null, cancelKeepCurrency: null, cancelById: null, cancelAt: null } });
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true, result: true } });
    // 结局叫法认后台改的出口叫法；在事务里，设置走 tx 读
    const 存 = p?.result ? await tx.setting.findUnique({ where: { key: "orgRules" }, select: { value: true } }) : null;
    let 规则: unknown = null;
    try { 规则 = 存 ? JSON.parse(存.value) : null; } catch { /* 存坏了用默认叫法，不能让改节点整笔撤回 */ }
    const 去向 = p?.result ? `已改到「${结局叫法(p.result, 字典of(true, 规整组织规则(规则, 字典of(true)).阶段.出口叫法))}」` : "又改回进行中";
    const title = 通知文字打码(`项目「${p?.name ?? ""}」取消后${去向}，取消金额已清掉`).slice(0, 200);
    const dedupeKey = `platform-cancel-reopen:${projectId}:${(f.cancelAt ?? 现在).getTime()}`;
    for (const userId of await 财务收件于(tx, await 读组织于(tx), await 财务收件人们(tx), projectId, 现在)) {
      await tx.entNotice.upsert({
        where: { userId_dedupeKey: { userId, dedupeKey } },
        create: { userId, kind: "财务待办", title, body: "请到项目页查看。", link: `/projects/${projectId}`, dedupeKey, feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 },
        update: {},
        select: { id: true },
      });
    }
  });
}
