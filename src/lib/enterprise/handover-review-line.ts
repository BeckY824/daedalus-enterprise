/**
 * T-1752：审核人改业务线。只认客户端交来的「哪一个、改成什么线」，原线和原负责人一律用单上的。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 移交审计, 移交落点 } from "@/lib/biz-core/handover-object";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { notify } from "./notify";
import { 是业务线 } from "@/lib/biz-core/assign-line";
import type { 线确认 } from "@/lib/biz-core/cross-line-confirm";

export type 改线项 = Pick<线确认, "种" | "id" | "新线">;
export type 改了项 = { 种: 线确认["种"]; id: string; 原负责人: string; 从: string; 改成: string };

const 键 = (x: { 种: string; id: string }) => `${x.种}:${x.id}`;

/** null = 交来的和单上对不上（多了、少了、重复、线不认）。没传 = 原样 */
export function 审核改线(单上: string | null, 改线: unknown): { 新确认: string | null; 改了: 改了项[] } | null {
  if (改线 === undefined || 改线 === null) return { 新确认: 单上, 改了: [] };
  if (!Array.isArray(改线)) return null;
  let 原: 线确认[];
  try {
    const v: unknown = JSON.parse(单上 || "[]");
    if (!Array.isArray(v)) return null;
    原 = v as 线确认[];
  } catch { return null; }
  const 要 = new Map(原.map((x) => [键(x), x]));
  const 新 = new Map<string, 线确认["新线"]>();
  for (const c of 改线 as Partial<改线项>[]) {
    if (!c || (c.种 !== "客户" && c.种 !== "项目") || typeof c.id !== "string" || !是业务线(c.新线)) return null;
    const k = 键(c as 改线项);
    if (!要.has(k) || 新.has(k)) return null;
    新.set(k, c.新线);
  }
  if (新.size !== 要.size) return null;
  const 改了 = 原.filter((x) => 新.get(键(x)) !== x.新线).map((x) => ({ 种: x.种, id: x.id, 原负责人: x.原负责人, 从: x.新线, 改成: 新.get(键(x))! }));
  return { 新确认: 改了.length ? JSON.stringify(原.map((x) => ({ ...x, 新线: 新.get(键(x))! }))) : 单上, 改了 };
}

async function 对象名(改了: readonly 改了项[]): Promise<Map<string, string>> {
  const ids = (种: 改了项["种"]) => 改了.filter((x) => x.种 === 种).map((x) => x.id);
  return 看全部(async () => new Map<string, string>([
    ...(await 分段查(ids("客户"), (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } }))).map((c) => [`客户:${c.id}`, 公海名打码(客户显名(c), !!c.pool)] as const),
    ...(await 分段查(ids("项目"), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customer: { select: { pool: { select: { customerId: true } } } } } }))).map((p) => [`项目:${p.id}`, 公海名打码(p.name, !!p.customer?.pool)] as const),
  ]));
}

/** 过审已经写成之后：记操作日志、告诉发起人。没改线什么都不做；出错只记日志 */
export async function 记审核改线(
  me: Parameters<typeof recordAudit>[0]["user"] & { id: string; name: string },
  h: { id: string; kind: string; fromUserId: string; byUserId: string; toUserId: string; customerIds: string; projectIds: string }, 改了: readonly 改了项[], /** 审核人就是接手人：已经换了负责人，发起人不一定还打得开 */ 已接手 = false,
): Promise<void> {
  if (!改了.length) return;
  try {
    await recordAudit({
      user: me, action: "assign", ...移交审计(h),
      summary: `审核移交申请时改了业务线 ${改了.length} 处`,
      detail: { 交接: h.id, 审核改线: 改了 },
    });
    if (h.byUserId === me.id) return;
    // 同事名下、跟着客户走的项目，发起人未必看得到：只报个数，不带名字
    const 自己的 = 改了.filter((x) => x.种 === "客户" || x.原负责人 === h.byUserId), 别人的 = 改了.length - 自己的.length;
    const 名 = await 对象名(自己的);
    await notify([h.byUserId], {
      kind: "交接", title: `${me.name} 审核通过了你的移交申请，业务线有改动`,
      body: [...自己的.map((x) => `${x.种}「${名.get(键(x)) ?? `已删除的${x.种}`}」：你选的是${x.从}，审核改成${x.改成}`), ...(别人的 ? [`另有 ${别人的} 个不在你名下的项目也改了`] : [])].join("；"),
      link: 移交落点(h, 已接手 ? null : h.byUserId, !已接手), key: `handover:${h.id}:改线:${h.toUserId}`,
    });
  } catch (e) { console.error("[审核改线] 记日志或通知失败（已审过，只记日志）", e); }
}
