"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 项目模式没开提示 } from "@/lib/business-tab-name";
import { 改放权档 } from "@/lib/project/ai-level";

/** T-0662：项目放权档（每步都问 / 常规自动）；规矩见 lib/project/ai-level.ts */
export async function 改放权档Action(projectId: string, 档: string) {
  const me = await requireUser();
  if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
  const r = await 改放权档(me, projectId, 档);
  if (!r.ok) return r;
  if (r.变了) {
    revalidatePath(`/projects/${projectId}`);
    revalidatePath(`/customers/${r.客户id}`);
  }
  return { ok: true as const };
}
