"use server";

/** 首页 AI 跟进计划卡：这位客户我能写下一步的进行中项目（T-0563 联动 D）。只读；项目模式以外回 项目们 = null（卡照旧写客户跟进计划） */
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 读计划可选项目 } from "@/lib/agent/plan-to-project";

export async function 计划可选项目(customerId: string): Promise<{ ok: true; 项目们: { id: string; name: string }[] | null; 默认?: string } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要排给哪位客户？" };
    const b = await getBusiness();
    if (b.projectMode !== true) return { ok: true, 项目们: null };
    const r = await 读计划可选项目(me, customerId);
    return { ok: true, 项目们: r.项目们, ...(r.默认 ? { 默认: r.默认 } : {}) };
  } catch {
    return { ok: false, error: "没取到这位客户的项目" };
  }
}
