"use server";
/**
 * 「岗位接任」（T-0565②，E-1456，设置 › 组织架构）：原岗位人的位置由接任者顶上。
 * 系统里没有「岗位」，只有 EntMember.managerId；停用者的 managerId 冻结为停用前上级。这里做两件事（同一事务）：
 *  1. 登记 EntPostHandover（原岗位人 → 接任者）：接任者按只读看到原岗位人名下停用成员建的客户 / 项目（可见判定只在 lib/enterprise/offboard-scope.ts 一处）；
 *     不给写 / 转 / 领 / 离职交接，不加任何向上关系（接任者的上级不因此多看）；
 *  2. 可选：把原岗位人的在职直属下属一并改挂到接任者名下（= 逐人改直属上级，规则同 设成员 的上级设置问题）。
 * 谁能做：同 设成员（能改后台设置的总管理，没勾「不管设置」）。上线前已发生的接任由管理员用本操作补录，不写库脚本。
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 企业版 } from "@/lib/enterprise/switch";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读组织于, 上级设置问题, 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 接任问题 } from "@/lib/enterprise/post-handover-core";

type 结果 = { ok: true; 提示?: string } | { ok: false; error: string };

const 事务选项 = { maxWait: 15_000, timeout: 20_000 };

export async function 岗位接任(fromUserId: string, toUserId: string, 改挂下属: boolean): Promise<结果> {
  if (!企业版()) return { ok: false, error: "只有总管理能改组织架构" };
  const me = await requireUser();
  if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有总管理能改组织架构" };
  const from = String(fromUserId ?? "");
  const to = String(toUserId ?? "");
  try {
    const r = await prisma.$transaction(async (tx) => {
      const org = await 读组织于(tx);
      const 原 = await tx.user.findUnique({ where: { id: from }, select: { id: true, name: true, active: true } });
      const 接 = await tx.user.findUnique({ where: { id: to }, select: { id: true, name: true, active: true } });
      if (!原 || !接) return { ok: false as const, error: "选的人已经不在了，刷新看看" };
      if (!接.active || !org.成员.has(to)) return { ok: false as const, error: "接任者要是在职的人" };
      const 问题 = 接任问题(org.接任来源, from, to);
      if (问题) return { ok: false as const, error: 问题 };
      const 已有 = await tx.entPostHandover.count({ where: { fromUserId: from, toUserId: to } });
      // 要改挂的人：原岗位人手填的在职直属下属（接任者本人若是其中之一不动）
      const 要挂 = 改挂下属 ? [...org.成员.keys()].filter((id) => id !== to && org.成员.get(id)?.managerId === from) : [];
      if (已有 && !要挂.length) return { ok: false as const, error: 改挂下属 ? "已经登记过这次接任，原岗位人名下也没有要改挂的在职下属" : "已经登记过这次接任" };
      const 名们 = new Map((await 分段查(要挂, (段) => tx.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
      for (const id of 要挂) {
        const 话 = 上级设置问题(org, id, to, "直属");
        if (话) return { ok: false as const, error: `「${名们.get(id) ?? id}」改挂不了：${话}` };
      }
      let 行ID: string | null = null;
      if (!已有) 行ID = (await tx.entPostHandover.create({ data: { fromUserId: from, toUserId: to, operatorId: me.id }, select: { id: true } })).id;
      if (要挂.length) await 分段写(要挂, (段) => tx.entMember.updateMany({ where: { userId: { in: 段 } }, data: { managerId: to } }));
      return { ok: true as const, 原名: 原.name, 接名: 接.name, 要挂, 行ID, 新登记: !已有 };
    }, 事务选项);
    if (!r.ok) return r;
    await recordAudit({
      user: me, action: "update", entity: "EntPostHandover", entityId: r.行ID,
      summary: `岗位接任：${r.原名} → ${r.接名}，改挂在职下属 ${r.要挂.length} 人`,
      detail: { from, to, 改挂: r.要挂, 新登记: r.新登记 },
    });
    忘掉企业版范围();
    revalidatePath("/settings");
    return { ok: true, 提示: r.要挂.length ? `已登记，${r.要挂.length} 位在职下属改挂到${r.接名}名下` : undefined };
  } catch (e) {
    return 不在了(e);
  }
}
