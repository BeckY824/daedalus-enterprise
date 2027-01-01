/**
 * X³ 查提成时另附一段：固定提成里提问人本人那一份由程序算好、带币种、按币种分开合计（T-1415），不让模型拿总额乘比例自己算。
 * 打不开的项目（换了负责人、退了组、进了公海、只因建档看得到，T-1291）：只对固定时记着的本人放行，只给项目名、固定时间、本人金额；客户、联系人、底价、别人的金额一律不带；
 * 查询条件里只认两类（按打不开的项目的别的字段筛，有没有命中本身就会露出那些字段）：定格时间两段都收（问更新时间的也按定格时间收）；带了项目条件时打不开的不给、看得到的按它收。
 * 带了「成员 / 归属人」而且筛的不是本人：两段都不给。比例、设置人、金额等一律不套（套了会漏单）
 */
import { 读项目 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import type { 一段, 本人提成说明 } from "@/lib/pack-slots";
import { 包库不限范围 } from "@/lib/pack-db";
import { 有规矩 } from "@/lib/house-rules";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 金额 as 金额格式, 按币种合计 } from "@/lib/currency";
import { 分到每人, 读分配快照, 快照分配, 固定提成币种 } from "@/packs/finance/lib/commission";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 仅创建人ids, 仅创建人条件 } from "@/lib/project/list";
import { 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 订单金额列 } from "@/lib/project-core/order-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 不计提原因, 口径关着 } from "@/packs/finance/lib/agent/commission-unfixed";

const defaultClient = 包库不限范围("财务");

const 最多列 = 50;
const 照说 = "本人那份和合计照这里的数说，不许用提成总额乘分配比例自己算，不同币种不许相加、不换算";


const 列们 = { fixedOwnerId: true, projectId: true, fixedAt: true, fixedTotal: true, fixedShares: true, fixedMode: true, fixedCurrency: true, basePriceCurrency: true,
  project: { select: { id: true, name: true, ownerId: true, pooledAt: true, result: true, ...订单金额列, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true,
    members: { where: { inviteStatus: "JOINED" }, select: { userId: true } }, entCommissionSplits: { select: { userId: true, percent: true } } } } } as const;
const 固定过 = { fixedAt: { not: null }, fixedTotal: { not: null }, project: { is: { deletedAt: null } } } as const;

/** 每行提成的币种，同提成卡：成交币种在多合同开着时取合同合计 */
async function 配币种<T extends { fixedMode: string | null; fixedCurrency: string | null; basePriceCurrency: string | null; project: Parameters<typeof 改写合同列>[0][number] & Parameters<typeof 订单展示金额含来源>[0] }>(们: T[]) {
  const 开 = 结算开着();
  const 合同后 = new Map((await 改写合同列(们.map((c) => c.project), defaultClient)).map((p) => [p.id, p]));
  return 们.map((c) => ({ ...c, 币: 固定提成币种(c, c.project.currency, 订单展示金额含来源(合同后.get(c.project.id)!, 开).币种, 开) }));
}

/** 提成表行上「提成总额」的币种（T-1415），没固定的行不给 */
export async function 配提成币种(rows: Record<string, unknown>[]): Promise<void> {
  const 们 = await 分段查(rows.filter((r) => r.fixedTotal != null).map((r) => String(r.projectId)), (段) => defaultClient.entCommission.findMany({ where: { projectId: { in: 段 } }, select: 列们 }));
  const 币 = new Map((await 配币种(们)).map((c) => [c.projectId, c.币]));
  for (const r of rows) if (币.has(String(r.projectId))) r["提成总额币种"] = 币.get(String(r.projectId));
}

type 段条件 = Record<string, unknown> & { OR?: Record<string, unknown>[] };
const 头一支 = (x: 段条件) => x.OR?.[0] ?? x;
/** 「成员 / 归属人」那一段筛的是不是别人；认不出的形状按别人算 */
function 筛别人(x: 段条件, userId: string): boolean {
  const 支 = 头一支(x);
  const k = ["userId", "fixedOwnerId"].find((k) => k in 支);
  if (!k) return false;
  const v = 支[k] as { in?: string[]; notIn?: string[]; not?: string | null } | string | null;
  if (v === userId) return false;
  if (!v || typeof v !== "object") return true;
  return !(v.in?.includes(userId) || (v.notIn && !v.notIn.includes(userId)) || ("not" in v && v.not !== userId));
}

/** 查 = 这次查询编译出的条件（AND 各段）和带没带关联（项目）条件 */
export async function 打不开的本人提成(userId: string, 看得到提成: readonly string[], 查: { where: { AND?: unknown }; 有关联: boolean }): Promise<本人提成说明 | null> {
  if (!有规矩("财务")) return null;
  const 段们 = (查.where.AND ?? []) as 段条件[];
  if (段们.some((x) => 筛别人(x, userId))) return null;
  const 时间段: 段条件[] = 段们.flatMap((x) => ("fixedAt" in 头一支(x) ? [x] : "updatedAt" in x ? [{ fixedAt: x.updatedAt }] : []));
  const 项目段 = 段们.filter((x) => "project" in 头一支(x));
  const 记着的 = await defaultClient.entCommission.findMany({
    // 本人是固定时的负责人，或固定时记下的分配里有他（组员）
    where: { ...固定过, OR: [{ fixedOwnerId: userId }, { fixedShares: { contains: `"userId":${JSON.stringify(userId)}` } }], AND: 时间段 },
    orderBy: { fixedAt: "desc" },
    select: 列们,
  });
  // 只因建档看得到的项目，提成、提成分配两张表不出它（tools.ts 创建人钱表），这里也算打不开
  const 仅创 = await 仅创建人ids({ id: userId });
  const 建档查 = [...new Set([...记着的.map((c) => c.projectId), ...看得到提成])];
  const 只建档 = 仅创.size ? new Set((await 分段查(建档查, (段) => 读项目("财务", "不限范围").project.findMany({ where: { AND: [{ id: { in: 段 } }, 仅创建人条件({ id: userId }, 仅创)] }, select: { id: true } }))).map((p) => p.id)) : new Set<string>();
  const 看得到 = new Set(看得到提成.filter((id) => !只建档.has(id)));
  // 看得到的按看得到的项目取（分配行一条都没有的负责人单也要算上）：老单没记快照的，照提成卡用现在的分配和组员算
  const 查到 = (await 分段查([...看得到], (段) => defaultClient.entCommission.findMany({ where: { ...固定过, projectId: { in: 段 }, AND: [...项目段, ...时间段] }, select: 列们 })))
    .sort((a, b) => b.fixedAt!.getTime() - a.fixedAt!.getTime());
  const 算 = async (候选: typeof 记着的) => 配币种(候选.flatMap((c) => {
    if (不计提原因(c.project) || 口径关着({ entCommission: c })) return [];
    const 快 = 读分配快照(c);
    const 照 = 快 ? 快照分配(快) : { 分: c.project.entCommissionSplits, 在组: new Set(c.project.members.map((m) => m.userId)) };
    const 我的 = 分到每人(c.fixedTotal, c.fixedOwnerId ?? c.project.ownerId, 照.分, 照.在组).find((x) => x.userId === userId)?.金额;
    return 我的 == null ? [] : [{ ...c, 我的 }];
  }));
  // 打不开的只认固定时记下的快照
  const 打不开 = 查.有关联 ? [] : await 算(记着的.filter((c) => !看得到.has(c.projectId) && c.fixedShares));
  const 开着的 = await 算(查到);
  if (!打不开.length && !开着的.length) return null;
  const 叫 = (c: (typeof 打不开)[number]) => 公海名打码(c.project.name, !!c.project.pooledAt) || "未命名项目";
  const 段 = <行>(们: typeof 打不开, 行: (c: (typeof 打不开)[number]) => 行): 一段<行> => ({
    项目: 们.slice(0, 最多列).map(行),
    // 合计含没列出的
    ...(们.length ? { 本人合计: 按币种合计(们, (c) => c.我的, (c) => c.币).map((x) => 金额格式(Math.round(x.合计 * 100) / 100, x.币种)).join("、") } : {}),
    ...(们.length > 最多列 ? { 没列出: 们.length - 最多列 } : {}),
  });
  return {
    说明: [
      `这里只是提问人本人的份额，问别人的提成不能拿这里的数当别人的。${照说}`,
      ...(打不开.length ? ["「项目」这一段现在打不开，只是固定提成里本人那一份记在他名下，只能说项目名、固定时间、本人金额，别的查不到；它们没进上面的结果和总数，只按定格时间收，别的筛选条件没按它们筛"] : []),
      ...(开着的.length ? ["「看得到的」这一段只按这次的项目条件和定格时间收，比例、设置人、金额等条件没按它们筛"] : []),
      ...(打不开.length && 开着的.length ? ["两段没有重复，问总的本人合计时两段都要算，只把同一币种的合计相加"] : []),
    ].join("。"),
    ...段(打不开, (c) => ({ 项目: 叫(c), 固定时间: c.fixedAt!.toISOString(), 本人提成: 金额格式(c.我的, c.币) })),
    ...(开着的.length ? { 看得到的: 段(开着的, (c) => ({ 项目: 叫(c), 本人提成: 金额格式(c.我的, c.币) })) } : {}),
  };
}
