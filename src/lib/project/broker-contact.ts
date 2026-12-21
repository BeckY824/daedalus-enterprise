/**
 * 居间费承接联系人（T-0499；E-1133「居间费用…关联居间费用承接联系人（随财务管理开关联动）」、E-1146 第 3 条、E-1147 二期）。
 *   读承接联系人(me, projectId) → 只读取数：财务管理关着 = 不显示（显示 false，数据保留、再开恢复）；看不到项目金额（同金额遮 / 创建人只读那把尺）= 拒
 *   存承接联系人(me, projectId, 联系人id|null) → 存值动作：服务端再判一遍
 * 候选 = 项目主联系人 + 项目关联联系人 + 主客户的联系人；只能选候选里的人。填 = 同「居间费」那一格：能管项目的人 + 字段权限「商机金额」可改 + 项目不是只读。
 * 联系人之后不在候选里了（如移出项目）：当前值照旧显示、可改成别人或清空，不自动清。每次改一条操作日志（改前 → 改后）
 */
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 挡字段 } from "@/lib/enterprise/field-perm";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 能管项目 } from "./db";
import { 结算开着 } from "./settle-switch";
import { 看得到金额, 没看到话, 只能看话 } from "./fee-values";

export const 承接联系人动作 = "broker-contact";
export const 不在候选话 = "这位联系人不在这个项目的客户 / 项目联系人里";
export const 没权限话 = "只有能管这个项目的人才能改居间费承接联系人";
export const 关着话 = "财务管理还没开，不能设置居间费承接联系人";
export type 联系人项 = { id: string; name: string };
export type 承接联系人读 = { 显示: false } | { 显示: true; 当前: 联系人项 | null; 候选: 联系人项[]; 能填: boolean };

async function 候选(projectId: string, db = prisma): Promise<联系人项[]> {
  const p = await db.project.findUnique({ where: { id: projectId }, select: { customerId: true, contactId: true, contactLinks: { select: { contactId: true } } } });
  if (!p) return [];
  const ids = new Set<string>([...(p.contactId ? [p.contactId] : []), ...p.contactLinks.map((x) => x.contactId)]);
  const 主客户的 = await db.contact.findMany({ where: { customerId: p.customerId }, select: { id: true } });
  for (const c of 主客户的) ids.add(c.id);
  if (!ids.size) return [];
  return (await 分段查([...ids], (段) => db.contact.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).sort((a, b) => a.name.localeCompare(b.name, "zh") || a.id.localeCompare(b.id));
}

async function 能填吗(me: 谁, org: Awaited<ReturnType<typeof 权限组织>>, 项: { ownerId: string; 只能看: boolean }, pooledAt: Date | null): Promise<boolean> {
  if (项.只能看) return false;
  if (!能管项目(me as Parameters<typeof 能管项目>[0], { ownerId: 项.ownerId, pooledAt }, org)) return false;
  return (await 挡字段(me.id, ["商机金额"])) === null;
}

export async function 读承接联系人(me: 谁, projectId: string): Promise<{ ok: true; 值: 承接联系人读 } | { ok: false; error: string }> {
  if (!结算开着()) return { ok: true, 值: { 显示: false } };
  const org = await 权限组织();
  const 项 = await 看得到金额(me, org, String(projectId ?? ""));
  if (!项) return { ok: false, error: 没看到话 };
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { pooledAt: true, brokerContact: { select: { id: true, name: true } } } });
  return { ok: true, 值: { 显示: true, 当前: p?.brokerContact ?? null, 候选: await 候选(projectId), 能填: await 能填吗(me, org, 项, p?.pooledAt ?? null) } };
}

export async function 存承接联系人(me: 谁 & { name: string }, projectId: string, 联系人id: unknown, 现在: Date = new Date()): Promise<{ ok: true; 变了: boolean } | { ok: false; error: string }> {
  if (!结算开着()) return { ok: false, error: 关着话 };
  await 视图写拦("Project.brokerContact");
  const 新id = 联系人id === null || 联系人id === undefined || 联系人id === "" ? null : typeof 联系人id === "string" ? 联系人id : undefined;
  if (新id === undefined) return { ok: false, error: "联系人不对" };
  const org = await 权限组织();
  const 项 = await 看得到金额(me, org, String(projectId ?? ""));
  if (!项) return { ok: false, error: 没看到话 };
  if (项.只能看) return { ok: false, error: 只能看话 };
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { name: true, pooledAt: true, brokerContactId: true, brokerContact: { select: { name: true } } } });
    if (!p) return { ok: false as const, error: 没看到话 };
    if (!(await 能填吗(me, org, 项, p.pooledAt))) return { ok: false as const, error: 没权限话 };
    if ((p.brokerContactId ?? null) === 新id) return { ok: true as const, 变了: false };
    let 新名: string | null = null;
    if (新id) {
      const 在 = (await 候选(projectId, tx as unknown as typeof prisma)).find((c) => c.id === 新id);
      if (!在) return { ok: false as const, error: 不在候选话 };
      新名 = 在.name;
    }
    await tx.project.update({ where: { id: projectId }, data: { brokerContactId: 新id } });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: 承接联系人动作, entity: "Project", entityId: projectId, at: 现在, summary: `项目「${p.name}」居间费承接联系人：${p.brokerContact?.name ?? "—"} → ${新名 ?? "—"}`, detail: JSON.stringify({ 改前: p.brokerContactId, 改后: 新id, 负责人: 项.ownerId }) } });
    return { ok: true as const, 变了: true };
  });
}
