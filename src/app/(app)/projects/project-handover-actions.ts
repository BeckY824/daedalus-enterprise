"use server";

/** 单独转自己负责的项目（T-1777）：发起移交，先过直属上级审核，接手人确认才换负责人。有一个不行整批不发起 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 批量超量话, 批量转让一次最多, type 线确认 } from "@/lib/enterprise/cross-line-confirm";
import { 批量转让写时能用 } from "@/lib/enterprise/paid-assign";
import { 挂项目单, 核移交项目, type 移交结果 } from "@/lib/enterprise/project-handover";

const 理由上限 = 200;

/** 看到的 = 页面上每个项目的负责人（项目 id → ownerId）；系统管理员转自己的当场生效，走 编辑项目 */
export async function 发起项目移交(ids: string[], 接手人: string, 看到的: Record<string, string | null>, 确认?: 线确认[], 理由?: string): Promise<移交结果> {
  const me = await requireUser();
  const 们 = [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === "string" && !!x))];
  if (!们.length) return { ok: false, error: "请先选项目" };
  if (typeof 接手人 !== "string" || !接手人) return { ok: false, error: "请选一位接手人" };
  if (们.length > 批量转让一次最多) return { ok: false, error: 批量超量话(们.length) };
  if (们.length > 1 && !(await 批量转让写时能用(prisma))) return { ok: false, error: "公司没有开通批量转让（付费功能），请一个一个转" };
  if (!看到的 || typeof 看到的 !== "object" || 们.some((id) => !Object.hasOwn(看到的, id))) return { ok: false, error: "没带上打开时看到的负责人，请刷新页面再转" };
  const 因 = typeof 理由 === "string" ? 理由.trim() : "";
  if (因.length > 理由上限) return { ok: false, error: `理由最多 ${理由上限} 字` };
  const { 过, 线, 没过 } = await 核移交项目(me, 们, 接手人, 看到的, 确认);
  if (没过.length) return { ok: false, error: 没过[0].话 };
  const r = await 挂项目单(me, 过, 接手人, 线, 因 || null);
  if (r.ok) { revalidatePath("/projects"); revalidatePath("/customers"); }
  return r;
}
