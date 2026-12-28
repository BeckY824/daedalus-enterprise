"use server";

/** 首页 AI 跟进计划卡：这位客户我能写下一步的进行中项目（T-0563 联动 D）。只读；不是企业版只用项目 / 看别人视角回 项目们 = null（卡照旧写客户跟进计划） */
import { requireUser } from "@/lib/auth";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 读计划可选项目 } from "@/lib/agent/plan-to-project";

export type 计划可选项目答 = { ok: true; 项目们: { id: string; name: string; 原下一步文字?: string; 原下一步没日子?: true }[] | null; 默认?: string; 有进行中但不能写?: true } | { ok: false; error: string };

export async function 计划可选项目(customerId: string): Promise<计划可选项目答> {
  const me = await requireUser();
  try {
    if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要排给哪位客户？" };
    if (!(await 企业版只用项目()) || (await 视图中跳过())) return { ok: true, 项目们: null };
    const r = await 读计划可选项目(me, customerId);
    return { ok: true, 项目们: r.项目们, ...(r.默认 ? { 默认: r.默认 } : {}), ...(r.有进行中但不能写 ? { 有进行中但不能写: true as const } : {}) };
  } catch {
    return { ok: false, error: "没取到这位客户的项目" };
  }
}
