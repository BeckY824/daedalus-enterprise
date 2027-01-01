"use server";
import { 带交接痕于 } from "@/lib/enterprise/offboard-trace";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 签约日显示 } from "@/lib/project-core/sign-date";
import { 存签约日期 } from "@/lib/project/sign-date-db";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
import { 不在了 } from "@/lib/not-there";

/** 项目详情「签约日期」填 / 改 / 清（188）；规矩见 lib/project/sign-date-db.ts */
export async function 改签约日期Action(projectId: string, 日期: string | null) {
  try {
    const me = await requireUser();
    const r = await 存签约日期(me, projectId, 日期);
    if (r.ok && r.变了) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${projectId}`);
      revalidatePath(`/customers/${r.customerId}`);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 详情页读这一格：{日期: 北京日 | null, 有进订单记录}；项目看不到 = 日期 null */
export async function 读签约日期Action(projectId: string) {
  try {
    const me = await requireUser();
    const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, ...权限项目选, signDate: true, logs: { where: { kind: "node", fromPhase: "商机", toPhase: "订单" }, select: { id: true }, take: 1 } } });
    // 274-3：服务端判可见，看不到的项目读不到日期（同项目详情 能看项目）
    const org = await 权限组织();
    if (p && !能看项目(me, await 带交接痕于(org, me.id, 带已加入(p)), org)) return { ok: true as const, 日期: null, 有进订单记录: false };
    return { ok: true as const, 日期: 签约日显示(p?.signDate), 有进订单记录: !!p?.logs.length };
  } catch (e) { return 不在了(e); }
}
