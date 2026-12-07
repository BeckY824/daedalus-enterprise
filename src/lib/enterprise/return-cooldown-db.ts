/**
 * 公海转回冷却 · 读库（E-926 二，底层；纯判断在 return-cooldown.ts）。只读，不写任何表，不新建表 / 列、不用迁移：
 * 名单从现有留痕推（CustomerOwnerLog、ProjectNodeLog，索引 customerId / projectId+at 够用，查询只带 id 集合）。
 * 合并客户：B 的换人记录整体改指留下那家（merge-moved-logs.ts），这里故意不去掉挪来的行：名单跟到留下那家。
 * 项目留痕不随客户合并挪（项目本身没动），不需要处理。
 *
 * 接入口清单（给「接入口」那一单；本单一个都不改；入口调 取客户冷却 / 取项目冷却 → 冷却挡，挡住回 结果.原因）：
 *  客户换负责人
 *   - src/app/(app)/customers/actions.ts：assignSalesOwner（批量转、转让）、patchCustomer（改负责人那一格）
 *   - src/app/(app)/customers/handover-actions.ts：确认交接、改接手人（发起转让交接的入口同走 assignSalesOwner）
 *   - src/app/(app)/customers/pool-actions.ts：分配公海（上级分配；经上级 = true）；领取 / 查重领取已被原负责人回避挡，冷却不另加
 *   - src/lib/offboard-move.ts：离职转给接手人、离职带走一批客户（接手人换人；放进公海那一支不用）
 *   - src/lib/enterprise/customer-merge.ts：执行合并（合并后负责人会是名单里的人时拦或要先换人；预览 / 申请拦的原因 同步提示）
 *   - src/lib/project/new-cust-assign.ts、src/app/(app)/projects/actions.ts、src/app/(app)/customers/[id]/project-actions.ts：首页 AI 建档、新建向导指定负责人（走 assign-eta.ts 指定问题，同一个闸）
 *  项目换负责人
 *   - src/lib/project/db.ts：改项目（ownerId 变了那段，约 :742）、领取公海项目 / 领取公海项目们（本人领，已被回避挡）
 *   - src/app/(app)/pool/actions.ts：分配公海项目（经上级 = true）
 *   - src/app/(app)/leads/assign-actions.ts：分配线索（改分）、接手问题（src/lib/enterprise/lead-assign.ts）
 *   - src/app/(app)/leads/schedule-actions.ts：改定时分配、定时分配现在分
 *   - src/lib/enterprise/assign-eta.ts：指定问题（指定分配、定时、新建向导共用）
 *   - 自动分配挑人要直接跳过名单里的人：src/lib/enterprise/lead-assign.ts 自动候选人们 / 挑接手人；src/lib/enterprise/reply-overdue.ts 挑下一位（本来排除本轮超时过的人，名单更宽）
 *  领客户带公海项目（和 X-36 / M-公海-05 冲突，需用户口径已在方案里写明；设置 领客户项目留公海 默认开）
 *   - src/lib/carry-over-db.ts：带走公海项目（逐项目 取项目冷却 → 领客户项目应留公海 为真的留在公海）；调用处 pool-actions.ts 领取 / 分配公海
 *  不接：撤销放进公海 / 撤销领取 / 撤销分配（pool-undo.ts、auto-assign-undo.ts、owner-log-db.ts 还原进公海前负责人，撤销不算交回）；超时自动转下一位（本来排除超时过的人）
 */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { getSetting } from "@/lib/settings";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";
import {
  冷却设置键, 解析冷却设置, 冷却挡, 客户留痕转事件, 项目留痕转事件,
  type 冷却设置, type 冷却结果, type 收回事件,
} from "./return-cooldown";

export async function 读冷却设置(): Promise<冷却设置> {
  return 解析冷却设置(await getSetting<unknown>(冷却设置键));
}

/** 一批客户各自的收回事件（没有的不在 Map 里）。包看全部：被收回的人本来就看不到这些客户，读留痕不能被可见范围挡住 */
export async function 客户收回事件们(db: Pick<Prisma.TransactionClient, "customerOwnerLog">, 客户ids: readonly string[]): Promise<Map<string, 收回事件[]>> {
  const 行们 = await 看全部(() => 分段查([...new Set(客户ids)], (段) => db.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, kind: { in: ["pool-release", "overdue-assign"] }, fromOwnerId: { not: null } }, select: { customerId: true, kind: true, userId: true, fromOwnerId: true, at: true } }), { 每段: 400 }));
  const 出 = new Map<string, 收回事件[]>();
  for (const r of 行们) {
    const 事 = 客户留痕转事件([r]);
    if (事.length) 出.set(r.customerId, [...(出.get(r.customerId) ?? []), ...事]);
  }
  return 出;
}

/** 一批项目各自的收回事件 */
export async function 项目收回事件们(db: Pick<Prisma.TransactionClient, "projectNodeLog">, 项目ids: readonly string[]): Promise<Map<string, 收回事件[]>> {
  const 行们 = await 看全部(() => 分段查([...new Set(项目ids)], (段) => db.projectNodeLog.findMany({ where: { projectId: { in: 段 }, fromOwnerId: { not: null }, OR: [{ kind: "pool-release" }, { kind: "transfer", userId: 系统.id, reason: { contains: 超时自动转理由 } }] }, select: { projectId: true, kind: true, userId: true, fromOwnerId: true, at: true, reason: true } }), { 每段: 400 }));
  const 出 = new Map<string, 收回事件[]>();
  for (const r of 行们) {
    const 事 = 项目留痕转事件([r]);
    if (事.length) 出.set(r.projectId, [...(出.get(r.projectId) ?? []), ...事]);
  }
  return 出;
}

/** 入口用：这位客户能不能交给 新负责人（读库 + 冷却挡）。设置、现在由调用方传（一批客户只读一次设置） */
export async function 取客户冷却(db: Pick<Prisma.TransactionClient, "customerOwnerLog">, 客户id: string, 新负责人id: string, 现在: Date, 设置: 冷却设置, 经上级 = false): Promise<冷却结果 | null> {
  const 事件 = (await 客户收回事件们(db, [客户id])).get(客户id) ?? [];
  return 冷却挡({ 类: "客户", 事件, 经上级 }, 新负责人id, 现在, 设置);
}

export async function 取项目冷却(db: Pick<Prisma.TransactionClient, "projectNodeLog">, 项目id: string, 新负责人id: string, 现在: Date, 设置: 冷却设置, 经上级 = false): Promise<冷却结果 | null> {
  const 事件 = (await 项目收回事件们(db, [项目id])).get(项目id) ?? [];
  return 冷却挡({ 类: "项目", 事件, 经上级 }, 新负责人id, 现在, 设置);
}
