import { prisma } from "@/lib/prisma";
import { calendarDay } from "@/lib/schedule-date";
import { 下一步有效时刻, 下一步墙钟, 进行中有下一步 } from "@/lib/project-core/next-step-time";
import { 分段查 } from "@/lib/sql-chunk";
import { 能改项目下一步时间 } from "@/lib/biz-core/project-can";
import { 权限组织 } from "@/lib/biz-core/org";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 市场进不了详情的 } from "@/lib/biz-core/market-detail-db";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import type { requireUser } from "@/lib/auth";
import type { 项目下一步 } from "./PlansView";

/**
 * 「项目下一步」行的详情（整页、抽屉首批、点「再看」补取共用，T-1071）：同一个按团队范围收窄的 prisma，
 * 只给进行中有下一步的；顺序照传进来的 id。
 */
export async function 取项目行(me: Awaited<ReturnType<typeof requireUser>>, ids: string[]): Promise<项目下一步[]> {
  if (!ids.length) return [];
  const 详情们 = new Map((await 分段查(ids, (段) => prisma.project.findMany({ where: { ...进行中有下一步, id: { in: 段 } }, select: { id: true, name: true, nextStepAt: true, nextStepText: true, ownerId: true, customer: { select: { pool: { select: { customerId: true } } } } } }))).map((r) => [r.id, r]));
  // 轻取与取详情之间项目被删：详情缺的行直接不出现（不抛错）
  const rows = ids.flatMap((id) => { const d = 详情们.get(id); return d ? [d] : []; });
  const 名 = new Map((await 分段查([...new Set(rows.map((r) => r.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  // 查询已保证没结局；在公海的带标记，页面「我的」范围滤掉、团队范围打码。一页一次问组织和切换视图，行内同步算，不按行查库
  const [进不了, 链, 跳过, org] = await Promise.all([市场进不了详情的(me.id, rows.map((r) => r.id)), 项目链接们(me, rows.map((r) => r.id)), 视图中跳过(), 权限组织()]);
  return rows.map((r) => ({
    key: `project:${r.id}`, id: r.id, 项目名: 公海文字打码(r.name, !!r.customer.pool), 下一步: 公海文字打码(r.nextStepText, !!r.customer.pool), 在公海: !!r.customer.pool, 时间: calendarDay(r.nextStepAt!), 有效时刻: 下一步有效时刻(r.nextStepAt)!.toISOString(),
    墙钟: 下一步墙钟(r.nextStepAt), 能改下一步: !跳过 && 能改项目下一步时间(me, { ownerId: r.ownerId, pooledAt: null, result: null }, org),
    ownerId: r.ownerId, ownerName: 名.get(r.ownerId) ?? "已不在的成员", 进不了: 进不了.has(r.id), 地址: 链.get(r.id),
  }));
}
