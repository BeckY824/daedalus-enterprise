import { 读人员, 读项目, 事务里读 } from "@/lib/pack-read";
import { 记客户 } from "@/lib/enterprise/name-mask";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import type { Prisma } from "@/generated/prisma";
import type { 没算出来说明 } from "@/lib/pack-slots";
import { 看得到的项目号 } from "@/lib/agent/records-reply";
import { 包库, 包库不限范围, 整库不限范围 } from "@/lib/pack-db";
import { 限定的我 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织 } from "@/lib/enterprise/org";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 分段查 } from "@/lib/sql-chunk";
import { 一律看得到底价, 能看提成, 底价对我隐藏们, 事务里负责人的口径, 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 提成负责人, 读分配快照, 快照分配 } from "@/packs/finance/lib/commission";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 是导入单不计 } from "@/packs/finance/lib/commission-import-skip";
import { 去掉离职组员 } from "@/lib/enterprise/left-members";
import { 公式没算出来话, 没固定原因 } from "@/lib/project-core/settle-words";
import { 每人选口径开着 } from "@/lib/project-core/settle-pick-switch";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 结算状态值, 订单金额列of } from "@/lib/project/order-amount";

const prisma = 包库("财务");
const defaultClient = 包库不限范围("财务");

/** 说明里最多列几个项目（按原因的计数是全的） */
const 最多列 = 20;
/** 逐个细查原因（要读底价、口径）时一批几个 */
const 一批 = 20;

type 圈 = { /** 提成分配表里不出的行：固定快照之外的人；没快照的单上不在组的、负责人本人，没固定的再加离职组员（E-1745） */ 不出的分行?: { projectId: string; userId: string }[]; /** 表的行收到这些项目上；null = 不收 */ ids: string[] | null; /** 看得到提成的全部项目（含不列行的线下结清 / 待判定 / 异常）；不是提成表 = 空 */ 看得到提成: string[]; /** 提成表在切换视图里一个数都不给：回这句 */ 拒?: string };

/** 「每人选结算口径」关着：按公式固定过的单 X³ 不给数（T-0699） */
const 口径关着话 = "提成是按公式固定的，「每人选结算口径」关着，这里不给数，请到项目页的提成卡看";

/**
 * 回款、线索验证、提成这几张表不在团队限定层里（lib/team-scope.ts 只管客户、项目那一串），
 * 这里手动收到「看得到的项目」上，和项目详情页同一口径；提成再按 能看提成 过一遍（同提成卡）。
 * 范围用底层 defaultClient：传带钩子的 prisma 时，缓存冷着算范围的查询会走回钩子、等自己。
 */
export async function 钱表收到项目(userId: string, 提成表: boolean, 查分行 = true): Promise<圈> {
  if (!提成表) return { ids: await 看得到的项目号(userId), 看得到提成: [] };
  const 视 = 提成表 ? await 视图外部拒() : null;
  if (视) return { ids: [], 看得到提成: [], 拒: 视.error };
  // 限定的我 按可见范围认人，要整个客户端
  const 我 = await 限定的我(整库不限范围("财务"));
  const 本人 = 提成表 ? await 读人员("财务").user.findUnique({ where: { id: userId }, select: { id: true, role: true } }) : null;
  // 企业版提成一律按 能看提成 过（11-01 只认业务角色，账号管理员不再整张放行）；别的版本照旧老板看全部
  if (我 === null && !(有规矩("财务") || 本人?.role !== "ADMIN")) return { ids: null, 看得到提成: [] };
  const 口 = await 开AI口(userId); // 别线公海项目的钱不给（T-0803）
  const 项目们 = await 读项目("财务").project.findMany({ where: 口.项目(), select: { id: true, ownerId: true, pooledAt: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true, result: true, entCommission: { select: { fixedMode: true, fixedAt: true, fixedOwnerId: true, fixedShares: true } } } });
  const 组员 = await 分段查(项目们.map((p) => p.id), (段) => 事务里读("财务", "项目", prisma).projectMember.findMany({ where: { projectId: { in: 段 }, inviteStatus: "JOINED" }, select: { projectId: true, userId: true } }));
  const 在组of = new Map<string, Set<string>>();
  for (const m of 组员) (在组of.get(m.projectId) ?? 在组of.set(m.projectId, new Set()).get(m.projectId)!).add(m.userId);
  let 看得到 = 项目们;
  if (本人) {
    const org = await 读组织();
    看得到 = 项目们.filter((p) => 能看提成(本人, p, 在组of.get(p.id) ?? new Set(), org, 提成负责人(p.ownerId, p.entCommission)));
  }
  // 标了「提成已线下结清」或「待判定」（E-566）的项目不在系统计提（E-564），提成 / 提成分配两张表都不列；结局「异常状态」（E-789）同样不列，改回进程后再出现。
  // 不列的这三类由下面 没算出来的提成 说明原因（T-0756），不让模型答「没有提成记录」
  const 快of = new Map(看得到.flatMap((p) => { const 快 = 读分配快照(p.entCommission); return 快 ? [[p.id, 快照分配(快).在组] as const] : []; }));
  const 按id = new Map(看得到.map((p) => [p.id, p]));
  const 没固定 = new Set(看得到.filter((p) => !p.entCommission?.fixedAt).map((p) => p.id));
  const 分行 = await 分段查(查分行 ? [...按id.keys()] : [], (段) => prisma.entCommissionSplit.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, userId: true } }));
  // 离职的人几个项目合成一次查
  const 没离职 = await 去掉离职组员(包库("财务"), [...new Set(分行.filter((s) => 没固定.has(s.projectId)).map((s) => s.userId))]);
  // 没快照的单（没固定的、老单）和提成卡的 分到每人 同一个「谁在分」：进了组、不是提成负责人；没固定的再去掉离职组员
  const 不出 = 分行.filter((s) => {
    const 快 = 快of.get(s.projectId);
    if (快) return !快.has(s.userId);
    const p = 按id.get(s.projectId)!;
    return !在组of.get(p.id)?.has(s.userId) || s.userId === 提成负责人(p.ownerId, p.entCommission) || (没固定.has(p.id) && !没离职.has(s.userId));
  });
  return { ids: 看得到.filter((p) => !不计提原因(p) && !口径关着(p)).map((p) => p.id), 看得到提成: 看得到.map((p) => p.id), ...(不出.length ? { 不出的分行: 不出 } : {}) };
}

export const 口径关着 = (p: { entCommission: { fixedMode: string | null } | null }) => p.entCommission?.fixedMode === "公式" && !每人选口径开着();

export function 不计提原因(p: { result: string | null; commissionOfflineSettledAt: Date | null; commissionOfflinePendingAt: Date | null }): string | null {
  if (p.result === "异常状态") return 没固定原因.异常;
  if (p.commissionOfflineSettledAt) return 没固定原因.线下结清;
  return p.commissionOfflinePendingAt ? 没固定原因.待判定 : null;
}

/** 编译好的 where 里：挂在项目上的条件（project 那几段）和提成分配「成员」条件。别的条件（定格时间、金额…）没固定的项目本来就没有值，不拿来筛 */
function 问到的项目(where: Record<string, unknown>): Prisma.ProjectWhereInput[] {
  const 段们 = (Array.isArray(where.AND) ? where.AND : []) as Record<string, unknown>[];
  return 段们.flatMap((x): Prisma.ProjectWhereInput[] => {
    if (x.project) return [(x.project as { is: Prisma.ProjectWhereInput }).is];
    if (!("userId" in x)) return [];
    const 人 = x.userId as string;
    return [{ OR: [{ ownerId: 人 }, { members: { some: { userId: 人, inviteStatus: "JOINED" } } }, { entCommissionSplits: { some: { userId: 人 } } }] }];
  });
}


/**
 * 查提成 / 提成分配时附的一段：这次问到、看得到提成、但还没固定（或不在系统计提）的项目，各卡在哪（T-0756）。
 * 只说订单阶段的；点了项目条件来问的，没进订单阶段的也说一句。看不到提成的项目不在 看得到提成 里，一个字不出。
 * 底价对看的人（userId）隐藏的项目，卡在溢价分档上的只说「说不准」（T-0698，同提成卡）。
 * where = 编译出来的那份；另排 = 只因创建人看得到的项目这类要排掉的条件。没有要说的 = null
 */
export async function 没算出来的提成(userId: string, 看得到提成: string[], where: Record<string, unknown>, 点了项目: boolean, 另排?: Prisma.ProjectWhereInput): Promise<没算出来说明 | null> {
  if (!有规矩("财务") || !看得到提成.length) return null;
  const 范围: Prisma.ProjectWhereInput[] = [
    ...问到的项目(where), ...(另排 ? [另排] : []),
    点了项目 ? { OR: [{ phase: "订单" }, { result: null }] } : { phase: "订单" },
    { OR: [{ entCommission: { is: null } }, { entCommission: { is: { fixedAt: null } } }, ...(每人选口径开着() ? [] : [{ entCommission: { is: { fixedMode: "公式" } } }]), { commissionOfflineSettledAt: { not: null } }, { commissionOfflinePendingAt: { not: null } }, { result: "异常状态" }] },
  ];
  const 口 = await 开AI口(userId);
  const 们 = (await 分段查(看得到提成, (段) => 读项目("财务").project.findMany({ where: 口.项目({ AND: [{ id: { in: 段 } }, ...范围] }),
    select: { id: true, name: true, result: true, ownerId: true, customerId: true, pooledAt: true, settleCurrency: true, settleStatus: true, settleAmount: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true, updatedAt: true, ...订单金额列of(结算开着()), members: { where: { inviteStatus: "JOINED" }, select: { userId: true } }, entCommission: { select: { basePrice: true, fixedMode: true } } },
  }))).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  if (!们.length) return null;
  const 开 = 结算开着();
  const 我 = await 读人员("财务", "不限范围").user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  const 问的人 = 我 ?? { id: userId, role: "" }, org = await 读组织();
  const 藏 = await 底价对我隐藏们(问的人, 们.map((p) => p.ownerId), org, 包库不限范围("财务")), 藏公式 = !一律看得到底价(问的人, org);
  const 按公式的 = new Set<string>();
  for (const id of new Set(们.map((p) => p.ownerId))) if ((await 事务里负责人的口径(包库不限范围("财务"), id)).口径 === "公式") 按公式的.add(id);
  const 原因of = async (p: (typeof 们)[number]): Promise<string> => {
    const 不计 = 不计提原因(p);
    if (不计) return 不计;
    if (p.phase !== "订单") return 没固定原因.没进订单;
    if (!p.entCommission?.fixedMode && (await 是导入单不计(包库不限范围("财务"), p.id))) return 没固定原因.导入单;
    if (开 && !(p.settleStatus === 结算状态值.已确认 && p.settleAmount != null)) return 没固定原因.没确认;
    if (口径关着(p)) return 口径关着话;
    // 按公式提成：缺什么、谁能看到缺的是哪一项，都照提成卡那一份（T-0699）
    if (按公式的.has(p.ownerId)) {
      const t = await 读项目提成(问的人, p, p.members.map((m) => m.userId), org, () => "", 包库不限范围("财务"));
      return 公式没算出来话(t?.提示 ?? t?.公式?.没数, t?.公式?.后);
    }
    // 旧的底价 0 当没填：没固定的原因 判不出来时按没底价说
    return (await 没固定的原因(包库不限范围("财务"), p, 藏.get(p.ownerId) ?? true, 藏公式)) ?? (p.entCommission?.basePrice === 0 ? 没固定原因.没底价 : 没固定原因.说不准);
  };
  const 行: { 项目: string; 原因: string }[] = [];
  for (let i = 0; i < 们.length; i += 一批)
    行.push(...(await Promise.all(们.slice(i, i + 一批).map(async (p) => 记客户({ 项目: 公海名打码(p.name, !!p.pooledAt) || "未命名项目", 原因: await 原因of(p) }, p.customerId)))));
  const 按原因: Record<string, number> = {};
  for (const x of 行) 按原因[x.原因] = (按原因[x.原因] ?? 0) + 1;
  return {
    说明: "这些项目用户看得到，只是提成还没算出来（或不在系统计提），没进上面的结果和总数；回答时照「原因」说清卡在哪（原因里说要撤销确认的照说，别说成会自动固定），不要说「没有提成记录」，也不要说成 0。只按问到的项目 / 成员收，没按时间、金额条件筛。离职组员（市场成员除外）在没固定的单上不再分提成、归项目负责人，问到的是离职组员（只做市场的除外）才照这句说",
    按原因,
    项目: 行.slice(0, 最多列),
    ...(行.length > 最多列 ? { 没列出: 行.length - 最多列 } : {}),
  };
}

/** 以前存的底价 0 当没填（E-1540 第 4 条「必须大于 0」）：没固定的行回空，不让模型念成「底价 0」；已固定的照旧 */
export function 旧零底价当没填(rows: Record<string, unknown>[]): void {
  for (const r of rows) if (r.basePrice === 0 && !r.fixedAt) r.basePrice = null;
}
