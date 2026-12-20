"use server";

/**
 * 项目详情总览卡里自定义费用字段的存（1217A-196）：谁能填、财务管理关着拦、留痕都在 lib/project/fee-values.ts（服务端判，不靠界面）；
 * 这里只管登录、失败说清原因、刷新页面。金额 null = 清空（按 0 算）
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 存项目费用值 } from "@/lib/project/fee-values";

export async function 存费用值Action(projectId: string, 字段Id: string, 金额: number | null, 币种: string) {
  try {
    const me = await requireUser();
    const r = await 存项目费用值(me, projectId, 字段Id, 金额, 币种);
    if (r.ok) { revalidatePath("/projects"); revalidatePath(`/projects/${projectId}`); revalidatePath("/invoicing"); }
    return r;
  } catch (e) { return 不在了(e); }
}
