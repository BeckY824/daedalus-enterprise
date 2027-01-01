/**
 * 12-22 终审 5：上级 / 条线总管理 / 系统管理员直接转客户时，负责人本人还在等接手人确认的那份转让申请（申请移交）作废，
 * 并通知两边（负责人本人、原接手人）。答 E-335:20「两套转让记录」。
 * 申请里的客户都在这次转的里面 = 整份作废（状态「已作废」，同 7 天超时作废）；只覆盖了一部分 = 把这几位从申请里去掉，申请余下的照旧等确认。
 * 带着「还待确认」条件改：刚被接手人确认 / 拒收 / 本人撤回的命中 0 行，不通知、不留痕。任何错只记日志，不往外抛（转让已经成了）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { notify } from "./notify";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 去掉过的, 点名客户 } from "./handover-missed";
import { 待审核, 已作废, 在路上, 在路上条件, 直转作废记号, 读ids } from "@/lib/biz-core/handover-db";

export type 等确认的申请 = { id: string; fromUserId: string; toUserId: string; byUserId: string; customerIds: string; counts: string };

/**
 * 这几位客户上还在等确认的转让申请。其他 = 里面有不是负责人本人发起的（老数据），那种不作废，照旧由 移交中挡 拦
 */
export async function 等确认的申请移交(ids: readonly string[], db: Pick<Prisma.TransactionClient, "entHandover"> = prisma): Promise<{ 行: 等确认的申请[]; 其他: boolean }> {
  const 要 = new Set(ids);
  const 行 = (await 看全部(() => db.entHandover.findMany({ where: { kind: "转让", status: 在路上条件 }, select: { id: true, fromUserId: true, toUserId: true, byUserId: true, customerIds: true, counts: true } })))
    .filter((r) => 读ids(r.customerIds).some((c) => 要.has(c)));
  return { 行, 其他: 行.some((r) => r.byUserId !== r.fromUserId) };
}

/** 通知里点名已转走的几位（按收的人打码，T-1226） */
async function 转走的(ids: readonly string[], 收: string): Promise<string> {
  const 话 = await 点名客户(ids, 收);
  return 话 ? `已转走的：${话}。` : "";
}

export async function 作废申请移交(
  me: { id: string; name: string },
  行: readonly 等确认的申请[],
  转成了: readonly string[],
  新负责人: string,
): Promise<void> {
  try {
    const 转 = new Set(转成了);
    const 接 = (await prisma.user.findUnique({ where: { id: 新负责人 }, select: { name: true } }))?.name ?? "";
    for (const h0 of 行) {
      // 现读这一行、按库里现值重算余下的客户（调用方的快照可能已过时：两位上级同时直转同一份申请里的不同客户）；乐观锁没命中就再读再试，最多 3 次
      let h = h0, 全: string[] = [], 余: string[] = [], 去掉: string[] = [], 累计 = 0, 成 = false, 待审 = false;
      const 现在 = new Date();
      for (let 次 = 0; 次 < 3 && !成; 次++) {
        const 现 = await 看全部(() => prisma.entHandover.findUnique({ where: { id: h0.id }, select: { id: true, fromUserId: true, toUserId: true, byUserId: true, customerIds: true, counts: true, status: true, kind: true } }));
        if (!现 || !(在路上 as string[]).includes(现.status) || 现.kind !== "转让") break;
        h = 现;
        待审 = 现.status === 待审核;
        全 = 读ids(h.customerIds);
        余 = 全.filter((c) => !转.has(c));
        去掉 = 全.filter((c) => 转.has(c));
        if (!去掉.length) break;
        // 累计已被直接转走的位数：此前几次部分作废记在 counts.已被直接转走 里
        let 此前 = 0;
        try { 此前 = Number((JSON.parse(h.counts) as Record<string, unknown>).已被直接转走) || 0; } catch { /* counts 坏了从 0 算 */ }
        累计 = 此前 + 去掉.length;
        const r = await 看全部(() =>
          余.length
            ? prisma.entHandover.updateMany({ where: { id: h.id, status: 现.status, customerIds: h.customerIds }, data: { customerIds: JSON.stringify(余), counts: JSON.stringify({ 客户: 余.length, 已被直接转走: 累计, 去掉: [...去掉过的(h.counts), ...去掉] }) } })
            : prisma.entHandover.updateMany({ where: { id: h.id, status: 现.status, customerIds: h.customerIds }, data: { status: 已作废, doneAt: 现在, doneById: me.id, counts: JSON.stringify({ 客户: 全.length, 已被直接转走: 累计, [直转作废记号]: 1 }) } }),
        );
        成 = r.count === 1;
      }
      if (!成) continue;
      const 人 = new Map((await prisma.user.findMany({ where: { id: { in: [h.byUserId, h.toUserId] } }, select: { id: true, name: true, active: true } })).map((u) => [u.id, u]));
      const 本人 = 人.get(h.byUserId);
      const 原接手 = 人.get(h.toUserId);
      const 几位 = `${去掉.length} 位客户`;
      await recordAudit({
        user: me, action: "assign", entity: "Customer", entityId: null,
        summary: `${me.name} 直接把 ${几位}转给「${接}」，「${本人?.name ?? h.byUserId}」发给「${原接手?.name ?? h.toUserId}」的转让申请${余.length ? "里这几位" : ""}作废`,
        detail: { 交接: h.id, kind: "转让", 状态: 余.length ? "部分作废" : 已作废, fromUserId: h.fromUserId, toUserId: h.toUserId, 客户: 去掉 },
        targets: { ids: 去掉 },
      });
      // 全作废：原接手人那条「发起」标已读；部分作废：申请还有人等他确认，不标已读，只把标题 / 正文改成说清哪几位已被上级转走
      if (待审) {
        if (!余.length) await prisma.entNotice.updateMany({ where: { dedupeKey: `handover:${h.id}:审核`, readAt: null }, data: { readAt: 现在 } });
      } else if (余.length) {
        // 不带「未读」条件：他已读过也要把标题改对，并置回未读（再提醒一次）；位数按累计已被直接转走的算（counts.已被直接转走）
        await prisma.entNotice.updateMany({
          where: { userId: h.toUserId, dedupeKey: `handover:${h.id}:发起` },
          data: { title: `${本人?.name ?? ""} 发给你的转让申请：其中 ${累计} 位已由 ${me.name} 直接转走，其余仍待你确认`, body: 通知文字打码(`还剩 ${余.length} 位客户待你确认。${await 转走的([...去掉过的(h.counts), ...去掉], h.toUserId)}`), readAt: null },
        });
      } else {
        await prisma.entNotice.updateMany({ where: { userId: h.toUserId, dedupeKey: `handover:${h.id}:发起`, readAt: null }, data: { readAt: 现在 } });
      }
      const 话 = `${me.name} 已直接把 ${几位}转给 ${接}`;
      // 部分作废：申请还在，原接手人只留上面改过的那一条「其余仍待你确认」，不再补「已作废」；发起人也说成部分作废
      if (本人?.active && h.byUserId !== me.id) {
        await notify([h.byUserId], {
          kind: "交接",
          title: 余.length ? `你发给 ${原接手?.name ?? ""} 的转让申请：其中 ${去掉.length} 位已由 ${me.name} 直接转给 ${接}，其余仍待${待审 ? "审核" : "对方确认"}` : `你发给 ${原接手?.name ?? ""} 的转让申请已作废：${话}`,
          body: 余.length ? `还剩 ${余.length} 位客户待${待审 ? "审核" : "对方确认"}。${await 转走的(去掉, h.byUserId)}` : "客户已按新的转让生效，不用再等确认。",
          link: "/customers", key: 余.length ? `handover:${h.id}:部分作废:${[...去掉].sort().join(",")}` : `handover:${h.id}:作废:本人`,
        });
      }
      if (!待审 && !余.length && 原接手?.active && h.toUserId !== me.id && h.toUserId !== 新负责人) {
        await notify([h.toUserId], { kind: "交接", title: `${本人?.name ?? ""} 发给你的转让申请已作废：${话}`, body: "不用再确认。", link: "/customers", key: `handover:${h.id}:作废:接手` });
      }
    }
  } catch (e) {
    console.error("作废申请移交失败（转让已成功）", e);
  }
}
