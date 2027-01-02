"use server";

/**
 * 项目详情总览卡里自定义费用字段的存（1217A-196）：谁能填、财务管理关着拦、留痕都在 packs/finance/lib/fee-values.ts（服务端判，不靠界面）；
 * 这里只管登录、失败说清原因、刷新页面。金额 null = 清空（按 0 算）
 */
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 存项目费用值 } from "@/packs/finance/lib/fee-values";
import { 存承接联系人 } from "@/lib/project/broker-contact";

export async function 存费用值Action(projectId: string, 字段Id: string, 金额: number | null, 币种: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 存项目费用值(me, projectId, 字段Id, 金额, 币种);
    if (r.ok) { revalidatePath("/projects"); revalidatePath(`/projects/${projectId}`); revalidatePath("/invoicing"); }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 居间费承接联系人的存（T-0499）：谁能填、财务管理关着拦、候选范围、留痕都在 lib/project/broker-contact.ts（服务端判）；联系人 id null = 清空 */
export async function 存承接联系人Action(projectId: string, 联系人id: string | null) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    const r = await 存承接联系人(me, projectId, 联系人id);
    if (r.ok) { revalidatePath("/projects"); revalidatePath(`/projects/${projectId}`); }
    return r;
  } catch (e) { return 不在了(e); }
}
