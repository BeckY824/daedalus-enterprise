"use server";

/**
 * 设置 → 操作日志「客户编号」筛选（1213A-B3 审后修）：输入客户编号（NO.00123 / 123），按「按客户读操作记录」查这位客户被哪些操作碰过，
 * 含一次几百位的批量操作（对象清单里记着这位的）。权限同操作日志页：系统管理员看全部；销售管理只看自己 + 下属做的；别人不行。只读，不记日志。
 */
import { requireUser } from "@/lib/auth";
import { 按客户打过码 } from "@/lib/enterprise/name-mask";
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进设置 } from "@/lib/enterprise/permissions";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 看成客户编号, 客户编号文字 } from "@/lib/customer-no";
import { 按客户读操作记录 } from "@/lib/enterprise/audit-targets";
import { 遮日志底价 } from "@/lib/project/base-price-log-mask";
import { 操作日志显示 } from "@/lib/project/lead-verify-words";
import { 批次号of, 没这位客户话, 没有你能看到的记录话, type 客户日志结果 } from "@/lib/enterprise/audit-customer-view";

export async function 按客户编号读操作日志(输入: string): Promise<客户日志结果> {
  const me = await requireUser();
  // 同设置页（SettingsBody）：能进设置的系统管理员看全部，销售管理只看自己 + 下属，别人不行
  const org = await 权限组织();
  const 范围 = 日志范围of(me, org, 能进设置(me, org));
  if (!范围) return { ok: false, error: "没有权限查看操作日志" };
  const n = 看成客户编号(typeof 输入 === "string" ? 输入 : "");
  if (n === null) return { ok: false, error: "请输入客户编号，如 NO.00123 或 123" };
  const c = await 看全部(() => 看已删(() => prisma.customer.findFirst({ where: { customerNo: n }, select: { id: true } })));
  if (!c) return { ok: false, error: 范围.全部 ? 没这位客户话 : 没有你能看到的记录话 };
  const 行们 = await 遮日志底价(me, org, await 看全部(() => 按客户读操作记录(prisma, c.id, 200, 范围.全部 ? undefined : 范围.人们)));
  if (!范围.全部 && !行们.length) return { ok: false, error: 没有你能看到的记录话 };
  return 按客户打过码({
    ok: true,
    编号: 客户编号文字(n) ?? String(n),
    行们: 行们.map((l) => ({ id: l.id, at: l.at.toISOString(), userName: l.userName, action: l.action, entity: l.entity, summary: 操作日志显示(l.summary), detail: l.detail, 批次号: 批次号of(l) })),
  }, c.id, true); // 日志这几行都是这位客户的（T-1099）
}
