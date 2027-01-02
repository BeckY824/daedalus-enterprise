"use server";

/** 合同补充卡的动作（T-1056）。权限和核对都在 packs/finance/lib/board/contract-extra-db.ts */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 设无定金, 确认订单, 退回订单确认, 请重传合同 } from "@/packs/finance/lib/board/contract-extra-db";

async function 办<T extends { ok: boolean }>(projectId: string, fn: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<T>) {
  try {
    const r = await fn(await requireUser());
    if (r.ok) {
      revalidatePath("/projects");
      revalidatePath(`/projects/${projectId}`);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 设无定金Action(projectId: string, 是: boolean) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  return 办(projectId, (me) => 设无定金(me, projectId, 是));
}
export async function 确认订单Action(projectId: string, x: { amount: number | null; currency: string; 看到的: string }) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  return 办(projectId, (me) => 确认订单(me, projectId, x));
}
export async function 退回订单确认Action(projectId: string, 原因: string, 看到的: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  return 办(projectId, (me) => 退回订单确认(me, projectId, 原因, 看到的));
}
export async function 请重传合同Action(projectId: string, 原因: string, 看到的: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  return 办(projectId, (me) => 请重传合同(me, projectId, 原因, 看到的));
}
