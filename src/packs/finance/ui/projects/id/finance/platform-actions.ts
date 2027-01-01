"use server";
/** 平台单和结算批次的读、写（T-1056）。谁能做什么、算钱、留痕都在 packs/finance/lib/board/platform-db.ts 服务端判 */
import { 读项目 } from "@/lib/pack-read";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import * as 库 from "@/packs/finance/lib/board/platform-db";
import { 读平台单 } from "@/packs/finance/lib/board/platform-read";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

const prisma = 包库("财务");

type 我 = Parameters<typeof 库.标平台单>[0];
async function 做<T extends 库.结果>(fn: (me: 我) => Promise<T>) {
  try {
    const me = await requireUser();
    if ((await getBusiness()).projectMode !== true) return { ok: false as const, error: 项目模式没开提示 };
    const r = await fn(me);
    if (r.ok) revalidatePath("/projects", "layout");
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 读平台单Action(projectId: string) {
  if (包没装("财务")) return null;
  return 读平台单(await requireUser(), String(projectId ?? ""));
}
export async function 读平台总账Action() {
  if (包没装("财务")) return null;
  const me = await requireUser();
  return 总账打码(me.id, await 库.读平台总账(me));
}
/** 订单行只带项目编号（自己的 id 会被当成批次号兜底），按项目查到客户再判要不要打（T-1099） */
async function 总账打码(userId: string, 账: Awaited<ReturnType<typeof 库.读平台总账>>) {
  const 打 = await 名字打码器(userId);
  if (!账 || !打.要打) return 账;
  const ids = [...账.批次.flatMap((b) => b.订单), ...账.没进批次].map((x) => x.projectId);
  const 客 = new Map((await 看全部(() => 分段查(ids, (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } }, select: { id: true, customerId: true } })))).map((p) => [p.id, p.customerId]));
  const 单 = <T extends { projectId: string; name: string }>(x: T): T => ({ ...x, name: 打.名(x.name, 客.get(x.projectId)) });
  return { ...账, 批次: 账.批次.map((b) => ({ ...b, 订单: b.订单.map(单) })), 没进批次: 账.没进批次.map(单) };
}
export async function 标平台单Action(projectId: string, 是: boolean) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.标平台单(me, projectId, 是 === true)); }
export async function 填订单金额Action(projectId: string, x: { amount: number; currency: string; 看到金额?: number | null; 看到币种?: string }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.填订单金额(me, projectId, x)); }
export async function 确认平台单取消Action(projectId: string, x: { keep: number | null; currency?: string; 清掉?: boolean }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.确认平台单取消(me, projectId, x)); }
export async function 改平台单留下金额Action(projectId: string, x: { keep: number | null; currency?: string; 清掉?: boolean; 看到留下?: number | null }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.改平台单留下金额(me, projectId, x)); }
export async function 建批次Action(x: 库.建批入参) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.建批次(me, x)); }
export async function 加订单Action(settleId: string, projectIds: string[]) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.加订单(me, settleId, projectIds)); }
export async function 填开票Action(settleId: string, amount: number | null, 看到的?: number | null) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.填开票(me, settleId, amount, 看到的)); }
export async function 填优惠Action(settleId: string, x: { amount?: number; note?: string; 看到优惠?: number; 看到备注?: string }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.填优惠(me, settleId, x)); }
export async function 确认优惠Action(settleId: string, 看到的: number) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.确认优惠(me, settleId, 看到的)); }
export async function 填退货Action(settleId: string, projectId: string, amount: number | null, 看到的?: number | null) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.填退货(me, settleId, projectId, amount, 看到的)); }
export async function 确认退货Action(settleId: string, projectId: string, 看到的: number) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.确认退货(me, settleId, projectId, 看到的)); }
export async function 登记到账Action(settleId: string, x: { amount: number; currency: string; paidAt: string; receiptNo?: string; note?: string; 看到笔数: number }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.登记到账(me, settleId, x)); }
export async function 确认到账Action(receiptId: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.确认到账(me, receiptId)); }
export async function 作废到账Action(receiptId: string, reason: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.作废到账(me, receiptId, reason)); }
export async function 结清批次Action(settleId: string, 看到: { 单数: number; 应收: number | null; 已收: number | null }) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.结清批次(me, settleId, 看到)); }
export async function 作废批次Action(settleId: string, reason: string) { if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" }; if (包停了("财务")) return { ok: false as const, error: 停用话("财务") }; return 做((me) => 库.作废批次(me, settleId, reason)); }
