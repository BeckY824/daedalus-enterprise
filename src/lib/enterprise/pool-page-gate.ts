/** 统一公海页两份动作（分配和撤销、标无效和恢复）共用的门、参数规整和刷新（T-1798） */
import { revalidatePath } from "next/cache";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";

export const 只企业版项目模式 = { ok: false as const, error: "统一公海只在企业版项目模式里有" };

export async function 统一公海开着(): Promise<boolean> {
  return 有规矩("公海") && (await getBusiness()).projectMode === true;
}

/** 参数规整：只认字符串 id，去重，最多 500 个（一页最多 100 行，留余量给以后批量） */
export function 规整ids(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return [...new Set(ids.filter((x): x is string => typeof x === "string" && x.length > 0))].slice(0, 500);
}

export function 刷新公海页() {
  revalidatePath("/pool");
  revalidatePath("/customers");
  revalidatePath("/projects");
}
