/**
 * 设置页配提成公式时的两样只读数（T-0699）：拿他名下真实项目试算要的取值、存了会当场固定几个。只给能配公式的人（能配每人提成比例），切换视图里不给；一个字不写库
 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 视图外部拒 } from "@/lib/enterprise/view-as";
import { 看全部 } from "@/lib/team-scope";
import { 待固定的项目 } from "@/packs/finance/lib/commission-autofix";
import { 两位 } from "@/packs/finance/lib/commission";
import { 能配每人提成比例, 算固定, 事务里负责人的口径, 可配的人, 读按人提成比例 } from "@/packs/finance/lib/commission-db";
import { 公式问题, 系统项名, 规整公式, type 公式, type 公式取值, type 存的公式 } from "@/packs/finance/lib/commission-formula";
import { 取公式取值, 读公式费用项们 } from "@/packs/finance/lib/commission-formula-calc";
import { 就绪, 旧公式算不出的 } from "@/packs/finance/lib/commission-formula-db";
import { 订单展示金额含来源, 订单金额列of, 结算状态值 } from "@/lib/project/order-amount";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 每人选口径开着 } from "@/lib/project-core/settle-pick-switch";
import { 结算开着 } from "@/lib/project-core/settle-switch";

const prisma = 包库("财务");

export const 试算项目上限 = 20, 会固定上限 = 200;
export type 试算项目 = { id: string; 名: string; 阶段: string; /** 直接交给 算公式；费用是所有能挑的费用项 */ 取值: 公式取值; /** 结算还没确认时，「结算金额」这一格的数是从哪来的 */ 结算注?: string; /** 没填的项叫什么（居间费、费用项没填按 0 算，别的没填算不出） */ 缺: string[] };
export type 会固定数 = {
  /** false = 他的公式本来就齐、也没有原来算不出的单，这次改了不会当场固定，等下次确认结算；条数、合计是 0 */ 当场: boolean;
  条数: number; /** 按币种分开加 */ 合计: { 币种: string; 数: number }[]; /** 待固定的超过上限、没数进来的个数 */ 没数到: number;
};
export type 公式试算数 = { ok: true; 项目们: 试算项目[]; /** 超过上限没列出的个数 */ 没列出: number; 会固定?: 会固定数 };

/** 在推 = 商机、订单阶段，没结局、没删、不在公海、没标线下结清 / 待判定；最近动过的在前。给了 公式 就连「会固定几个」一起回 */
export async function 读公式试算(me: { id: string; role: string }, userId: string, 公式?: 公式): Promise<公式试算数 | { ok: false; error: string }> {
  const 视 = await 视图外部拒();
  if (视) return { ok: false, error: 视.error };
  const org = await 读组织();
  if (!能配每人提成比例(me, org)) return { ok: false, error: "没有权限改提成公式" };
  if (!每人选口径开着()) return { ok: false, error: "「每人选结算口径」没开，先打开再配公式" };
  if (typeof userId !== "string" || !(await 可配的人(包库("财务"), org, userId, await 读按人提成比例()))) return { ok: false, error: "有人已经不在组织里了（离职或停用），刷新看看" };
  return 看全部(async () => {
    const 费用们 = await 读公式费用项们(prisma);
    const 问题 = 公式 === undefined ? null : 公式问题(公式, 费用们);
    if (问题) return { ok: false as const, error: 问题 };
    const 开 = 结算开着(), where = { ownerId: userId, phase: { in: ["商机", "订单"] }, result: null, deletedAt: null, commissionOfflineSettledAt: null, commissionOfflinePendingAt: null, ...项目不在公海 };
    const [们, 共] = await Promise.all([
      读项目("财务").project.findMany({ where, select: { id: true, name: true, ...订单金额列of(开), entCommission: { select: { basePrice: true, basePriceCurrency: true } } }, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: 试算项目上限 }),
      读项目("财务").project.count({ where }),
    ]);
    const 项目们: 试算项目[] = [];
    for (const p of 们) {
      // 财务填了结算金额、还没确认的：试算就按填的那个数（确认后也是按它固定），不拿合同、预计的数冒充
      const 结 = p as typeof p & { settleStatus?: string | null; settleAmount?: number | null }; // 结算关着时没取这两格
      const 待确认 = 开 && p.phase === "订单" && 结.settleStatus === 结算状态值.待确认 && !!结.settleAmount;
      const 成交 = 订单展示金额含来源(待确认 ? { ...p, settleStatus: 结算状态值.已确认 } : p, 开);
      const 结算注 = 待确认 ? "还没确认" : { 结算: undefined, 合同: "结算金额没填，先用合同金额", 预计: "结算金额没填，先用预计成交金额" }[成交.来源];
      const 取值 = await 取公式取值(prisma, null, { id: p.id, phase: p.phase, 成交, 底价行: p.entCommission });
      const 缺 = [
        ...(取值.结算金额 && 取值.结算金额 > 0 ? [] : [系统项名("结算金额")]), ...(取值.底价.值 && 取值.底价.值 > 0 ? [] : [系统项名("底价")]),
        ...(["合同金额", "可开票金额", "居间费"] as const).filter((k) => 取值[k].值 == null), ...[...取值.费用.values()].filter((v) => v.值 == null).map((v) => v.名),
      ];
      项目们.push({ id: p.id, 名: p.name, 阶段: p.phase, 取值, ...(结算注 ? { 结算注 } : {}), 缺 });
    }
    return { ok: true as const, 项目们, 没列出: 共 - 们.length, ...(公式 === undefined ? {} : { 会固定: await 数会固定(userId, 规整公式(公式)!, 费用们) }) };
  });
}

/** 和保存时补固定同一批项目、同一个判断（算固定），只是不写 */
async function 数会固定(userId: string, f: 公式, 费用们: Parameters<typeof 就绪>[1]): Promise<会固定数> {
  const 口 = await 事务里负责人的口径(包库("财务"), userId);
  const 已配 = 口.口径 === "公式" && 就绪(口.公式 ?? null, 费用们);
  const 待 = 已配 ? await 旧公式算不出的(包库("财务"), userId, 口.公式 as 存的公式) : await 待固定的项目(prisma, userId, { settleStatus: 结算状态值.已确认 }), 合 = new Map<string, number>();
  let 条数 = 0;
  for (const p of 待.slice(0, 会固定上限)) {
    const r = await 算固定(包库("财务"), p.id, undefined, undefined, { 版本: 1, ...f });
    if (!("数据" in r)) continue;
    条数++;
    const 币 = r.数据.fixedCurrency ?? "CNY";
    合.set(币, 两位((合.get(币) ?? 0) + r.数据.fixedTotal));
  }
  if (已配 && !条数) return { 当场: false, 条数: 0, 合计: [], 没数到: 0 };
  return { 当场: true, 条数, 合计: [...合].map(([币种, 数]) => ({ 币种, 数 })), 没数到: Math.max(0, 待.length - 会固定上限) };
}
