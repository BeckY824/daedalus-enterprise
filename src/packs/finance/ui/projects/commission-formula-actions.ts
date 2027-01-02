"use server";

/** 企业版提成公式的写（T-0699）：这里只管登录、开关和刷新；谁能配、版本核对、操作记录都在 packs/finance/lib/commission-formula-db.ts */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 存提成公式 as 存公式, type 公式提交 } from "@/packs/finance/lib/commission-formula-db";
import { 读公式试算 as 读试算 } from "@/packs/finance/lib/commission-formula-trial";
import type { 公式 } from "@/packs/finance/lib/commission-formula";
import { 能配每人提成比例 } from "@/packs/finance/lib/commission-db";
import { 读组织 } from "@/lib/biz-core/org";
import { 某人没固定 } from "@/packs/finance/lib/import-unfixed";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

/** 只读：他名下在推项目的公式取值（选真实项目试算用）；带上正在拼的公式，再回「存了会当场固定几个、合计多少」。谁能看、切换视图不给都在库那一层判 */
export async function 读公式试算(userId: string, 公式?: 公式) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    return await 读试算(me, userId, 公式);
  } catch (e) { return 不在了(e); }
}

/** 只读：他名下已确认结算、提成还没固定的单和原因（T-1517，改完公式写给财务看）。能配每人提成比例的人才给 */
export async function 公式没固定名单(userId: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    if (typeof userId !== "string" || !能配每人提成比例(me, await 读组织())) return { ok: false as const, error: "只有总管理和财务能看这份名单" };
    return { ok: true as const, 单: await 某人没固定(me, userId) };
  } catch (e) { return 不在了(e); }
}

/** 保存每人的提成公式并把他的结算口径换成「公式」（T-0699）：谁能配同按人比例；看到的版本、口径和库里不一致整批拒绝。操作记录在库那一层同一事务里写 */
export async function 存提成公式(input: 公式提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    const r = await 存公式(me, input);
    if (r.ok && r.变了) {
      revalidatePath("/settings");
      revalidatePath("/projects", "layout");
    }
    return r.ok ? { ok: true as const, 变了: r.变了, 补固定: r.补固定.length } : r;
  } catch (e) { return 不在了(e); }
}
