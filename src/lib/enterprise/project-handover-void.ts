/**
 * 上级、管理把正在单独移交的项目直接转走了（T-1777）：单里只有它就整张作废，还有别的就只去掉它、其余照旧等。和转客户的 handover-void.ts 同一做法。
 * 带着状态和名单条件改，刚被确认、撤回的命中 0 行就不通知、不留痕。转让已经成了：出错只记日志，不往外抛
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import type { 线确认 } from "@/lib/biz-core/cross-line-confirm";
import { 待审核, 已作废, 在路上条件, 直转作废记号, 读ids } from "@/lib/biz-core/handover-db";
import { 是项目单 } from "@/lib/biz-core/handover-object";
import { notify } from "./notify";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";

/** 确认线里去掉这个项目的那条：留着的话，接手人确认时对不上会被拦 */
function 去掉线(文: string | null, projectId: string): string | null {
  if (!文) return null;
  try {
    const 余 = (JSON.parse(文) as 线确认[]).filter((x) => !(x.种 === "项目" && x.id === projectId));
    return 余.length ? JSON.stringify(余) : null;
  } catch { return 文; }
}

export async function 项目直转后作废移交(谁转的: string, projectId: string, 原负责人: string, 新负责人: string, 还能试 = 2): Promise<void> {
  try {
    const 单们 = (await 看全部(() => prisma.entHandover.findMany({ where: { kind: "转让", status: 在路上条件, fromUserId: 原负责人, customerIds: "[]" } })))
      .filter((h) => 是项目单(h) && 读ids(h.projectIds).includes(projectId));
    for (const h of 单们) {
      const 余 = 读ids(h.projectIds).filter((x) => x !== projectId);
      const 改 = await 看全部(() => prisma.entHandover.updateMany({
        where: { id: h.id, status: h.status, projectIds: h.projectIds, lineConfirm: h.lineConfirm },
        data: 余.length
          ? { projectIds: JSON.stringify(余), counts: JSON.stringify({ 项目: 余.length }), lineConfirm: 去掉线(h.lineConfirm, projectId) }
          : { status: 已作废, doneAt: new Date(), doneById: 谁转的, counts: JSON.stringify({ 项目: 1, [直转作废记号]: 1 }) },
      }));
      // 正好有人点了审核通过、同时转走另一个：单子变过，重读再来；已被确认、撤回的重读就查不到了
      if (改.count !== 1) {
        if (还能试 > 0) await 项目直转后作废移交(谁转的, projectId, 原负责人, 新负责人, 还能试 - 1);
        continue;
      }
      const 名 = new Map((await prisma.user.findMany({ where: { id: { in: [谁转的, 新负责人, h.fromUserId, h.toUserId] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      const 项 = 通知文字打码((await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true } })))?.name ?? "");
      const 话 = `${名.get(谁转的) ?? "系统"} 已把项目「${项}」直接转给 ${名.get(新负责人) ?? ""}`;
      await recordAudit({
        user: { id: 谁转的, name: 名.get(谁转的) ?? "" }, action: "assign", entity: "Project", targets: { ids: [projectId] },
        summary: `直接转走了正在移交的项目，「${名.get(h.fromUserId) ?? ""}」发给「${名.get(h.toUserId) ?? ""}」的移交${余.length ? "去掉这一个" : "作废"}`,
        detail: { 交接: h.id, 状态: 余.length ? "部分作废" : 已作废, 项目: [projectId] },
      });
      if (!余.length) await prisma.entNotice.updateMany({ where: { dedupeKey: { in: [`handover:${h.id}:审核`, `handover:${h.id}:发起`] }, readAt: null }, data: { readAt: new Date() } });
      const 告诉 = [h.fromUserId, ...(h.status === 待审核 ? [] : [h.toUserId])].filter((u) => u !== 谁转的 && u !== 新负责人);
      await notify(告诉, {
        kind: "交接",
        title: 余.length ? `${话}，移交里去掉了这一个` : `${话}，原来的移交已作废`,
        body: 余.length ? `还剩 ${余.length} 个项目照旧等${h.status === 待审核 ? "审核" : "接手人确认"}。` : "不用再审核或确认。",
        link: "/projects", key: `handover:${h.id}:直转:${projectId}`,
      });
    }
  } catch (e) {
    console.error("项目直转后作废移交失败（转让已成功）", e);
  }
}
