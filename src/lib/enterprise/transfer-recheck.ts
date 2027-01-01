/**
 * 转让写库前，在写的那笔事务里再核一遍（T-0902 返修）：能不能转、归谁都是在事务外读的，读完到写之间客户可能刚被退回公海、刚被上级转给别人，
 * 或者负责人本人刚发起了申请移交。照旧读的写下去两边都说成功、各成一半：客户在公海（或已归别人）却还挂着一笔待确认的移交，谁也领不走。
 * 对不上的整批不做，抛 整批超上限 让事务回滚，调用方用 整批或不做 接住回那句话。退回公海那一侧同样的复核在 pool-recheck.ts
 */
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 整批或不做, 整批超上限 } from "@/lib/project-core/db";
import { 查完再写 } from "@/lib/check-then-write";
import { defaultClient } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 公海先领话 } from "./follow-perm";
import { 交接中的客户, 读ids, 待审核 } from "@/lib/biz-core/handover-db";
import { 等确认的申请移交, type 等确认的申请 } from "./handover-void";
import { 发起时审核人, 自己转不另审 } from "./handover-review";
import type { 组织 } from "@/lib/project-core/org-core";
import { prisma } from "@/lib/prisma";
import { 申请确认线, 看得到的项目 } from "./cross-line-transfer"; import { 有自己的项目 } from "./keep-in-team";

export const 刚进公海没转话 = "有客户刚被放进公海了，这一批都没转，请刷新后重来";
export const 刚换人没转话 = "有客户刚被别人转走了，这一批都没转，请刷新后重来";
export const 刚发起移交没转话 = "有客户刚发起了移交（等接手人确认），这一批都没转，请刷新后重来";

/**
 * 企业版公海里的客户不走转让（P-公海-04）：先领取或分配，不然客户有了负责人却还在公海，原负责人回避失效。
 * 一批里混着公海客户整批拒，同 虚线只读挡、转让挡
 */
export async function 公海挡(ids: string[], db: Pick<Prisma.TransactionClient, "customerPool"> = defaultClient): Promise<string | null> {
  if (!有规矩("移交")) return null;
  for (const 段 of 分片(ids)) if (await 看全部(() => db.customerPool.count({ where: { customerId: { in: 段 } } }))) return 公海先领话;
  return null;
}

/** 挂待确认的移交之前：们 = 判权限之前读到的（各归谁）。有进了公海的、换了负责人的、不在了的，整批不挂。只多一句查询 */
async function 挂移交前复核(tx: Prisma.TransactionClient, 们: readonly { id: string; salesOwnerId: string }[]): Promise<void> {
  if (!们.length) return;
  const 现 = new Map((await 看全部(() => 分段查(们.map((c) => c.id), (段) => tx.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } })))).map((c) => [c.id, c]));
  if (们.some((c) => 现.get(c.id)?.pool)) throw new 整批超上限(刚进公海没转话);
  if (们.some((c) => 现.get(c.id)?.salesOwnerId !== c.salesOwnerId)) throw new 整批超上限(刚换人没转话);
}

export const 接手人刚停用话 = "接手人刚被停用了，这次没发起，请另选接手人";

export type 挂上的 = { id: string; from: string; customerIds: string[]; 待审: boolean };

/** 按原负责人一人一行记待确认的移交；已经在另一笔交接里的跳过（已在 = 几位）。复核、查、写在同一笔事务里 */
export function 挂移交(发起人: string, 候选: readonly { id: string; salesOwnerId: string }[], to: string, reason: string | null, org: 组织 | null = null, 确认?: unknown, 留组 = false): Promise<{ ok: true; 值: { 发起: 挂上的[]; 已在: number } } | { ok: false; 超: string }> {
  return 整批或不做(async () => {
    const 看得到 = await 看得到的项目(prisma, 候选.map((c) => c.id)); // 放开前查：本人看不到的项目另记
    return 看全部(() => 查完再写(async (tx) => {
    await 挂移交前复核(tx, 候选);
    if (!(await tx.user.findUnique({ where: { id: to }, select: { active: true } }))?.active) throw new 整批超上限(接手人刚停用话);
    const 已在 = await 交接中的客户(候选.map((c) => c.id), tx);
    const 按人 = new Map<string, string[]>();
    for (const c of 候选) if (!已在.has(c.id)) 按人.set(c.salesOwnerId, [...(按人.get(c.salesOwnerId) ?? []), c.id]);
    const 发起: 挂上的[] = [];
    for (const [from, customerIds] of 按人) {
      // 跨线的记下选的业务线，接手人确认时按它改标签
      const 核 = org ? await 申请确认线(tx, org, 发起人, to, 候选.filter((c) => c.salesOwnerId === from && !已在.has(c.id)), 确认, 看得到) : null;
      if (核 && 核.拒 !== undefined) throw new 整批超上限(核.拒);
      // 条线总管理转自己的不另审，直接等接手人确认（系统管理员转自己的是当场转，走不到这）
      const 待审 = !!org && from === 发起人 && !自己转不另审(org, 发起人);
      const h = await tx.entHandover.create({
        data: { kind: "转让", fromUserId: from, toUserId: to, byUserId: 发起人, customerIds: JSON.stringify(customerIds), counts: JSON.stringify({ 客户: customerIds.length }), reason, ...(留组 && (await 有自己的项目(tx, customerIds)) ? { keepInTeam: true } : {}),
          // 负责人本人发起的先过审核（T-1752）：审核人记直属上级；没有在职直属上级的记空，由他那条线的总管理审
          ...(核?.线.length ? { lineConfirm: JSON.stringify(核.线) } : {}),
          ...(待审 ? { status: 待审核, reviewerId: 发起时审核人(org, from) } : {}) },
      });
      发起.push({ id: h.id, from, customerIds, 待审 });
    }
    return { 发起, 已在: 已在.size };
    }));
  });
}

/** 直接换负责人之前：事务外查过之后又冒出来的申请移交（已知 = 查到过的，转成后由 作废申请移交 收掉），整批不转；不然客户归了新负责人、那笔移交还挂着 */
export async function 直转前复核移交(tx: Prisma.TransactionClient, ids: readonly string[], 已知: readonly 等确认的申请[]): Promise<void> {
  const 知 = new Set(已知.map((r) => r.id));
  if ((await 等确认的申请移交(ids, tx)).行.some((r) => !知.has(r.id))) throw new 整批超上限(刚发起移交没转话);
}

/** 这几位里，几位的移交是 现负责人 自己发起、还没了结的（T-0926）。在写的那笔事务里、写负责人之前查 */
export async function 名下挂着移交(tx: Prisma.TransactionClient, ids: readonly string[], 现负责人: string): Promise<number> {
  const 要 = new Set(ids);
  const 行 = (await 等确认的申请移交(ids, tx)).行.filter((r) => r.fromUserId === 现负责人);
  return new Set(行.flatMap((r) => 读ids(r.customerIds)).filter((c) => 要.has(c))).size;
}

/** 客户的移交没走完时，原负责人在这位客户名下的项目不许另转（T-1777） */
export const 客户移交中项目话 = "客户正在移交，先撤回移交再转项目";

/** 撤回导入时碰上：这一行不撤。批次撤过就不能再撤，出路是撤回移交后直接转 */
export const 撤回导入移交没了结话 = "现负责人已经发起移交，还没了结，这一行没撤；请先让现负责人（或总管理）撤回移交，再直接把客户转回原负责人";
/** 撤回导入时，和客户同一负责人的项目：客户那一行因移交不撤，项目也跟着不撤，不拆成两个人（T-0933） */
export const 撤回导入项目随客户没撤话 = "所属客户的现负责人已经发起移交，还没了结，客户没撤，这个项目也跟着没撤；请先让现负责人（或总管理）撤回移交，再直接把客户和项目转回原负责人";
/** 撤回导入时，项目先因移交留下、轮到客户时移交已经收回：客户也留下，不拆成两个人（T-0935） */
export const 撤回导入客户随项目没撤话 = "撤回到一半时现负责人的移交还没了结，同一负责人的项目已经留下，客户也跟着没撤；请直接把客户和项目转回原负责人";
/** 恢复已撤回的导入时，要跟着客户一起换过去的项目：客户因移交没恢复，项目也不恢复（T-0935） */
export const 恢复导入项目随客户没恢复话 = "所属客户的现负责人已经发起移交，还没了结，客户没恢复，这个项目也跟着没恢复；要换负责人请等移交了结后直接转";
/** 恢复已撤回的导入时碰上：这一行不恢复。一批只恢复一次，出路是了结后直接转 */
export const 恢复导入移交没了结话 = "现负责人已经发起移交，还没了结，这一行没恢复；要换负责人请等移交了结后直接转";

/** 导入要把负责人换走、现负责人的移交还没了结：负责人这一格不写，进「没写进去的」明细（再导入、定冲突共用） */
export const 导入移交没了结话 = "负责人没改：现负责人已经发起移交，还没了结；请先让现负责人（或总管理）撤回移交，或让接手人拒收，再导一次。这一行其余的格照写";

/**
 * 把一次转让撤回去之前（上级撤销直接转、条线撤回转让、异议判还、撤销自动分配），在写的那笔事务里查（T-0926）：
 * 现负责人（那次转让的接手人）自己又发起了移交、还在等接手人确认的，不撤——撤了负责人改回去，那笔移交还挂着，谁也确认不了。
 * 回拦话（只报几位，不带客户名：点的人不一定看得到）；没有 = null。话要说清先去撤回移交，不叫人等确认：异议待裁定时接手人确认不了，会互相等。
 * 之后 = 移交撤回后做什么：条线撤回、异议裁定能重来，用「再来操作」；撤销条只能点一次的（直接转、自动分配）传走得通的下一步。
 * 只认现负责人名下的：原负责人更早发起、没来得及作废的那笔，撤回去正好还归他，不算
 */
export async function 撤转让前查移交(tx: Prisma.TransactionClient, ids: readonly string[], 现负责人: string, 之后 = "再来操作"): Promise<string | null> {
  const 几位 = await 名下挂着移交(tx, ids, 现负责人);
  if (!几位) return null;
  return `${几位} 位客户的新负责人已经发起移交，还没了结，${new Set(ids).size > 1 ? "为了不撤一半，这次一条都没改" : "这次没有撤"}；请先让新负责人（或总管理）撤回移交，或让接手人拒收，${之后}`;
}
