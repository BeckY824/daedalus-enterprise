"use server";

/** 企业版提成公式的写（T-0699）：这里只管登录、开关和刷新；谁能配、版本核对、操作记录都在 lib/project/commission-formula-db.ts */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 企业版 } from "@/lib/enterprise/switch";
import { 存提成公式 as 存公式, type 公式提交 } from "@/lib/project/commission-formula-db";

/** 保存每人的提成公式并把他的结算口径换成「公式」（T-0699）：谁能配同按人比例；看到的版本、口径和库里不一致整批拒绝。操作记录在库那一层同一事务里写 */
export async function 存提成公式(input: 公式提交) {
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: "项目模式没开：请管理员在「设置 → 业务配置」里打开" };
    if (!企业版()) return { ok: false as const, error: "提成是企业版的功能" };
    const r = await 存公式(me, input);
    if (r.ok && r.变了) {
      revalidatePath("/settings");
      revalidatePath("/projects", "layout");
    }
    return r.ok ? { ok: true as const, 变了: r.变了 } : r;
  } catch (e) { return 不在了(e); }
}
