/**
 * 线索判无效结束后又「改回进程」/ 撤销（T-0885）：验证结果回到终止前那一刻，不停在「无效线索」。
 * 只在收口 改项目节点（node-write.ts）里调，所有改回入口都经过它。
 *
 * 只管「销售初判」判死的（终止进程、初判无效）：市场复核 / 总管理终判判死是终局、改不回来（复核判死拦），项目合并走撤回合并。
 * 判死时那一行被覆盖了，终止前的样子按验证痕（EntLeadVerifyLog）从头重放得出，不新造判定；痕一行不删。
 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 同名们 } from "./stage-dict";

/** 新一轮初判把上一轮的复核、终验、终判都清掉（项目退回去又走到线索验证会再判一次） */
export const 清空 = {
  reviewResult: null, reviewNote: null, reviewedById: null, reviewedAt: null,
  salesAck: null, disputeNote: null, ackedAt: null,
  finalResult: null, finalNote: null, finalById: null, finalAt: null,
};

/** 撤回验证、潜客培育里复核有效后回到「还没验证」的原样（初判那几格都清掉，痕里照留） */
export const 回原样 = { ...清空, verdict: "暂未判定", pending: null, invalidReason: null, verifyNote: null, verifiedById: null, verifiedAt: null };

/** 「还需培育」没写说明时，痕的备注记的是计划内容，前面带这个头：重放时认得出它不是说明（带头之前的旧痕认不出，照原样当说明） */
export const 培育计划头 = "培育计划：";

type 验证格 = { [K in keyof typeof 回原样]: string | Date | null };
type 痕行 = { step: string; verdict: string; reason: string | null; note: string | null; userId: string; at: Date };
/** 会改验证状态的步；市场判定、退回公海前判断只留痕、不动状态，不读 */
const 动状态的步 = ["销售初判", "市场复核", "销售终验", "总管理终判", "销售认领", "撤回验证", "进公海清验证", "项目合并", "撤回项目合并"];

/** 按时间从早到晚（同一刻按 id）：分段查拼起来的痕要再排一遍，重放和「最后一条」都靠这个顺序 */
const 先后 = (a: { at: Date; id: string }, b: { at: Date; id: string }) => a.at.getTime() - b.at.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** 纯函数：按痕从头重放，得出这些痕走完时的验证状态。在潜客(at) = 那一刻项目停不停在潜客培育（同一步在潜客培育里判有效不算有效线索） */
export function 重放验证(痕们: readonly 痕行[], 在潜客: (at: Date) => boolean): 验证格 {
  let 今: 验证格 = { ...回原样 };
  /** 最近一次初判无效之前的样子、合并之前的样子 */
  let 判前: 验证格 | null = null, 并前: 验证格 | null = null;
  for (const h of 痕们) {
    const 有效了 = { verdict: "有效线索", finalResult: "有效线索", pending: null };
    if (h.step === "销售初判") {
      // 上一次初判无效没有下文（没复核、没撤回）又来一次初判 = 当时就判死、后来改回过：从判死之前接着算
      if (判前) 今 = 判前;
      判前 = h.verdict === "无效" ? 今 : null;
      const 初 = { ...清空, verifiedById: h.userId, verifiedAt: h.at, verifyNote: h.verdict === "还需培育" && h.note?.startsWith(培育计划头) ? null : h.note, invalidReason: h.verdict === "无效" ? h.reason : null, pending: null };
      今 = h.verdict === "有效" ? { ...初, ...有效了 } : { ...初, verdict: h.verdict === "无效" ? "初验无效" : "暂未判定" };
      continue;
    }
    if (h.step === "项目合并") { 并前 = 今; continue; }
    if (h.step === "撤回项目合并") { if (并前) 今 = 并前; 并前 = null; continue; }
    判前 = null;
    if (h.step === "撤回验证" || h.step === "进公海清验证") 今 = { ...回原样 };
    else if (h.step === "市场复核") 今 = { ...今, reviewResult: h.verdict, reviewNote: h.note, reviewedById: h.userId, reviewedAt: h.at };
    else if (h.step === "总管理终判") 今 = { ...今, finalNote: h.note, finalById: h.userId, finalAt: h.at };
    else if (h.verdict === "提交异议") 今 = { ...今, salesAck: h.verdict, disputeNote: h.note, ackedAt: h.at };
    else if (h.verdict === "接受复核") 今 = 在潜客(h.at) ? { ...回原样 } : { ...今, salesAck: h.verdict, ackedAt: h.at, ...有效了 };
    else if (h.verdict === "认领继续") 今 = 在潜客(h.at) ? { ...回原样 } : { ...今, ...有效了 };
  }
  // 初判无效没下文、后面也没有新的痕（那次判死改回过，现在又判死，最后一条已由调用方去掉）：同上，从判死之前算
  return 判前 ?? 今;
}

/** 项目从有结局改回进行中：销售初判判死的验证状态回到判死之前。之后有人重新判过的（最后一条痕不是那次初判无效）不动 */
export async function 改回还原验证(tx: Prisma.TransactionClient, projectId: string, 现节点: string): Promise<boolean> {
  if (!有规矩("线索分配")) return false;
  return 看全部(async () => {
    const v = await tx.entLeadVerify.findUnique({ where: { projectId } });
    if (!v || v.pending || v.verdict !== "无效线索" || v.finalResult !== "无效线索") return false;
    const 痕们 = (await 分段查(动状态的步, (段) => tx.entLeadVerifyLog.findMany({ where: { projectId, step: { in: 段 } } }))).sort(先后);
    const 末 = 痕们.at(-1);
    if (!末 || 末.step !== "销售初判" || 末.verdict !== "无效") return false;
    const 节点痕 = await tx.projectNodeLog.findMany({ where: { projectId, fromNode: { not: null } }, orderBy: { at: "asc" }, select: { at: true, fromNode: true } });
    // 那一刻在哪 = 之后第一次节点变更的起点；之后没动过 = 现在这个节点
    const 在潜客 = (at: Date) => 同名们(节点痕.find((n) => n.at > at)?.fromNode ?? 现节点).includes("潜客培育");
    const data = 重放验证(痕们.slice(0, -1), 在潜客) as Prisma.EntLeadVerifyUncheckedUpdateInput;
    await tx.entLeadVerify.update({ where: { projectId }, data });
    return true;
  });
}

/** 撤回导入把结局退回「线索流失」：导入改回时还原掉的那次初判无效也放回去。之后有人重新判过的（最后一条痕不是它）不动 */
export async function 撤回导入放回无效(tx: Prisma.TransactionClient, projectId: string): Promise<void> {
  if (!有规矩("线索分配")) return;
  await 看全部(async () => {
    const v = await tx.entLeadVerify.findUnique({ where: { projectId } });
    if (!v || v.pending || v.verdict === "无效线索") return;
    const 末 = (await 分段查(动状态的步, (段) => tx.entLeadVerifyLog.findMany({ where: { projectId, step: { in: 段 } }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 1 }))).sort(先后).at(-1);
    if (末?.step !== "销售初判" || 末.verdict !== "无效") return;
    await tx.entLeadVerify.update({ where: { projectId }, data: { ...清空, verdict: "无效线索", finalResult: "无效线索", pending: null, invalidReason: 末.reason, verifyNote: 末.note, verifiedById: 末.userId, verifiedAt: 末.at } });
  });
}
