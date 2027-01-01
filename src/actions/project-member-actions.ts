"use server";
/** 项目组员：加、邀请回应、入组申请、换角色、移出（从 projects/actions.ts 搬出，T-1798） */
import { notify } from "@/lib/enterprise/notify";
import { 没开, 开着, 刷新项目 } from "@/actions/project-action-common";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 看全部 } from "@/lib/team-scope";
import { 加组员, 回邀请, 申请入组, 批入组申请, 撤回入组申请, 换组员角色, 移出组员 } from "@/lib/project/db";
import { 有规矩 } from "@/lib/house-rules";
import { 能力, 能力表 } from "@/lib/capability";
import { 邀请通知, 入组申请通知 } from "@/lib/enterprise/notice-sources";
import { 入组申请结果通知, 邀请被拒通知, 原因和附, 组员说法 } from "@/lib/enterprise/notice-invite-answer";
import { 项目链接们 } from "@/lib/biz-core/project-links";
import { 邀请办结, 入组办结 } from "@/lib/enterprise/notice-settle";

export async function 加项目组员(projectId: string, userId: string, roleId?: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 加组员(me, projectId, userId, roleId, notify);
    if (r.ok) {
      const 邀请 = 有规矩("项目") && userId !== me.id && !r.批申请于;
      if (r.批申请于) {
        // 负责人拉申请人 = 批准入组申请：留痕、通知同批申请一样发「通过了」，不发「邀请」
        await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: projectId, summary: `批准${await 组员说法(projectId, userId)}加入` });
        const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true } }));
        await 入组申请结果通知(projectId, userId, p?.name ?? "", true, r.批申请于);
      } else {
        await recordAudit({ user: me, action: "create", entity: "ProjectMember", entityId: projectId, summary: `${邀请 ? "邀请进" : "加进"}${await 组员说法(projectId, userId)}` });
      }
      if (邀请) await 邀请通知(me, projectId, userId);
      刷新项目(projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：被邀请的人点同意 / 拒绝 */
export async function 回项目邀请(memberId: string, 同意: boolean, 理由?: string, 附言?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("项目")) return { ok: false as const, error: "项目组邀请是企业版的功能" };
    const r = await 回邀请(me, memberId, 同意 === true, 理由, 附言);
    if (r.ok && r.projectId) {
      await 邀请办结(r.projectId, me.id);
      const { 原因, 附 } = 原因和附(同意 === true, 理由, 附言);
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: r.projectId, summary: `${同意 === true ? "同意加入" : "拒绝加入"}${await 组员说法(r.projectId, me.id)}${原因 ? `；理由：${原因}` : ""}`, ...(原因 ? { detail: { 原因 } } : 附 ? { detail: { 附言: 附 } } : {}) });
      if (原因 || 附) await 邀请被拒通知(me, memberId, 原因 || 附, !!附);
      刷新项目(r.projectId);
    }
    // 同意了：给项目页会跳去的地址（加入以后现算，跳转优化 PR-A：打开项目不经过 /projects/<id> 的重定向那段空白）
    const 去 = r.ok && r.projectId && 同意 === true ? (await 项目链接们(me, [r.projectId])).get(r.projectId) : undefined;
    if (去 && !去.startsWith("/projects/")) return { ok: true as const, 去 };
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：销售教练（含叠在别的角色上的）在看得到、不在组的项目上申请入组，项目负责人收到通知后批 */
export async function 申请入项目组(projectId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 申请入组(me, projectId);
    if (r.ok && r.负责人 && r.申请于) {
      await recordAudit({ user: me, action: "create", entity: "ProjectMember", entityId: projectId, summary: `申请加入${await 组员说法(projectId, me.id)}` });
      await 入组申请通知(me, projectId, r.负责人, r.项目名 ?? "", r.申请于);
      刷新项目(projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：项目负责人批准 / 拒绝入组申请（批准 = 进组，同被邀请同意） */
export async function 批项目入组申请(memberId: string, 同意: boolean, 理由?: string, 附言?: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!能力(能力表.项目)) return { ok: false as const, error: "入组申请是企业版的功能" };
    const r = await 批入组申请(me, memberId, 同意 === true, 理由, 附言);
    if (r.ok && r.projectId && r.申请人 && r.申请于) {
      await 入组办结(r.projectId, r.申请人);
      const { 原因, 附 } = 原因和附(同意 === true, 理由, 附言);
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: r.projectId, summary: `${同意 === true ? "批准" : "拒绝"}${await 组员说法(r.projectId, r.申请人)}加入${原因 ? `；理由：${原因}` : ""}`, ...(原因 ? { detail: { 原因 } } : 附 ? { detail: { 附言: 附 } } : {}) });
      await 入组申请结果通知(r.projectId, r.申请人, r.项目名 ?? "", 同意 === true, r.申请于, 原因 || 附);
      刷新项目(r.projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

/** 企业版：申请人撤回自己还没处理的入组申请（P-教练-28 申请人撤回；与负责人批同时来，谁先落库谁算，见 撤回入组申请） */
export async function 撤回项目入组申请(projectId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const r = await 撤回入组申请(me, projectId);
    if (r.ok) {
      await 入组办结(projectId, me.id);
      await recordAudit({ user: me, action: "delete", entity: "ProjectMember", entityId: projectId, summary: `撤回加入${await 组员说法(projectId, me.id)}的申请` });
      刷新项目(projectId);
    }
    return r.ok ? { ok: true as const } : r;
  } catch (e) { return 不在了(e); }
}

export async function 换项目组员角色(memberId: string, roleId: string | null) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const m = await prisma.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { projectId: true, userId: true, roleId: true } });
    const r = await 换组员角色(me, memberId, roleId);
    if (r.ok && m && (roleId || null) !== m.roleId) {
      const 角色 = roleId ? (await prisma.projectRole.findUnique({ where: { id: roleId }, select: { name: true } }))?.name : null;
      await recordAudit({ user: me, action: "update", entity: "ProjectMember", entityId: m.projectId, summary: `${await 组员说法(m.projectId, m.userId)} 角色改成「${角色 ?? "不填"}」` });
      刷新项目(m.projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}

export async function 移出项目组员(memberId: string) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    const m = await prisma.projectMember.findUnique({ where: { id: String(memberId ?? "") }, select: { projectId: true, userId: true } });
    const r = await 移出组员(me, memberId);
    if (r.ok && m) {
      await recordAudit({ user: me, action: "delete", entity: "ProjectMember", entityId: m.projectId, summary: `移出${await 组员说法(m.projectId, m.userId)}` });
      刷新项目(m.projectId);
    }
    return r;
  } catch (e) { return 不在了(e); }
}
