"use server";

/**
 * 冷项目 180 天三选一的写（E-908）：从 actions.ts 挪出（那边超 600 行）。只管登录、开关、刷新，规矩在 lib/enterprise/cold-project-choice.ts
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 读三选一卡, 冷项目继续跟, 记三选一, 顺延上限 } from "@/lib/enterprise/cold-project-choice";
import { 终止项目进程, 放回项目公海 } from "./actions";

const 没开 = { ok: false as const, error: "项目模式没开：请管理员在「设置 → 业务配置」里打开" };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId: string, customerId?: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

/**
 * 冷项目 180 天三选一（E-908，lib/enterprise/cold-project-choice.ts）：只项目负责人本人能选，上级不能代选；
 * 结束 / 放回走现有的 终止项目进程 / 放回项目公海（权限、E-612 额度、必填原因照旧），继续跟顺延 30 天（最多 3 次）。成功后记一条三选一审计，次日汇总只通知直属上级
 */
export async function 冷项目三选一(projectId: string, 选: "结束项目" | "放回公海" | "继续跟", 附?: { 备注?: string | null; 原因?: string | null; 无效原因?: string | null; 凭证?: string | null } | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 卡 = await 读三选一卡(String(projectId ?? ""), me.id);
    if (!卡) return { ok: false as const, error: "这个项目现在不用三选一，刷新看看" };
    if (!卡.能选) return { ok: false as const, error: "只有项目负责人能选，换人跟请用项目转让" };
    if (选 === "继续跟") {
      const r = await 冷项目继续跟(me, projectId);
      if (r.ok) { const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } }); 刷新项目(projectId, p?.customerId); }
      return r;
    }
    if (卡.等审批) return { ok: false as const, error: "已选放回，等上级审批" };
    if (选 === "结束项目") {
      // 照「判无效」那一支（ProjectDetail 判无效）：无效原因必选（字典 invalid，「其他」要写一句），备注只放补充说明，不拿别的原因混用
      if (!(typeof 附?.无效原因 === "string" && 附.无效原因.trim())) return { ok: false as const, error: "请选无效原因" };
      const r = await 终止项目进程(projectId, { 备注: 附?.备注 ?? null, 无效原因: 附.无效原因, 凭证: 附?.凭证 ?? null });
      if (r.ok) await 记三选一(me, projectId, "结束项目", "", 卡.已顺延 >= 顺延上限).catch(() => {});
      return r;
    }
    // 照项目详情「退回公海」那一支：回收原因（字典 recycle）可不选，选了「其他」要写（服务端 放回公海 核）
    const r = await 放回项目公海(projectId, 附?.原因 ?? null);
    if (r.ok) await 记三选一(me, projectId, "放回公海", "", 卡.已顺延 >= 顺延上限).catch(() => {});
    else if ("待审批" in r && r.待审批) await 记三选一(me, projectId, "放回公海（待上级审批）", "", 卡.已顺延 >= 顺延上限).catch(() => {});
    return r;
  } catch (e) { return 不在了(e); }
}
