/**
 * 重复咨询待补建 · 90 分钟再提醒（T-0577；客户 E-1422 选 B）：满 90 分钟还没指定 / 不补建，再提醒客户负责人的直属上级一次、并通知系统管理员
 *（系统管理员也可直接指定）；只提醒，不自动转人。挂钟计时，周末、节假日照常；夜里不发、留到早上 08:30 后第一遍（同共享确认 share-confirm.ts）。
 * 每条只提醒一次（记录里的 提醒于）。有这个提醒之前就挂着的存量（记录没有 逐条提醒 标记）：同一遍里同一位收件人合成一条，写明几条。已补建 / 已关闭、客户在公海或已不在的不提醒。
 */
import { prisma } from "@/lib/prisma"; import { 记夜扫没跑, 记夜扫结果 } from "@/lib/telemetry/job-error";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织于 } from "@/lib/biz-core/org";
import { notify } from "./notify";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 在夜里 } from "@/lib/biz-core/cn-workday";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 客户编号显示 } from "@/lib/customer-no";
import { 提醒分钟 } from "./share-confirm-core";
import { 待指定上级 } from "./repeat-inquiry";
import { 待补建栏链接 } from "./repeat-unbuilt";
import { 未建条们, 改未建条, 未建键, 条件写未建, 待补建标 } from "@/lib/biz-core/unbuilt-record";

type 一条 = { kind: "重复咨询待补建"; key: string; title: string; body: string; link: string };
export type 待补建提醒明细 = { 提醒: number; 夜里留到早上: number };

/** 钟上每分钟一遍。自己不抛；现在从参数进来（测试注入固定时钟） */
export async function 钟上待补建提醒(现在: Date = new Date()): Promise<待补建提醒明细> {
  const 明细: 待补建提醒明细 = { 提醒: 0, 夜里留到早上: 0 }; let 错: { e: unknown } | null = null, 成 = 0;
  try {
    if (await 视图中跳过()) { 记夜扫没跑("待补建提醒"); return 明细; }
    const 到点 = (交的时间: string) => 现在.getTime() - new Date(交的时间).getTime() >= 提醒分钟 * 60_000;
    const 该 = (r: { 状态: string; 提醒于?: string; 交的时间: string }) => r.状态 === "待补建" && !r.提醒于 && 到点(r.交的时间);
    const 行们 = (await 看全部(() => prisma.entDupeHit.findMany({ where: { unbuilt: { contains: 待补建标 } }, select: { id: true, unbuilt: true, customerId: true }, orderBy: { createdAt: "asc" } })))
      .filter((行) => 未建条们(行.unbuilt).some((x) => 该(x.记录)));
    if (!行们.length) return 明细;
    const 客户们 = new Map((await 看全部(() => 分段查([...new Set(行们.map((x) => x.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, customerNo: true, salesOwnerId: true, pool: { select: { customerId: true } } } })))).map((c) => [c.id, c]));
    const org = await 读组织于(prisma);
    const 夜里 = 在夜里(现在);
    const 存量 = new Map<string, 一条[]>();
    for (const 行 of 行们) {
      const c = 客户们.get(行.customerId);
      if (!c || c.pool) continue;
      let 文 = 行.unbuilt!;
      for (const { 位, 记录 } of 未建条们(文)) {
        if (!该(记录)) continue;
        if (夜里) { 明细.夜里留到早上++; continue; }
        try {
          // 先占再发：还是读到的那份原文才标「已提醒」（同一刻被指定 / 关掉 / 又追加一条 = 这一遍不发，下一遍按新的看）
          const 新 = 改未建条(文, 位, (r) => ({ ...r, 提醒于: 现在.toISOString() }));
          if (!新 || !(await 条件写未建(prisma, 行.id, 文, 新))) break;
          文 = 新;
          明细.提醒++;
          const 上 = 待指定上级(org, c.salesOwnerId);
          const 编号 = 客户编号显示(c);
          const 收 = [...new Set([...(上 ? [上] : []), ...系统管理员们(org)])];
          const 条: 一条 = {
            kind: "重复咨询待补建", key: `repeat-unbuilt-remind:${未建键(行.id, 位)}`,
            title: `老客户重复咨询满 90 分钟还没指定销售：${编号}`,
            body: `${记录.交的人.名} 交的客户 ${编号} 那次咨询还没人跟进：客户负责人接不了，线索还没建。请${上 ? "直属上级或系统管理员" : "系统管理员"}在「重复咨询待补建」里选一位接手的销售，或写原因不补建。系统不会自动转人。`,
            link: 待补建栏链接,
          };
          if (记录.逐条提醒) { await notify(收, 条); 成++; }
          else for (const id of 收) 存量.set(id, [...(存量.get(id) ?? []), 条]);
        } catch (e) {
          console.error("[待补建提醒] 一条没处理成", e); 错 ??= { e };
        }
      }
    }
    for (const [id, 条们] of 存量) {
      try {
        await notify([id], 条们.length === 1 ? 条们[0] : {
          kind: "重复咨询待补建", key: `${条们[0].key}:汇总`,
          title: `有 ${条们.length} 条老客户重复咨询满 90 分钟还没指定销售`,
          body: `这 ${条们.length} 条的客户负责人接不了，线索还没建。请在「重复咨询待补建」里逐条选一位接手的销售，或写原因不补建。系统不会自动转人。`,
          link: 待补建栏链接,
        }); 成++;
      } catch (e) {
        console.error("[待补建提醒] 汇总没发成", e); 错 ??= { e };
      }
    }
    if (错 && !成) 记夜扫结果("待补建提醒", 错, 0); else if (明细.夜里留到早上 && !成) 记夜扫没跑("待补建提醒"); // 该办的一条都没办成才算这一遍出错；夜里留着没发的不算跑成
  } catch (e) {
    console.error("[待补建提醒] 这一遍没扫成，下一遍再试", e); 记夜扫结果("待补建提醒", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
  }
  return 明细;
}
