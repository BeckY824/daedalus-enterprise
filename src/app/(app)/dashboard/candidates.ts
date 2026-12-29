"use server";
/**
 * T-0392 首页 AI 确认卡：这位客户有重名 / 很像的几位时，卡上要带编号并列出其余候选（最多 5 位）。
 * 只读；只在企业版有；候选走调用人带范围的 prisma（看不见的不列）。
 * 真换人写入时，applyProposal 会再核一次「换的这位还在候选里、我能看见」。
 */
import { requireUser } from "@/lib/auth";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 有规矩 } from "@/lib/house-rules";
import { 像的客户们 } from "@/lib/enterprise/customer-lookalike";
import { 候选按钮文们 } from "@/lib/enterprise/customer-candidate-label";
import { 换人核对 } from "@/lib/enterprise/customer-lookalike";
import { 读现值 } from "@/lib/agent/current-values";
import { 号码脱敏器按客户, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 公海客户先领取说 } from "@/lib/enterprise/pool-customer-guard";

export type 候选客户们 = { 本人: string; 候选: { id: string; 文: string }[] };

export async function 取候选客户们(客户id: string): Promise<候选客户们 | null> {
  const 我 = await requireUser();
  if (!有规矩("首页和外壳") || typeof 客户id !== "string" || !客户id) return null;
  const ids = await 像的客户们(客户id);
  if (!ids.length) return null; // 没重名：卡上照旧，不多一步
  const 文们 = await 候选按钮文们([客户id, ...ids], 我);
  return (await 名字打码器()).深({ 本人: 文们[0] ?? "", 候选: ids.map((id, i) => ({ id, 文: 文们[i + 1] ?? "该客户" })) }, 客户id, true);
}

/**
 * T-0392 换人后：卡上旧的「现值」是原来那位的，换人时丢掉；改档案 / 改状态要继续核「出卡后被同事改过」，
 * 所以换人时由服务端取新这位此刻的现值重新带上（先核换的这位还在最初那位的候选里、我看得见；电话打码，同出卡时一样）。
 * 公海里的客户同出卡时一样：改状态 / 改档案先不给现值（名字、备注、电话都不返回），回一句「先领取」，前端不换。
 * 取不到返回 null，前端不换（不带现值的换人写入会在 applyProposal 里被拦）。
 */
export type 换人现值结果 = { 值: Record<string, string> } | { 话: string } | null;
export async function 取换人现值(原: string, 新: string): Promise<换人现值结果> {
  const 我 = await requireUser();
  if (!有规矩("首页和外壳") || typeof 原 !== "string" || typeof 新 !== "string" || !原 || !新) return null;
  if (await 换人核对(原, 新)) return null;
  const 公海 = await 在公海的客户们([新]);
  if (公海.has(新)) {
    const 文 = (await 候选按钮文们([新], 我))[0] ?? "该客户";
    return { 话: 公海客户先领取说(文.split(" · ")[0], "改") };
  }
  const 表 = await 读现值(新);
  if (!表) return null;
  const 号 = (await 号码脱敏器按客户([新]))(新); // 隔级才看得到的客户号码一律藏（T-0527），与出卡时 脱敏客户 同一口径
  return { 值: { ...表, phone: 号(表.phone) } };
}
