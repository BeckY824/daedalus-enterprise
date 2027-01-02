/** 项目动作几处共用的「开着」「刷新项目」（从 projects/actions.ts 搬出，T-1798）。不要加 "use server"：加了这三个就成了浏览器能直接调的动作 */
import { revalidatePath } from "next/cache";
import { getBusiness } from "@/lib/business";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

export const 没开 = { ok: false as const, error: 项目模式没开提示 };

export async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

export function 刷新项目(projectId?: string, customerId?: string) {
  revalidatePath("/projects");
  if (projectId) revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}
