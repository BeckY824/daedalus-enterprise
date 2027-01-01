"use server";

/**
 * 设置页「可开票金额」卡的写（1217A-196）：存算法设置、新增 / 改 / 停启 / 排序自定义费用字段。
 * 谁能改、财务管理关着拦、留痕都在 packs/finance/lib/fee-fields-admin.ts（服务端判，不靠界面）；这里只管登录和刷新页面
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { 存算法设置, 加费用字段, 改费用字段, 停启费用字段, 排序费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 停用影响, 算法改动影响, type 影响数 } from "@/packs/finance/lib/fee-impact";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

type 入 = { name?: unknown; fillRoles?: unknown; viewRoles?: unknown };
async function 做<T extends { ok: boolean }>(f: (me: Awaited<ReturnType<typeof requireUser>>) => Promise<T>): Promise<T | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const r = await f(await requireUser());
    if (r.ok) { revalidatePath("/settings"); revalidatePath("/projects"); revalidatePath("/invoicing"); }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 存算法设置Action(v: unknown) { return 做((me) => 存算法设置(me, v)); }
export async function 加费用字段Action(v: 入) { return 做((me) => 加费用字段(me, v)); }
export async function 改费用字段Action(id: string, v: 入) { return 做((me) => 改费用字段(me, id, v)); }
export async function 停启费用字段Action(id: string, 启用: boolean) { return 做((me) => 停启费用字段(me, id, 启用)); }
export async function 排序费用字段Action(顺序: string[]) { return 做((me) => 排序费用字段(me, 顺序)); }
/** 停用前问一下会影响几个项目（只读；不是系统管理员 / 关着也只回数，写操作自己再拦）；不数已删的、手改过的，币种不同的另给 */
export async function 停用影响Action(id: string): Promise<({ ok: true } & 影响数) | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有能改组织设置的人才能改费用字段" };
    return { ok: true, ...(await 停用影响(String(id ?? ""))) };
  } catch (e) { return 不在了(e); }
}
/** 改算法 / 改勾选保存前问一下：这样存会让几个项目的可开票金额变（只读，不写库） */
export async function 算法影响Action(v: unknown): Promise<({ ok: true } & 影响数) | { ok: false; error: string }> {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  try {
    const me = await requireUser();
    if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有能改组织设置的人才能改可开票算法" };
    return { ok: true, ...(await 算法改动影响(v)) };
  } catch (e) { return 不在了(e); }
}
