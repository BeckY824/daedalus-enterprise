"use server";
/**
 * T-0392 首页 AI 确认卡：这位客户有重名 / 很像的几位时，卡上要带编号并列出其余候选（最多 5 位）。
 * 只读；只在企业版有；候选走调用人带范围的 prisma（看不见的不列）。
 * 真换人写入时，applyProposal 会再核一次「换的这位还在候选里、我能看见」。
 */
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 像的客户们 } from "@/lib/enterprise/customer-lookalike";
import { 候选按钮文们 } from "@/lib/enterprise/customer-candidate-label";

export type 候选客户们 = { 本人: string; 候选: { id: string; 文: string }[] };

export async function 取候选客户们(客户id: string): Promise<候选客户们 | null> {
  await requireUser();
  if (!企业版() || typeof 客户id !== "string" || !客户id) return null;
  const ids = await 像的客户们(客户id);
  if (!ids.length) return null; // 没重名：卡上照旧，不多一步
  const 文们 = await 候选按钮文们([客户id, ...ids]);
  return { 本人: 文们[0] ?? "", 候选: ids.map((id, i) => ({ id, 文: 文们[i + 1] ?? "该客户" })) };
}
