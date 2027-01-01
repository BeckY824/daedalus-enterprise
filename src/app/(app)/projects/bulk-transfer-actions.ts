"use server";

/** 项目列表勾选批量转让（T-1760）：只转勾的项目，一个个走单个的 编辑项目（改负责人），权限、跨线、接手人上限、待办、留痕、通知都在那边；上级、管理转的点确认就生效；本人名下的合成一张移交单先过审核（T-1777） */
import { 分段查 } from "@/lib/sql-chunk";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 批量转让能用, 批量转让写时能用 } from "@/lib/biz-core/paid-assign";
import { 暂停置灰话们, 只留候选的暂停话, 手工退回放行们 } from "@/lib/enterprise/leave-manual-assign";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 缺确认话, 线已变话, 批量超量话, 批量转让一次最多, type 线确认 } from "@/lib/biz-core/cross-line-confirm";
import { 权限组织 } from "@/lib/biz-core/org";
import { 挂项目单, 本人要移交, 核移交项目 } from "@/lib/flows/project-handover";
import { revalidatePath } from "next/cache";
import { 编辑项目 } from "@/actions/project-edit-actions";

const 批量缺确认话 = "跨业务线的要先确认业务线，这个没有转";
const 没看到话 = "没带上打开时看到的负责人，请刷新页面再转";
const 没开通话 = "公司没有开通批量转让（付费功能），请一个一个转：打开项目详情，用「项目转让」";

export type 批量转让结果 =
  | { ok: true; 转了: number; /** 本人名下的：等直属上级审核 / 条线总管理的等接手人确认，负责人还没变；没有就不带 */ 待审?: number; 待确认?: number; 没成: { 原因: string; 个数: number }[] }
  | { ok: false; error: string };

/** 看到的 = 点「转让」时页面上每行的负责人（项目 id → ownerId）；被别人转走的那行由 编辑项目 的撞车比对拒，没带到的行直接拒 */
export async function 批量转让项目(ids: string[], 接手人: string, 看到的?: Record<string, string | null>, 确认?: 线确认[]): Promise<批量转让结果> {
  const me = await requireUser();
  const 们 = [...new Set(ids)];
  if (!接手人) return { ok: false, error: "请选一位接手人" };
  if (们.length > 批量转让一次最多) return { ok: false, error: 批量超量话(们.length) };
  if (们.length > 1 && !(await 批量转让写时能用(prisma))) return { ok: false, error: 没开通话 }; // 付费（T-0813）；一个的和单个一样，不看
  return 在一轮里(async () => {
    const 现 = new Map((await 分段查(们, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, result: true, pooledAt: true } }))).map((p) => [p.id, p]));
    const org = await 权限组织();
    let 转了 = 0, 待审 = 0, 待确认 = 0;
    const 本人的: string[] = [];
    const 没成 = new Map<string, number>();
    // 单个那句是「这一批都没有转」，批量里同线的照转，换掉。界面总会带 确认（可以是空的）：带了还缺 = 预看之后又被改过
    const 批量话 = (话: string) => (话 === 缺确认话 ? (Array.isArray(确认) ? 线已变话 : 批量缺确认话) : 话);
    const 记 = (话: string) => 没成.set(话, (没成.get(话) ?? 0) + 1);
    for (const id of 们) {
      const p = 现.get(id); // 读不到的交给 编辑项目 说
      if (p?.result) { 记("项目已结束"); continue; }
      if (p?.pooledAt) { 记("项目在公海里，要走分配"); continue; }
      if (p?.ownerId === 接手人) { 记("本来就是接手人负责"); continue; }
      if (!看到的 || !Object.hasOwn(看到的, id)) { 记(没看到话); continue; }
      if (p && 看到的[id] === me.id && 本人要移交(org, me.id, p)) { 本人的.push(id); continue; }
      // 每个项目只带它自己那条业务线确认（T-1752）；带不带得过由 编辑项目 核
      const 本条 = Array.isArray(确认) ? 确认.filter((c) => c?.种 === "项目" && c.id === id) : [];
      const r = await 编辑项目(id, { ownerId: 接手人, 看到的: { ownerId: 看到的[id] }, ...(本条.length ? { 确认: 本条 } : {}) });
      if (r.ok && "移交" in r && r.移交) { if (r.移交 === "待审核") 待审++; else 待确认++; }
      else if (r.ok) 转了++;
      else {
        记(批量话("error" in r && r.error ? String(r.error) : "没转成"));
      }
    }
    if (本人的.length) {
      const { 过, 线, 没过 } = await 核移交项目(me, 本人的, 接手人, 看到的!, 确认);
      for (const x of 没过) 记(批量话(x.话));
      const 挂 = 过.length ? await 挂项目单(me, 过, 接手人, 线, null) : null;
      if (挂 && !挂.ok) for (const _ of 过) 记(挂.error);
      if (挂?.ok) {
        if (挂.移交 === "待审核") 待审 = 挂.项目; else 待确认 = 挂.项目;
        revalidatePath("/projects"); revalidatePath("/customers");
      }
    }
    return { ok: true as const, 转了, ...(待审 ? { 待审 } : {}), ...(待确认 ? { 待确认 } : {}), 没成: [...没成].map(([原因, 个数]) => ({ 原因, 个数 })) };
  });
}

/** 接手人下拉里暂停接收的人置灰（和详情页一样）：点「转让」时才取，平时开列表不查 */
export async function 取批量接手置灰(ids: string[]) {
  const me = await requireUser();
  if (!批量转让能用()) return { 暂停话们: {}, 待退回异议人: {} };
  const [话, 候选] = await Promise.all([暂停置灰话们(), 负责人候选()]);
  return { 暂停话们: 只留候选的暂停话(话, 候选), 待退回异议人: await 手工退回放行们(me.id, { projectIds: ids.slice(0, 批量转让一次最多) }) };
}
