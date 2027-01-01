"use server";

/**
 * 冷项目三选一的写（1213A-cold180）：只管登录、开关、刷新，规矩在 lib/enterprise/cold-choice.ts。
 * 结束 / 放回走现有的 终止项目进程 / 放回项目公海（权限、必填原因、切换视图只读、额度 / 审批都在那边，不另写一套），继续跟顺延 30 天（最多 3 次）。
 * 开关（冷项目三选一开关）没开：直接拒、不查库。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 新功能开着 } from "@/lib/capability";
import { 冷项目三选一开关, 读三选一卡, 冷项目继续跟, 记三选一, 结束写法of } from "@/lib/enterprise/cold-choice";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { recordAudit } from "@/lib/audit";
import { 记放回留痕 } from "@/lib/enterprise/pool-release-trace";
import { 项目放回公海通知 } from "@/lib/enterprise/notice-sources";
import { 收原因, 收手写, 项目退回缺原因 } from "@/lib/biz-core/reason-write";
import { 看全部 } from "@/lib/team-scope";
import { 终止项目进程 } from "@/actions/project-actions";

/**
 * 三选一入口的「放回公海」：直接进公海、不限量、不要审批（E-990 二，客户原话），只在这个入口、只对够三选一档的冷项目（调用前已用 读三选一卡 核过）。
 * 其余照现有放回走（权限、阶段、联系方式、复核、留痕、通知）：只跳过每日额度 / 待审批这一步（放回公海 的 跳过限额）；别的放回入口规则不变。
 * 放回的事务里再核「负责人仍是我、仍到档」，并在放回台账记一行「三选一放回」（退回记录查得到条数，不占别的入口的额度）。
 * 每次照记日志：这里一条「把项目放回线索公海」（同现有放回），三选一动作再记一条三选一审计（调用处）。
 */
async function 三选一放回(me: Awaited<ReturnType<typeof requireUser>>, projectId: string, 原因: string | null, 读于: Date) {
  const 缺 = await 项目退回缺原因(原因);
  if (缺) return { ok: false as const, error: 缺 };
  const 轮 = await prisma.entProjectCold.findUnique({ where: { projectId }, select: { coldDay: true, deferCount: true, deferNext: true } });
  const 原负责人 = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true, customerId: true, name: true } })).catch(() => null);
  const r = await 放回公海(me, projectId, 原因, { 跳过限额: true, 三选一: { 读于, 轮 } });
  if (!r.ok || "待审批" in r) return { ok: false as const, error: r.ok ? "退回没有成功，刷新看看" : r.error };
  if (原负责人) {
    const 选 = await 收原因("recycle", "项目退公海", 原因).catch(() => null);
    await 记放回留痕(me, [{ 类: "Project", id: projectId, 客户id: 原负责人.customerId, 原负责人: 原负责人.ownerId || null, 名: 原负责人.name }], 选?.ok ? 选.值 : null).catch(() => null);
  }
  const 选了 = typeof 原因 === "string" && 原因.trim() ? 原因.trim() : null;
  await recordAudit({ user: me, action: "update", entity: "Project", entityId: projectId, summary: `把项目「${原负责人?.name ?? ""}」退回线索公海${选了 ? `（${选了}）` : ""}`, detail: { 冷项目三选一: true, ...(选了 ? { 回收原因: 选了 } : {}) } });
  await 项目放回公海通知(me, projectId, 选了);
  return r;
}

const 没开 = { ok: false as const, error: "冷项目三选一还没有开通" };

export async function 冷项目三选一(projectId: string, 选: "结束项目" | "放回公海" | "继续跟", 附?: { 备注?: string | null; 原因?: string | null; 无效原因?: string | null; 凭证?: string | null } | null) {
  try {
    const me = await requireUser();
    if (!新功能开着(冷项目三选一开关)) return 没开;
    const 读于 = new Date();
    const 卡 = await 读三选一卡(String(projectId ?? ""), me.id, 读于);
    // 继续跟：卡不出了可能是另一个标签页刚选过，交给 冷项目继续跟 回「刚刚已经选过了」
    if (!卡 && 选 === "继续跟") { const r0 = await 冷项目继续跟(me, projectId); return r0; }
    if (!卡) return { ok: false as const, error: "这个项目现在不用三选一，刷新看看" };
    if (卡.不能点原因) return { ok: false as const, error: 卡.不能点原因 };
    if (!卡.能选) return { ok: false as const, error: "只有项目负责人能选，换人跟请用项目转让" };
    // 成了话：终止项目进程 回的那句（送了复核 / 已结束），界面照它提示
    let r: { ok: boolean; error?: string; 成了话?: string };
    if (选 === "继续跟") r = await 冷项目继续跟(me, projectId);
    else if (选 === "结束项目") {
      // 照「判无效」那一支：无效原因必选（字典 invalid）
      if (!(typeof 附?.无效原因 === "string" && 附.无效原因.trim())) return { ok: false as const, error: 收手写() ? "请写明原因" : "请选无效原因" };
      const 终 = await 终止项目进程(projectId, { 备注: 附?.备注 ?? null, 无效原因: 附.无效原因, 凭证: 附?.凭证 ?? null });
      r = 终;
      // 市场建的线索只是送了复核、项目没结束：照实记（T-0884）
      if (终.ok) await 记三选一(me, projectId, 结束写法of("送复核" in 终 ? 终.送复核 : undefined)).catch(() => {});
    } else if (选 === "放回公海") {
      r = await 三选一放回(me, projectId, 附?.原因 ?? null, 读于);
      if (r.ok) await 记三选一(me, projectId, "放回公海").catch(() => {});
    } else return { ok: false as const, error: "没有这个选项" };
    if (r.ok) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
      revalidatePath("/projects");
      revalidatePath(`/projects/${projectId}`);
      if (p?.customerId) revalidatePath(`/customers/${p.customerId}`);
    }
    return r;
  } catch (e) { return 不在了(e); }
}
