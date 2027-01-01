/**
 * 企业版申请移交超时作废（11-10 新口径，覆盖 X-46 ⑥ 原来的「7 天提醒后一直挂着」）：
 * 负责人本人发起的申请移交（转让、发起人 = 原负责人）挂满 7 天没人处理（接手人没确认 / 拒绝，发起人没撤回）→ 自动作废，
 * 站内通知申请人一次（因超过 7 天没处理已作废，需要可重新申请）。作废前一天（挂满 6 天）先给申请人、接手人各发一条预告，
 * 预告发出满 24 小时才作废（存量里已挂满 7 天的也先预告、第二天才作废）。作废 = 什么都不转，客户、项目归属不变；客户不再算「申请中」，可以重新申请。
 * 管理发起的要确认的交接、离职交接不在这条里（不是「申请移交」）。
 *
 * 不加表、不加定时任务：挂在夜扫那个钟上（lib/project/nightly.ts），每分钟看一眼。天数从发起那天算（改过接手人也不重算）。
 * 并发：带着「还待确认」条件改，和接手人确认 / 拒绝、发起人撤回同时发生只成一个；命中 0 行就跳过，不通知、不留痕。
 * 留痕：操作日志记在「系统」名下（同超时回收）；交接行 doneById = system。
 * 通知只发一次靠 EntNotice 的 (userId, dedupeKey) 唯一键，key = handover:<id>:作废；发起人已停用不发。
 * 接手人那条「等你确认」标已读（申请没了，不用他再管）。切换视图里跳过；任何错只记日志，从不往外抛
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 系统 } from "@/lib/project-core/timeout";
import { 在一轮里, 列项, type 汇总种 } from "./digest-round";
import { 有规矩 } from "@/lib/house-rules";
import { notify } from "./notify";
import { 交接客户名 } from "./handover-names";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 读组织于 } from "@/lib/biz-core/org";
import { 审核人们 } from "./handover-review";
import { 待审核, 已作废, 在路上条件, 读ids } from "@/lib/biz-core/handover-db";

import { 移交作废天数 } from "@/lib/biz-core/handover-expire-days";
import { 是项目单, 移交几个, 移交名单, 移交审计, 移交物, 移交落点 } from "@/lib/biz-core/handover-object";
import { 记夜扫结果, 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 待我接手链接, 待我审核链接 } from "./handover-link";
import { 刷新公司自定日 } from "@/lib/biz-core/cn-workday";
import { 在夜里 } from "@/lib/biz-core/quiet-hours";

export { 移交作废天数, 移交作废说法 } from "@/lib/biz-core/handover-expire-days";
const 一天毫秒 = 24 * 60 * 60_000;

export function 移交作废键(handoverId: string): string {
  return `handover:${handoverId}:作废`;
}

/** 作废前一天的预告：同一人同一笔只收一次（EntNotice 唯一键）；「预告发没发过、什么时候发的」也就查这条，不另加列 */
export function 移交预告键(handoverId: string): string {
  return `handover:${handoverId}:作废预告`;
}

/** E-496：同一人这一轮几笔移交到期预告 / 作废 → 飞书 1 条（站内逐笔照旧；预告和作废都有分两段） */
const 预告汇总种: 汇总种 = {
  种: "预告", 类名: "移交申请即将作废", kind: "交接",
  文: (条们) => ({ 标题: `${条们.length} 笔移交申请即将自动作废`, 正文: ["这几笔移交申请快到期了，到时还没处理就自动作废，请尽快处理：", ...列项(条们)].join("\n"), 链接: 条们.some((x) => x.附) ? 待我接手链接 : "/customers" }),
};
const 作废汇总种: 汇总种 = {
  种: "作废", 类名: "移交申请已作废", kind: "交接",
  文: (条们) => ({ 标题: `${条们.length} 笔移交申请已自动作废`, 正文: ["这几笔移交申请因超时没人处理，已自动作废，都还在原负责人名下：", ...列项(条们)].join("\n"), 链接: "/customers" }),
};

/**
 * 扫一遍，返回这一遍作废了几笔。两步：
 *   1. 挂满 6 天还待确认 → 给申请人、接手人各发一条预告（明天自动作废，请尽快处理），每人只发一次（改过接手人的，新接手人没收过也补）；
 *   2. 挂满 7 天、且预告已发出满 24 小时 → 作废。上线时存量里已经挂满 7 天的，第一遍只收到预告，24 小时后才作废。
 *      两个人都停用了（没人可预告）的不等预告，满 7 天直接作废。
 */
export async function 挂起移交作废(现在: Date = new Date()): Promise<number> {
  if (!有规矩("移交")) return 0;
  try {
    if (await 视图中跳过()) { 记夜扫没跑("移交作废"); return 0; }
    await 刷新公司自定日();
    if (在夜里(现在)) return 0; // 夜里到点的等免打扰结束后第一遍再办（E-1786）
    return await 在一轮里(async (轮) => {
    const 预告线 = new Date(现在.getTime() - (移交作废天数 - 1) * 一天毫秒);
    const 截止 = new Date(现在.getTime() - 移交作废天数 * 一天毫秒);
    const 预告满一天 = 现在.getTime() - 一天毫秒;
    const 行 = (
      await 看全部(() =>
        prisma.entHandover.findMany({
          where: { kind: "转让", status: 在路上条件, createdAt: { lte: 预告线 } },
          select: { id: true, kind: true, fromUserId: true, toUserId: true, byUserId: true, customerIds: true, projectIds: true, createdAt: true, status: true, reviewerId: true, reviewedAt: true },
          orderBy: { createdAt: "asc" },
          take: 200,
        }),
      )
    ).filter((h) => h.byUserId === h.fromUserId && (h.reviewedAt ?? h.createdAt).getTime() <= 预告线.getTime());
    if (!行.length) return 0;
    const 组 = 行.some((h) => h.status === 待审核) ? await 读组织于(prisma) : null;
    const 审们 = new Map<string, string[]>();
    for (const h of 行) if (组 && h.status === 待审核) 审们.set(h.id, await 审核人们(组, h));
    // 待审核阶段的预告键单独加后缀：通过以后那一轮预告照样发得出去
    const 键of = (h: { id: string; status: string }) => 移交预告键(h.id) + (h.status === 待审核 ? ":审核" : "");
    const 人 = new Map(
      (
        await prisma.user.findMany({ where: { id: { in: [...new Set([...行.flatMap((h) => [h.byUserId, h.toUserId]), ...[...审们.values()].flat()])] } }, select: { id: true, name: true, active: true } })
      ).map((u) => [u.id, u]),
    );
    // 已发的预告：谁收过、这一笔最早哪一刻发的
    const 收过 = new Set<string>();
    const 最早预告 = new Map<string, number>();
    for (const n of await prisma.entNotice.findMany({ where: { dedupeKey: { in: 行.map(键of) } }, select: { userId: true, dedupeKey: true, createdAt: true } })) {
      收过.add(`${n.userId}\n${n.dedupeKey}`);
      最早预告.set(n.dedupeKey, Math.min(最早预告.get(n.dedupeKey) ?? Infinity, n.createdAt.getTime()));
    }
    let 作废了 = 0;
    for (const h of 行) {
      const 发起人 = 人.get(h.byUserId);
      const 接手人 = 人.get(h.toUserId);
      const ids = 读ids(h.customerIds);
      const 物 = 移交物(h), 几位 = 是项目单(h) || ids.length ? ` ${移交几个(h)}` : "客户";
      const 预告键 = 键of(h);
      // 待审核：接手人还不知道这笔，只找审核人和发起人
      const 待审 = h.status === 待审核;
      const 起 = h.reviewedAt ?? h.createdAt;
      const 在职的 = (待审 ? [发起人, ...(审们.get(h.id) ?? []).map((u) => 人.get(u))] : [发起人, 接手人]).filter((u): u is NonNullable<typeof u> => !!u?.active);
      const 要预告 = 在职的.filter((u) => !收过.has(`${u.id}\n${预告键}`));
      if (要预告.length) {
        const 已超 = 起.getTime() <= 截止.getTime();
        const 何时 = 已超 ? `已超过 ${移交作废天数} 天没人处理，24 小时后自动作废` : `明天（满 ${移交作废天数} 天）自动作废`;
        for (const u of 要预告) {
          if (待审) {
            const 给发起人 = u.id === h.byUserId;
            await 轮.记([u.id], 预告汇总种, 给发起人 ? `你移交给 ${接手人?.name ?? ""} 的${几位}` : `${发起人?.name ?? ""} 移交给 ${接手人?.name ?? ""} 的${几位}`, {
              kind: "交接",
              title: 给发起人 ? `你申请移交给 ${接手人?.name ?? ""} 的${几位}还没审核，${何时}` : `${发起人?.name ?? ""} 申请移交给 ${接手人?.name ?? ""} 的${几位}等你审核，${何时}`,
              body: 给发起人 ? `到时还没审核，申请自动作废，${物}仍在你名下；也可以现在撤回。` : `请审核通过或驳回；到时还没处理，申请自动作废，${物}留在原负责人名下。`,
              link: 给发起人 ? 移交落点(h, h.byUserId, true) : 待我审核链接,
              key: 预告键,
            }, 1, false);
            continue;
          }
          const 给接手人 = u.id === h.toUserId;
          await 轮.记([u.id], 预告汇总种, 给接手人 ? `${发起人?.name ?? ""} 移交给你的${几位}` : `你移交给 ${接手人?.name ?? ""} 的${几位}`, {
            kind: "交接",
            title: 给接手人 ? `${发起人?.name ?? ""} 申请移交给你的${几位}${何时}，请尽快处理` : `你申请移交给 ${接手人?.name ?? ""} 的${几位}${何时}，请尽快处理`,
            body: 给接手人 ? `请确认接手或拒绝；到时还没处理，申请自动作废，${物}留在原负责人名下。` : `对方还没确认。到时还没处理，申请自动作废，${物}仍在你名下；也可以现在撤回${是项目单(h) ? "" : "，或改接手人"}。`,
            link: 给接手人 ? 待我接手链接 : 移交落点(h, h.byUserId, true),
            key: 预告键,
          }, 1, 给接手人);
        }
        // 预告的时刻按这一遍的「现在」记（库里默认值是真实时钟）：作废要等它满 24 小时
        await prisma.entNotice.updateMany({ where: { dedupeKey: 预告键, userId: { in: 要预告.map((u) => u.id) } }, data: { createdAt: 现在 } });
      }
      // 满 7 天、预告发出满 24 小时才作废；没人可预告（两位都停用）的不等预告
      if (起.getTime() > 截止.getTime()) continue;
      const 预告于 = 最早预告.get(预告键);
      if (预告于 === undefined ? 在职的.length > 0 : 预告于 > 预告满一天) continue;
      const r = await 看全部(() =>
        prisma.entHandover.updateMany({ where: { id: h.id, status: h.status }, data: { status: 已作废, doneAt: 现在, doneById: 系统.id } }),
      );
      // 刚被人确认 / 拒绝 / 撤回了：不动
      if (r.count !== 1) continue;
      作废了++;
      await recordAudit({
        user: 系统, action: "assign", entity: 移交审计(h).entity, entityId: null,
        summary: `「${发起人?.name ?? h.byUserId}」申请移交给「${接手人?.name ?? h.toUserId}」的${几位}超过 ${移交作废天数} 天没人处理，申请自动作废，数据留在原负责人名下`,
        detail: { 交接: h.id, kind: "转让", 状态: 已作废, fromUserId: h.fromUserId, toUserId: h.toUserId, ...移交名单(h) },
        targets: 移交审计(h).targets,
      });
      await prisma.entNotice.updateMany({ where: { dedupeKey: { in: [`handover:${h.id}:发起`, `handover:${h.id}:审核`] }, readAt: null }, data: { readAt: 现在 } });
      // F-077：超时作废也告诉接手人（原来只通知申请人）：等确认的那条已标已读，再给一条「已作废、不用确认」站内（飞书照开关）。
      // 键同上级直转作废（handover-void.ts）的接手人那条，同一笔只记一次；只在作废发生的这一遍发，不补历史
      if (!待审 && 接手人?.active && h.toUserId !== h.byUserId) {
        await notify([h.toUserId], {
          kind: "交接",
          title: `${发起人?.name ?? ""} 申请移交给你的${几位}已因超过 ${移交作废天数} 天没处理自动作废${await 交接客户名(ids)}`,
          body: `不用再确认，${物}仍在原负责人名下。`,
          link: 移交落点(h, null),
          key: `handover:${h.id}:作废:接手`,
        });
      }
      if (发起人?.active) {
        await 轮.记([h.byUserId], 作废汇总种, `你移交给 ${接手人?.name ?? ""} 的${几位}`, {
          kind: "交接",
          title: `你申请移交给 ${接手人?.name ?? ""} 的${几位}已作废${await 交接客户名(ids)}`,
          body: `因超过 ${移交作废天数} 天没处理，这笔移交申请已自动作废，${物}仍在你名下；需要的话可以重新申请。`,
          link: 移交落点(h, h.byUserId),
          key: 移交作废键(h.id),
        });
      }
    }
    return 作废了;
    });
  } catch (e) {
    console.error("[移交作废] 这一遍没扫成，下一遍再试", e);
    记夜扫结果("移交作废", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
    return 0;
  }
}
