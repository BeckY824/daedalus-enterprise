"use server";
/**
 * 「岗位接任」（T-0565②，E-1456，设置 › 组织架构）：原岗位人的位置由接任者顶上。
 * 系统里没有「岗位」，只有 EntMember.managerId；停用者的 managerId 冻结为停用前上级。这里做两件事（同一事务）：
 *  1. 登记 EntPostHandover（原岗位人 → 接任者）：接任者按只读看到原岗位人名下停用成员建的客户 / 项目（可见判定只在 lib/enterprise/offboard-scope.ts 一处）；
 *     不给写 / 转 / 领 / 离职交接，不加任何向上关系（接任者的上级不因此多看）；
 *  2. 可选：把原岗位人的在职直属下属一并改挂到接任者名下（= 逐人改直属上级，规则同 设成员 的上级设置问题）。
 * 登记时存快照（审后修复 R2）：把原岗位人「此刻已停用的直属下属」写进接任记录，可见只认快照里的人（见 offboard-scope.ts 停用可看集）；
 * 勾了「改挂」的在职下属已改挂到接任者，由「停用前直属上级」规则覆盖，不进快照。可在弹窗里看已登记的并撤销（撤销即时收回可见，写操作日志）。
 * 谁能做：同 设成员（能改后台设置的总管理，没勾「不管设置」）。上线前已发生的接任由管理员用本操作补录，不写库脚本。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 换上级补划转通知 } from "@/lib/enterprise/superior-change-notice";
import { 读组织于, 上级设置问题, 权限组织, 管理员类别们of } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 建接任表, 接任问题 } from "@/lib/project-core/post-handover-core";

type 结果 = { ok: true; 提示?: string } | { ok: false; error: string };
export type 接任登记 = { id: string; 原: string; 原名: string; 接: string; 接名: string; 操作人: string; 操作人名: string; 时间: string };

const 事务选项 = { maxWait: 15_000, timeout: 20_000 };

/** 登记此刻会进快照的人：原岗位人「此刻已停用的直属下属」（org.离职上级 = 停用者 → 停用前直属上级），编号排序 */
function 快照of(org: Awaited<ReturnType<typeof 读组织于>>, from: string): string[] {
  return [...org.离职上级 ?? []].filter(([, 上]) => 上 === from).map(([停用]) => 停用).sort();
}

export async function 岗位接任(fromUserId: string, toUserId: string, 改挂下属: boolean, 确认名单?: string[]): Promise<结果> {
  const me = await requireUser();
  const 组 = await 权限组织(); // 不是企业版 = null
  if (!组 || !能改后台设置(me, 组)) return { ok: false, error: "只有总管理能改组织架构" };
  const from = String(fromUserId ?? "");
  const to = String(toUserId ?? "");
  try {
    const r = await prisma.$transaction(async (tx) => {
      const org = await 读组织于(tx);
      const 原 = await tx.user.findUnique({ where: { id: from }, select: { id: true, name: true, active: true } });
      const 接 = await tx.user.findUnique({ where: { id: to }, select: { id: true, name: true, active: true } });
      if (!原 || !接) return { ok: false as const, error: "选的人已经不在了，刷新看看" };
      if (!接.active || !org.成员.has(to)) return { ok: false as const, error: "接任者要是在职的人" };
      // 成环 / 自接：事务里直接读接任表判（不走 读组织于 的「有停用的人且有市场管理才读」那条，全员在职的组织里它是空的，A→B 后 B→A 也写得进去）
      const 现有 = await tx.entPostHandover.findMany({ select: { id: true, fromUserId: true, toUserId: true } });
      const 问题 = 接任问题(建接任表(现有), from, to);
      if (问题) return { ok: false as const, error: 问题 };
      const 已有行 = 现有.find((x) => x.fromUserId === from && x.toUserId === to) ?? null;
      // 要改挂的人：原岗位人手填的在职直属下属（接任者本人若是其中之一不动）
      const 要挂 = 改挂下属 ? [...org.成员.keys()].filter((id) => id !== to && org.成员.get(id)?.managerId === from) : [];
      if (已有行 && !要挂.length) return { ok: false as const, error: 改挂下属 ? "已经登记过这次接任，原岗位人名下也没有要改挂的在职下属" : "已经登记过这次接任" };
      const 名们 = new Map((await 分段查(要挂, (段) => tx.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
      for (const id of 要挂) {
        const 话 = 上级设置问题(org, id, to, "直属");
        if (话) return { ok: false as const, error: `「${名们.get(id) ?? id}」改挂不了：${话}` };
      }
      // 快照：登记此刻原岗位人已停用的直属下属（org.离职上级 = 停用者 → 停用前直属上级）
      const 快照 = 快照of(org, from);
      // 总管理在弹窗里确认的名单（T-0674）：和登记这一刻要存的不一致（点开后又有人停用 / 启用）就不写，让他重新看一遍
      if (确认名单 && !已有行 && JSON.stringify([...new Set(确认名单.map(String))].sort()) !== JSON.stringify(快照)) {
        return { ok: false as const, error: "原岗位人名下已停用的人有变化，请重新选一下原岗位人再确认名单" };
      }
      let 行ID: string | null = 已有行?.id ?? null;
      if (!已有行) 行ID = (await tx.entPostHandover.create({ data: { fromUserId: from, toUserId: to, operatorId: me.id, snapshot: JSON.stringify(快照) }, select: { id: true } })).id;
      if (要挂.length) await 分段写(要挂, (段) => tx.entMember.updateMany({ where: { userId: { in: 段 } }, data: { managerId: to } }));
      return { ok: true as const, 原名: 原.name, 接名: 接.name, 要挂, 名们, 行ID, 新登记: !已有行, 快照人数: 快照.length, 接是市管: 管理员类别们of(org, to).has("市场管理") };
    }, 事务选项);
    if (!r.ok) return r;
    await recordAudit({
      user: me, action: "update", entity: "EntPostHandover", entityId: r.行ID,
      summary: `岗位接任：${r.原名} → ${r.接名}，改挂在职下属 ${r.要挂.length} 人`,
      detail: { from, to, 改挂: r.要挂, 新登记: r.新登记, 快照人数: r.快照人数 },
    });
    // 被改挂的人逐人写成员日志（同 org-actions 改上级那条的写法）
    for (const id of r.要挂) {
      await recordAudit({ user: me, action: "update", entity: "EntMember", entityId: id, summary: `组织架构：${r.名们.get(id) ?? id} 直属上级改为 ${r.接名}（岗位接任）`, detail: { 直属上级: { 从: from, 到: to }, 来源: "岗位接任" } });
    }
    忘掉企业版范围();
    revalidatePath("/settings");
    if (r.要挂.length) await 换上级补划转通知(r.要挂);
    const 话: string[] = [];
    if (r.要挂.length) 话.push(`已登记，${r.要挂.length} 位在职下属改挂到${r.接名}名下`);
    if (!r.接是市管) 话.push(`${r.接名}不是市场管理，登记后暂不产生可见变化`);
    return { ok: true, 提示: 话.length ? 话.join("；") : undefined };
  } catch (e) {
    return 不在了(e);
  }
}

/** 登记前预览（T-0674）：选了原岗位人后，列出此刻会进快照的人（已停用的直属下属）让总管理确认；快照取登记那一刻，之后才停用的人不在内。只总管理 */
export async function 读接任快照预览(fromUserId: string): Promise<{ ok: true; 人们: { id: string; name: string }[] } | { ok: false; error: string }> {
  const me = await requireUser();
  const 组 = await 权限组织();
  if (!组 || !能改后台设置(me, 组)) return { ok: false, error: "只有总管理能改组织架构" };
  const from = String(fromUserId ?? "");
  if (!from) return { ok: false, error: "要选原岗位人" };
  const org = await 读组织于(prisma);
  const ids = 快照of(org, from);
  const 名们 = new Map((await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  return { ok: true, 人们: ids.map((id) => ({ id, name: 名们.get(id) ?? "已删除的人" })).sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN") || a.id.localeCompare(b.id)) };
}

/** 已登记的岗位接任（弹窗里的列表）：谁 → 谁、时间、操作人；只总管理 */
export async function 读岗位接任们(): Promise<{ ok: true; 行们: 接任登记[] } | { ok: false; error: string }> {
  const me = await requireUser();
  const 组 = await 权限组织();
  if (!组 || !能改后台设置(me, 组)) return { ok: false, error: "只有总管理能看岗位接任的登记" };
  const 行们 = await prisma.entPostHandover.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, fromUserId: true, toUserId: true, operatorId: true, createdAt: true } });
  const ids = [...new Set(行们.flatMap((x) => [x.fromUserId, x.toUserId, x.operatorId]))];
  const 名们 = new Map((await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  return { ok: true, 行们: 行们.map((x) => ({ id: x.id, 原: x.fromUserId, 原名: 名们.get(x.fromUserId) ?? "已删除的人", 接: x.toUserId, 接名: 名们.get(x.toUserId) ?? "已删除的人", 操作人: x.operatorId, 操作人名: 名们.get(x.operatorId) ?? "已删除的人", 时间: x.createdAt.toISOString() })) };
}

/** 撤销一条接任登记：删记录（快照随记录走），可见即时收回；已改挂的在职下属不动（那是单独的改上级）。写操作日志；只总管理 */
export async function 撤销岗位接任(id: string): Promise<结果> {
  const me = await requireUser();
  const 组 = await 权限组织();
  if (!组 || !能改后台设置(me, 组)) return { ok: false, error: "只有总管理能改组织架构" };
  try {
    const 行 = await prisma.entPostHandover.findUnique({ where: { id: String(id ?? "") } });
    if (!行) return { ok: false, error: "这条接任登记已经不在了，刷新看看" };
    const 删了 = await prisma.entPostHandover.deleteMany({ where: { id: 行.id } });
    if (!删了.count) return { ok: false, error: "这条接任登记已经不在了，刷新看看" };
    const 名们 = new Map((await prisma.user.findMany({ where: { id: { in: [行.fromUserId, 行.toUserId] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    await recordAudit({
      user: me, action: "delete", entity: "EntPostHandover", entityId: 行.id,
      summary: `撤销岗位接任：${名们.get(行.fromUserId) ?? 行.fromUserId} → ${名们.get(行.toUserId) ?? 行.toUserId}`,
      detail: { from: 行.fromUserId, to: 行.toUserId, 登记于: 行.createdAt.toISOString() },
    });
    忘掉企业版范围();
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
