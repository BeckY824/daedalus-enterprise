"use server";

import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 不在了 } from "@/lib/not-there";
import { prisma, defaultClient } from "@/lib/prisma";
import { 同事的客户, 教练可建项目 } from "@/lib/team-scope";
import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 能给客户建项目 } from "@/lib/biz-core/permissions";
import { 权限组织 } from "@/lib/biz-core/org";
import { 记沟通卡没项目话 } from "@/lib/enterprise/pool-follow-reason";
import { 可记沟通项目们, type 可记项目 } from "@/lib/biz-core/follow-needs-project";
import { 读沟通判定须知, type 沟通判定须知 } from "@/lib/enterprise/meaningless-follow";
import { 按客户打过码 } from "@/lib/biz-core/name-mask";
import { 读客户复制上一条 } from "@/lib/enterprise/copy-hint";

/**
 * 记沟通那几处（完成计划小框、首页 AI 记沟通卡）问：这位客户我能挂沟通的在推项目、我能不能新建项目；顺带无意义沟通的判定须知（F-052）。
 * 不是企业版 项目们 = null（照旧不挂项目）
 */
export async function 沟通可选项目(customerId: string, 计划id?: string | null): Promise<{
  ok: true; 项目们: 可记项目[] | null; 能建项目: boolean; 判定?: 沟通判定须知; /** 名下有项目、只是都在公海 / 都结束了时那一句（T-0849，X³ 记沟通卡用）；没有 = 照旧「还没有项目」 */ 没项目话?: string;
  /** 售后回访（11-25）：我能记售后回访的交付结清项目，另列一组（客户在公海时为空）；选了它保存带 售后回访: true。不自动挂 */
  售后?: 可记项目[];
  /**
   * 给了 计划id（完成跟进计划小框）：这条计划是售后回访排的（afterSaleProjectId）时那个项目——还在 售后 里 = 默认选中它、带标记；
   * 计划带着项目但已核不过（项目已不是交付结清 / 删了 / 客户进了公海 / 我记不了）= 售后计划失效，框里退回普通选法、提示一句；没带 = 都不给
   */
  计划售后项目?: string; 售后计划失效?: true;
} | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要记哪位客户？" };
    if (!有规矩("客户")) return { ok: true, 项目们: null, 能建项目: false };
    if (await 别线公海只读(me, customerId)) return { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    const 计划 = typeof 计划id === "string" && 计划id
      ? prisma.followPlan.findFirst({ where: { id: 计划id, customerId }, select: { afterSaleProjectId: true } })
      : Promise.resolve(null);
    const [们, 判定, 那条计划] = await Promise.all([可记沟通项目们(me, customerId), 读沟通判定须知(), 计划]);
    const 计划项目 = 那条计划?.afterSaleProjectId ?? null; const 计划还能记 = !!计划项目 && 们.售后.some((x) => x.id === 计划项目);
    const 能建项目 = 能给客户建项目(me, await 权限组织(), (await 同事的客户(defaultClient, customerId)) && !(await 教练可建项目(defaultClient, customerId))); const 没项目话 = await 记沟通卡没项目话(me, customerId, 们, 能建项目);
    // 判定（F-052）：无意义沟通开关和占位词表，框里那一行提示用（首页 AI 卡不另调动作）
    return 按客户打过码({
      ok: true as const, 项目们: 们.可记, 能建项目, 判定, 售后: 们.售后, ...(没项目话 ? { 没项目话 } : {}),
      ...(计划还能记 ? { 计划售后项目: 计划项目! } : 计划项目 ? { 售后计划失效: true as const } : {}),
    }, customerId);
  } catch (e) { return 不在了(e); }
}

/**
 * 客户页记沟通的框打开时问一次（E-843 状态条与固化逐字一致）：同客户「上一条」沟通的内容，口径和保存时服务端 记重复标记 完全一致
 * （同一个找法：按写入时间、新口径不限作者、跳过任务 / 提醒 / 同号留痕 / 已删）。框里本地比一字不差，说出和固化同一句「和同客户上一条一字不差（复制），不算」。
 * 权限：客户我看得到才给（查客户走限定层，看不到 = 说不在了）；没有可比的一条（没有上一条、老口径下超 24 小时）= null
 */
export async function 读同客户上一条(customerId: string, 内容: string): Promise<{ ok: true; 复制: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (await 别线公海只读(me, customerId)) return { ok: false, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
    return await 读客户复制上一条(me, customerId, 内容);
  } catch (e) { return 不在了(e); }
}
