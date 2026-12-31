/**
 * 交接条上审核相关的三组读数（T-1752）：等我审核、我发起的审核中、我被驳回的。只读，不是企业版回空。
 * 查库次数不随单子条数涨：单子、人名、客户名、项目名、驳回通知各一次取回，内存里分
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/enterprise/org";
import { 审核人们, 组织里的审核人 } from "@/lib/enterprise/handover-review";
import { 读ids } from "@/lib/enterprise/handover-db";
import { 是项目单 } from "@/lib/enterprise/handover-object";
import { 我相关的交接, 审核要看的, 已驳回 } from "@/lib/enterprise/handover-mine";
import { 列几位 } from "@/lib/enterprise/handover-will-skip";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 看得到的项目 } from "@/lib/enterprise/cross-line-transfer";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

export type 审核线 = Pick<线确认, "种" | "id" | "原线" | "新线"> & { 名: string };

export type 审核行 = {
  id: string;
  /** 前几位客户名用顿号连，多出的写「等 N 位」 */
  客户名: string;
  从谁: string;
  给谁: string;
  /** 页面上看到的接手人，通过、驳回时原样带回 */
  接手人id: string;
  /** 跨线确认过的客户和项目各一条（不跨线的单为空）；原线 = 原来没标时为 null，新线 = 发起人选的 */
  线们: 审核线[];
  /** 单独转项目的单（T-1777）：交的每个项目和它现在的业务线；这时 客户名 为空。客户的单不带 */
  项目们?: { id: string; 名: string; 业务线: string | null }[];
  理由: string | null;
  /** 发起时勾了「原负责人留在项目组」 */
  留组: boolean;
  /** 审核中 = 能审的几位；被驳回 = 驳回的那位；等我审核的为 null */
  审核人名: string | null;
  驳回理由: string | null;
  /** 待审核的是发起时刻，被驳回的是驳回时刻 */
  at: string;
};

function 读线们(s: string | null): 线确认[] {
  try { const v: unknown = JSON.parse(s || "[]"); return Array.isArray(v) ? (v as 线确认[]) : []; } catch { return []; }
}

export async function 审核相关(): Promise<{ 等我审核: 审核行[]; 我发起的审核中: 审核行[]; 我被驳回的: 审核行[] }> {
  const me = await requireUser();
  const 空 = { 等我审核: [], 我发起的审核中: [], 我被驳回的: [] };
  const org = await 权限组织();
  if (!org) return 空; // 不是企业版的没有组织，到这就停
  const 打 = await 名字打码器(); // 在 看全部 外认人
  const 单们 = await 看全部(async () => (await 我相关的交接(me.id)).filter((h) => 审核要看的(h, me.id)));
  if (!单们.length) return 空;
  // 发起人看自己的单：跟着客户走、他看不到的项目不带（编号、名字、业务线都不带）；审核人照旧全列。在 看全部 外按本人的范围查
  const 我的单 = 单们.filter((h) => h.byUserId === me.id && h.lineConfirm !== null);
  const 我看得到 = 我的单.length ? await 看得到的项目(prisma, [...new Set(我的单.flatMap((h) => 读ids(h.customerIds)))]) : new Set<string>();
  // 看全部：审核人未必看得到单子里的客户
  return 看全部(async () => {
    // 组织里找得到审核人的不查库；找不到的（没有别的总管理）才查，按发起人各查一次，不随单子数查
    const 独 = new Map<string, Promise<string[]>>();
    const 能审的 = async (h: (typeof 单们)[number]) => {
      const 有 = 组织里的审核人(org, h);
      if (有.length) return 有;
      if (!独.has(h.fromUserId)) 独.set(h.fromUserId, 审核人们(org, h));
      return 独.get(h.fromUserId)!;
    };
    const 审: typeof 单们 = [];
    const 发: typeof 单们 = [];
    const 驳: typeof 单们 = [];
    const 审者 = new Map<string, string[]>();
    for (const h of 单们) {
      if (h.status === 已驳回) { 驳.push(h); if (h.reviewerId) 审者.set(h.id, [h.reviewerId]); continue; }
      const 们 = await 能审的(h);
      if (们.includes(me.id)) 审.push(h);
      else if (h.byUserId === me.id) { 发.push(h); 审者.set(h.id, 们); }
    }
    const 行 = [...审, ...发, ...驳], 审id = new Set(审.map((h) => h.id));
    if (!行.length) return 空;
    const 人ids = [...new Set([...行.flatMap((h) => [h.fromUserId, h.toUserId]), ...[...审者.values()].flat()])];
    const 人 = new Map((await 分段查(人ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
    const 线 = new Map(行.map((h) => [h.id, 读线们(h.lineConfirm)]));
    const 全线 = [...线.values()].flat();
    const 客ids = [...new Set([...行.flatMap((h) => 读ids(h.customerIds).slice(0, 列几位)), ...全线.filter((x) => x.种 === "客户").map((x) => x.id)])];
    const 客 = new Map((await 分段查(客ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } }))).map((c) => [c.id, 打.名(公海名打码(客户显名(c), !!c.pool), c.id)]));
    const 项ids = [...new Set([...全线.filter((x) => x.种 === "项目").map((x) => x.id), ...行.filter(是项目单).flatMap((h) => 读ids(h.projectIds))])];
    const 项行 = await 分段查(项ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true, ownerId: true, bizLine: true, customer: { select: { pool: { select: { customerId: true } } } } } }));
    const 项底 = new Map(项行.map((p) => [p.id, p]));
    const 项 = new Map(项行.map((p) => [p.id, 打.名(公海名打码(p.name, !!p.customer.pool), p.customerId)]));
    // 驳回理由单子上不存，取发给发起人的那条通知
    const 因 = new Map((await 分段查(驳.map((h) => `handover:${h.id}:已驳回`), (段) => prisma.entNotice.findMany({ where: { userId: me.id, dedupeKey: { in: 段 } }, select: { dedupeKey: true, body: true } })))
      .map((n) => [n.dedupeKey, /理由：([\s\S]*)$/.exec(n.body ?? "")?.[1] ?? null]));
    const 名 = (id: string) => 人.get(id) ?? "（已删除的成员）";
    const 成行 = (h: (typeof 单们)[number]): 审核行 => {
      const ids = 读ids(h.customerIds), 单 = 是项目单(h);
      // 发起人只列还在自己名下的；审核人全列
      const 列得出 = (id: string) => 审id.has(h.id) || 我看得到.has(id) || (单 && 项底.get(id)?.ownerId === me.id);
      const 列出 = ids.slice(0, 列几位).map((id) => 客.get(id)).filter(Boolean).join("、");
      return {
        id: h.id, 客户名: ids.length > 列几位 ? `${列出} 等 ${ids.length} 位` : 列出,
        ...(单 ? { 项目们: 读ids(h.projectIds).filter(列得出).map((id) => ({ id, 名: 项.get(id) ?? "（已删除的项目）", 业务线: 项底.get(id)?.bizLine ?? null })) } : {}),
        从谁: 名(h.fromUserId), 给谁: 名(h.toUserId), 理由: h.reason, 接手人id: h.toUserId, 留组: !!h.keepInTeam,
        线们: 线.get(h.id)!.filter((x) => x.种 === "客户" || 列得出(x.id)).map((x) => ({ 种: x.种, id: x.id, 名: (x.种 === "项目" ? 项 : 客).get(x.id) ?? `（已删除的${x.种}）`, 原线: x.原线, 新线: x.新线 })),
        审核人名: 审者.get(h.id)?.map(名).join("、") || null,
        驳回理由: 因.get(`handover:${h.id}:已驳回`) ?? null,
        at: ((h.status === 已驳回 ? h.doneAt : null) ?? h.createdAt).toISOString(),
      };
    };
    // 被驳回的按驳回时刻新的在前
    驳.sort((a, b) => (b.doneAt?.getTime() ?? 0) - (a.doneAt?.getTime() ?? 0));
    return { 等我审核: 审.map(成行), 我发起的审核中: 发.map(成行), 我被驳回的: 驳.map(成行) };
  });
}
