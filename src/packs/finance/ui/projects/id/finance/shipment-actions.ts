"use server";

/** 发货申请的动作（T-1056）：权限、状态都在 packs/finance/lib/board/shipment-db.ts 里判 */
import { revalidatePath } from "next/cache";
import { requireUser, 岗位登录人 } from "@/lib/auth";
import * as 库 from "@/packs/finance/lib/board/shipment-db";
import { 接拒 } from "@/packs/finance/lib/board/write";
import { 撤销备好 } from "@/packs/finance/lib/board/shipment-unready";
import { 撤销已发货 } from "@/packs/finance/lib/board/shipment-unship";
import { 撤销已签收 } from "@/packs/finance/lib/board/shipment-unsign";
import { 客户退回 } from "@/packs/finance/lib/board/shipment-return";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";

async function 做<T>(projectId: string | null, fn: (me: 库.发货操作人) => Promise<T>, 认人 = requireUser): Promise<T> {
  const r = await fn(await 认人());
  revalidatePath("/shipping");
  if (projectId) revalidatePath(`/projects/${projectId}`);
  return r;
}

/** 只给生产、发运自己那三步用：岗位账号在别处一律当没登录，身份还是在 库 里按名单判 */
const 岗位也认 = async () => (await 岗位登录人()) ?? (await requireUser());

/** 批量的逐条回「没开通」：回空数组页面会当成全办成 */
const 没开通们 = (xs: readonly (string | { id: string })[], 话 = "这个版本没有开通财务") => (Array.isArray(xs) && xs.length ? xs : [""]).map((x) => ({ id: typeof x === "string" ? x : x.id, ok: false as const, error: 话 }));

export async function 需要发货动作(projectId: string, x: 库.发货表单) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.需要发货(me, projectId, x)); }
export async function 只存货动作(projectId: string, x: { content?: string; address?: string }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.只存货(me, projectId, x)); }
export async function 改发货申请动作(projectId: string, id: string, x: 库.发货表单) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.改发货申请(me, id, x)); }
export async function 再提发货动作(projectId: string, id: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.再提发货(me, id)); }
export async function 改完再提动作(projectId: string, id: string, x: 库.发货表单) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.改完再提(me, id, x)); }
export async function 撤回发货动作(projectId: string, id: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.撤回发货(me, id, 原因)); }
export async function 财务撤回放行动作(projectId: string, id: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.财务撤回放行(me, id, 原因).catch(接拒)); }
export async function 取消发货动作(projectId: string, id: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.取消发货(me, id, 原因)); }
export async function 请代办动作(projectId: string, id: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.请代办(me, id)); }
export async function 填自提时间动作(projectId: string, id: string, x: { pickupAt: string; note?: string }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.填自提时间(me, id, x)); }
export async function 签收动作(projectId: string, id: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.签收(me, id)); }
export async function 撤销已签收动作(projectId: string, id: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 撤销已签收(me, id, 原因)); }
/** 原因给 null = 去掉记错的那一笔 */
export async function 客户退回动作(projectId: string, id: string, 原因: string | null) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 客户退回(me, id, 原因)); }
export async function 货已备好动作(id: string, version: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(null, (me) => 库.货已备好(me, id, version), 岗位也认); }
export async function 改备货状态动作(id: string, 值: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(null, (me) => 库.改备货状态(me, id, 值), 岗位也认); }
export async function 撤销备好动作(id: string, version: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(null, (me) => 撤销备好(me, id, version), 岗位也认); }
export async function 安排发车动作(id: string, x: { pickupAt: string; note?: string; trackingNo?: string; overwrite?: boolean; 看过安排?: string }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(null, (me) => 库.安排发运(me, id, x), 岗位也认); }
export async function 点已发货动作(id: string, x: { trackingNo?: string; overwrite?: boolean; 看过单号?: string; 看过收件?: string }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(null, (me) => 库.点已发货(me, id, x), 岗位也认); }
export async function 撤销已发货动作(id: string, projectId?: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId ?? null, (me) => 撤销已发货(me, id), 岗位也认); }
export async function 放行摆数动作(projectId: string) { if (包没装("财务")) return null; return 库.放行摆数(await requireUser(), projectId); }
export async function 放行发货动作(projectId: string, id: string, x: 库.放行表单) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.放行发货(me, id, x)); }
export async function 批量放行动作(单们: { id: string; version: string }[]) { if (包没装("财务")) return 没开通们(单们); if (包停了("财务")) return 没开通们(单们, 停用话("财务")); return 做(null, (me) => 库.批量放行(me, 单们)); }
export async function 开通前已发货动作(projectId: string, 大概日期?: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.开通前已发货(me, projectId, 大概日期)); }
export async function 批量开通前已发货动作(ids: string[], 大概日期?: string) { if (包没装("财务")) return 没开通们(ids); if (包停了("财务")) return 没开通们(ids, 停用话("财务")); return 做(null, (me) => 库.批量开通前已发货(me, ids, new Date(), 大概日期)); }
export async function 退回开通前已发货动作(projectId: string, 原因: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做(projectId, (me) => 库.退回开通前已发货(me, projectId, 原因)); }
