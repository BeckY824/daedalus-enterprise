/**
 * 飞书「撤销这条跟进」的共用段：飞书卡点撤销（feishu-card-action）和「飞书消息页」点撤销（feishu-page-flow）调同一份，
 * 不各写一份：① 核跟进有没有变（还在、没被撤、正文还是我们写的那份、客户没变）；② 真撤销 + 入站行 confirmed → discarded + 终态落「撤销」。
 * 「本人记的、10 分钟内才能撤」那一条在 follow-perm 的 卡片刚记的能撤，两边都先调它。不看真实今天。
 */
import { 读沟通原文 } from "@/lib/pack-read";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import type { 卡片态, 抢到 } from "@/packs/feishu/lib/feishu-card-flow";
import { 退改日, 没退回话 } from "@/packs/feishu/lib/feishu-late-resched-undo";
import { 沟通撤了 } from "@/packs/feishu/lib/feishu-card-trace";

const prisma = 包库("飞书");

export type 撤依赖 = (我: SessionUser, 跟进: { customerId: string; id: string }) => Promise<{ ok: true; 另说?: string } | { ok: false; error: string }>;

/** 这条入站行写出的跟进还没变（行是已写入、跟进还在没软删、正文等于卡上记的写入内容、客户没变）：回跟进行，变了回 null */
export async function 读未变跟进(态: 卡片态, 行: 抢到["行"]) {
  const f = 行.followUpId ? await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId } }) : null;
  if (行.status !== "confirmed" || !f || f.deletedAt || 态.写入内容 === undefined || f.content !== 态.写入内容 || f.customerId !== 行.customerId) return null;
  return f;
}

/** 真撤销这条跟进：成功（或已落库、只是写后刷新没跑成）则入站行转已忽略、卡片态落「撤销」；没撤成回 败 */
export async function 撤这条(入站id: string, 态: 卡片态, 行: 抢到["行"], 我: SessionUser, 撤销?: 撤依赖): Promise<{ 态: 卡片态 } | { 败: string }> {
  const 撤: 撤依赖 = 撤销 ?? (async (_我, f) => {
    const { undoProposal } = await import("@/app/(app)/dashboard/apply");
    return undoProposal({ kind: "add_followup", customerId: f.customerId, id: f.id });
  });
  const r = await 撤(我, { customerId: 行.customerId!, id: 行.followUpId! }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : "没撤成" }));
  let 另说 = r.ok ? r.另说 : undefined;
  if (!r.ok) {
    // 撤销已经落库、只是写后的刷新（revalidatePath）没跑成：不算失败
    // 真撤销是真删：带范围的读读不到（或已软删）都算撤掉了
    const 后 = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId! }, select: { deletedAt: true } });
    if (后 && !后.deletedAt) return { 败: r.error };
    // 上面那种「已落库但回了没成」里，撤沟通的那一步没走到连带退：这里补一次（已退过的不会重复退）
    另说 = await (await import("@/lib/project-core/undo-followup-autofill")).退这条自动填的(我, 行.followUpId!);
  }
  await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入站id, status: "confirmed" }, data: { status: "discarded" } });
  await 沟通撤了(我.id, 入站id);
  // T-1461：点过「改成这个日子」的，下一步日子跟着退；被人改过的不动，只提醒
  if (态.改日?.length && !(await 退改日(我, 态.改日))) 另说 = [另说, 没退回话].filter(Boolean).join("；");
  return { 态: { ...态, 终: "撤销", ...(另说 ? { 撤后话: 另说 } : {}) } };
}
