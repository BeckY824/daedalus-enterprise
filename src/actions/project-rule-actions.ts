"use server";
/** 组织规则（含预览）、项目组员角色、项目异常类别（从 projects/actions.ts 搬出，T-1798） */
import { revalidatePath } from "next/cache";
import { 没开, 开着 } from "@/actions/project-action-common";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 加角色, 改角色, 加异常类别, 改异常类别 } from "@/lib/project/db";
import { 超时预览, 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 三态改动摘要, type 规则改动 } from "@/lib/project-core/org-rules";
import { 冷项目新口径开着 } from "@/lib/enterprise/cold-days";
import { 组织规则改动摘要 } from "@/lib/project/org-rules-diff";
import { 规则表of, type 看到的规则 } from "@/lib/project/org-rules-merge";
import { 合着存组织规则, 试算组织规则 } from "@/lib/project/org-rules-save";
import { 有规矩 } from "@/lib/house-rules";
import { 挡改设置, 读改权限, 能改时限的节点, type 设置项名 } from "@/lib/biz-core/edit-perm";
import { 读组织 } from "@/lib/biz-core/org";
import { 三态改天数预览 } from "@/lib/enterprise/tri-state-db";

export async function 加组员角色(name: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加角色(me, name);
    if (r.ok) {
      await recordAudit({ user: me, action: "create", entity: "ProjectRole", entityId: r.id, summary: `加了项目组员角色「${String(name).trim()}」` });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 改组员角色(id: string, patch: { name?: string; active?: boolean }) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 原 = await prisma.projectRole.findUnique({ where: { id: String(id ?? "") }, select: { name: true } });
    const r = await 改角色(me, id, patch ?? {});
    if (r.ok) {
      const 做了 = patch.active === false ? "停用" : patch.active === true ? "启用" : "改名";
      await recordAudit({
        user: me, action: "update", entity: "ProjectRole", entityId: id,
        summary: `${做了}项目组员角色「${原?.name ?? ""}」${patch.name ? ` → 「${String(patch.name).trim()}」` : ""}`,
      });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 加项目异常类别(name: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加异常类别(me, name);
    if (r.ok) {
      await recordAudit({ user: me, action: "create", entity: "ProjectExceptionCategory", entityId: r.id, summary: `加了项目异常类别「${String(name).trim()}」` });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 改项目异常类别(id: string, patch: { name?: string; active?: boolean }) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const 原 = await prisma.projectExceptionCategory.findUnique({ where: { id: String(id ?? "") }, select: { name: true } });
    const r = await 改异常类别(me, id, patch ?? {});
    if (r.ok) {
      const 做了 = patch.active === false ? "停用" : patch.active === true ? "启用" : "改名";
      await recordAudit({
        user: me, action: "update", entity: "ProjectExceptionCategory", entityId: id,
        summary: `${做了}项目异常类别「${原?.name ?? ""}」${patch.name ? ` → 「${String(patch.name).trim()}」` : ""}`,
      });
      revalidatePath("/settings");
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/**
 * 这次改动碰到的每一块都得能改：公海 = 持有上限，超时回收 = 节点时限（再按节点拆），节点推进 = 必填字段
 * （「后台设置谁能改」，lib/enterprise/edit-perm-table.ts；老板总能改）
 */
async function 挡组织规则(me: { id: string; role: string }, 改: 规则改动): Promise<string | null> {
  const 块: [keyof 规则改动, 设置项名, string][] = [["公海", "持有上限", "项目持有上限"], ["超时回收", "节点时限", "各进程时限"], ["节点推进", "必填字段", "进程必填字段"], ["阶段", "阶段规则", "阶段结束状态叫法和往前推权限"],
    // 客户三态接的是超时回收的班，过同一道门：这一项「可选」是空，只有系统管理员能改（M-公海-20）
    ["三态", "节点时限", "客户三态规则"]];
  // 一块都没传就不过任何门，不能当「允许」放过去（10-29 权限枚举表扫出：空改动谁都能存一次规则、留审计）
  if (!块.some(([k]) => 改?.[k] !== undefined)) return "没有要改的规则";
  for (const [k, 项, 叫法] of 块) {
    if (改?.[k] === undefined) continue;
    const 挡 = await 挡改设置(me, 项);
    if (挡) return `${叫法}${挡}`;
  }
  return null;
}

/** 节点时限再按节点拆：销售管理 / 市场管理只能动自己那几个节点，开关只有老板、总管理员（edit-perm-table.ts 时限可改节点）；挡在 算组织规则 里，按合出来的实际改动判 */
async function 算规则参(me: { id: string; role: string }, 改: 规则改动, 看到的?: 看到的规则) {
  const [org, 配置] = await Promise.all([读组织(), 读改权限()]);
  return { 改, 看到的, 范围: 能改时限的节点(org, me, 配置), 选项: { 冷新口径开: 冷项目新口径开着() } };
}

/** 企业版组织规则（持有上限等）：不是企业版改不了；谁能改见 挡组织规则，每条默认关（lib/project-core/org-rules.ts）。
 *  看到的 = 页面打开时的那几张表：交了就按格合进最新的，同一格被别人改过就整笔不存（org-rules-merge.ts）；存成多回合出来的 表 */
export async function 改组织规则(改: 规则改动, 看到的?: 看到的规则) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 存了 = await 合着存组织规则(await 算规则参(me, 改, 看到的));
    if ("error" in 存了) return { ok: false as const, error: 存了.error };
    const { 旧, 新 } = 存了;
    // 摘要写「哪项从什么变成什么」（设置开关 N9，11-23）：原来按交了哪一块拼，改阶段开关时写成「往前推权限 X，改了 N 个阶段的结束状态叫法」；
    // 三态照旧用自己那套（每个天数都带改前 → 改后，M-公海-31）。detail 照旧存改后整份，开关总览拿相邻两行比
    const 说 = 改.三态 !== undefined ? 三态改动摘要(旧.三态, 新.三态) : 组织规则改动摘要(旧, 新);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: "orgRules", summary: 说, detail: 新 });
    // 改了时长当场按新的扫一遍（老板保存前已经看过会回收几个）
    const 收回 = 改.超时回收 !== undefined ? await 公海超时收回(me) : 0;
    revalidatePath("/settings");
    if (收回) revalidatePath("/projects");
    return { ok: true as const, 收回, ...(看到的 && { 表: 规则表of(新) }) };
  } catch (e) { return 不在了(e); }
}

/** 老板保存超时回收设置前先看：按改完的规则，现在会有几个项目回到公海 */
export async function 预览超时回收(改: 规则改动, 看到的?: 看到的规则) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 算 = await 试算组织规则(await 算规则参(me, 改, 看到的));
    if ("error" in 算) return { ok: false as const, error: 算.error };
    const { 新 } = 算;
    return { ok: true as const, 个数: 新.超时回收.开 ? await 超时预览(新) : 0, 团队: false };
  } catch (e) { return 不在了(e); }
}

/**
 * 设置 →「客户回收」改天数前先看（PR10a）：按改完的天数，现在约有几位客户的状态会变、其中几位会到期进客户公海。
 * 三态关着 = 预览 null（关着改天数不重算任何人）。谁能看同 改组织规则 的三态那一块
 */
export async function 预览客户回收(改: 规则改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "组织规则是企业版的功能" };
    if (改?.三态 === undefined) return { ok: false as const, error: "没有要改的客户回收设置" };
    const 挡 = await 挡组织规则(me, 改);
    if (挡) return { ok: false as const, error: 挡 };
    const 算 = await 试算组织规则(await 算规则参(me, 改));
    if ("error" in 算) return { ok: false as const, error: 算.error };
    const { 新 } = 算;
    return { ok: true as const, 预览: await 三态改天数预览(新.三态) };
  } catch (e) { return 不在了(e); }
}
