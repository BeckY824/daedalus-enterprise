"use server";

/**
 * T-1752 起只有分线行按线筛，其余两条线都列（下面讲跨线判定的话指分线行）。
 * T-0444 ②：客户页「交接中」的「改接手人」下拉里能选的人（只读）。点了「改接手人」才取一次，客户列表首屏不查。
 * 范围和 改接手人 真写时的跨线判定（交接跨线问题）是同一份：转让 = 这笔里还归交出人的客户 / 项目；
 * 离职交接 = 同样（离职 + 全部 = 名下客户，在推的别线项目留在原负责人名下、不判），离职交接也不跨业务线（offboard-handover.ts 顶上「不限业务线」是老话，服务端实际会拦）。
 * 权限同 改接手人（转让只有发起的负责人本人；离职交接发起人或总管理），没权限的不给名单。
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 待确认, 读ids, 能撤回别人的交接, 是分线行, 分线记 } from "@/lib/enterprise/handover-db";
import { 交接范围对象 } from "@/lib/enterprise/owner-same-line";
import { 能交接 } from "@/lib/enterprise/offboard-handover";
import { 交接同线可选人, 两线可选人, type 同线可选, type 两线可选 } from "@/lib/enterprise/owner-same-line-pick";

export type 改接手人候选结果 = { ok: true; 可选: 同线可选["可选"]; 话: string | null; 线?: 两线可选["线"] } | { ok: false; error: string };

export async function 取改接手人候选(id: string): Promise<改接手人候选结果> {
  const me = await requireUser();
  if (!(await 权限组织()) || typeof id !== "string" || !id) return { ok: false, error: "这笔交接已经处理过了，刷新看看" };
  const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id } }));
  if (!h || h.status !== 待确认) return { ok: false, error: "这笔交接已经处理过了，刷新看看" };
  const 离职 = h.kind === "离职";
  const 能改 = 离职
    ? (await 能撤回别人的交接(me)) || (h.byUserId === me.id && (await 能交接(me, h.fromUserId)))
    : h.kind === "转让" && h.byUserId === me.id && h.fromUserId === me.id;
  if (!能改) return { ok: false, error: "你不能改这笔交接的接手人" };
  const 范围 = { 客户: 读ids(h.customerIds), 项目: 是分线行(h.way) ? [] : 读ids(h.projectIds), ...(离职 && h.way === "全部" ? { 名下客户: h.fromUserId } : {}), 还归: h.fromUserId };
  // T-1752：普通转让单、离职整笔单两条线的人都列、各带线
  if (!是分线行(h.way)) {
    const r = await 两线可选人(await 交接范围对象(范围));
    return { ok: true, 可选: r.可选, 话: r.话, 线: r.线 };
  }
  const r = await 交接同线可选人(范围);
  // 分线行：只留这一笔那条线的人（没设线的也不列）
  const 组 = await 权限组织();
  const { 线 } = 分线记(h.counts);
  const 合 = (id: string) => 组?.成员.get(id)?.line === 线 || !!组?.成员.get(id)?.两边;
  return { ok: true, 可选: r.可选 && r.可选.filter(合), 话: r.话 };
}
