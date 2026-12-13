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
import { 冷项目三选一开关, 读三选一卡, 冷项目继续跟, 记三选一 } from "@/lib/enterprise/cold-choice";
import { 终止项目进程, 放回项目公海 } from "./actions";

const 没开 = { ok: false as const, error: "冷项目三选一还没有开通" };

export async function 冷项目三选一(projectId: string, 选: "结束项目" | "放回公海" | "继续跟", 附?: { 备注?: string | null; 原因?: string | null; 无效原因?: string | null; 凭证?: string | null } | null) {
  try {
    const me = await requireUser();
    if (!新功能开着(冷项目三选一开关)) return 没开;
    const 卡 = await 读三选一卡(String(projectId ?? ""), me.id);
    if (!卡) return { ok: false as const, error: "这个项目现在不用三选一，刷新看看" };
    if (!卡.能选) return { ok: false as const, error: "只有项目负责人能选，换人跟请用项目转让" };
    let r: { ok: boolean };
    if (选 === "继续跟") r = await 冷项目继续跟(me, projectId);
    else if (选 === "结束项目") {
      // 照「判无效」那一支：无效原因必选（字典 invalid）
      if (!(typeof 附?.无效原因 === "string" && 附.无效原因.trim())) return { ok: false as const, error: "请选无效原因" };
      r = await 终止项目进程(projectId, { 备注: 附?.备注 ?? null, 无效原因: 附.无效原因, 凭证: 附?.凭证 ?? null });
      if (r.ok) await 记三选一(me, projectId, "结束项目").catch(() => {});
    } else if (选 === "放回公海") {
      r = await 放回项目公海(projectId, 附?.原因 ?? null);
      if (r.ok) await 记三选一(me, projectId, "放回公海").catch(() => {});
      else if ("待审批" in r && r.待审批) await 记三选一(me, projectId, "放回公海（待上级审批）").catch(() => {});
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
