/**
 * 财务待办「老订单提成待定」（T-1488，E-1692）：已交付结清、还没选线下 / 系统算的老订单，财务逐个或勾多个一起选。
 * 看得到 = 能判待判定（财务名单和系统管理员）且打得开这个项目。选的时候逐个走 判待判定提成，这里不另写判定。
 */
import { 读项目, 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import type { 谁 } from "@/lib/enterprise/permissions";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 能判待判定 } from "@/packs/finance/lib/commission-db";
import { 判待判定提成, 告批量判定结果, 系统算差什么, 已判过话, 只有财务能判话, type 判定选择 } from "@/packs/finance/lib/commission-offline";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import type { 待办行 } from "@/packs/finance/lib/board/board-todo";
import { 分段查 } from "@/lib/sql-chunk";

const prisma = 包库("财务");

type 判的人 = 谁 & Parameters<typeof 能判待判定>[0];

export const 老订单每页 = 50;
export const 批量上限 = 50;

/** 能办 = 能勾选；链 空 = 不会有（打不开的整条不下发） */
export type 老订单行 = 待办行 & {
  projectId: string;
  签约日: string | null;
  结清日: string | null;
  /** 选「系统算」会不会当场固定 */
  会固定: boolean;
  /** 固定不了时差什么、谁去补 */
  差什么: string[];
};
/** 总数 = 全部（不只这一页）；页从 1 起 */
export type 老订单提成 = { 总数: number; 页: number; 每页: number; 行: 老订单行[] };

export type 批量一条 = { id: string; 结果: "成了" | "没固定" | "已经选过" | "失败"; /** 没固定差什么 / 失败为什么 */ 说明?: string };
export type 批量结果 = { ok: true; 结果: 批量一条[] } | { ok: false; error: string };

export async function 读老订单提成待定(me: 判的人, 现在: Date = new Date(), 页 = 1): Promise<老订单提成 | null> {
  if (!有规矩("财务")) return null;
  const org = await 读组织();
  if (!能判待判定(me, org)) return null;
  return 看全部(async () => {
    const 候选 = await 读项目("财务").project.findMany({
      where: { commissionOfflinePendingAt: { not: null }, commissionOfflineSettledAt: null, deletedAt: null, result: { in: ["交付结清", "成功交付"] } },
      select: { id: true, closedAt: true, commissionOfflinePendingAt: true },
    });
    const 开得了: typeof 候选 = [];
    for (const p of 候选) if (await 打得开项目(me, org, p.id)) 开得了.push(p);
    // 结清早的在前；没记结清时间的老单按打待判定的时间
    const 起 = (p: (typeof 候选)[number]) => p.closedAt ?? p.commissionOfflinePendingAt!;
    开得了.sort((a, b) => 起(a).getTime() - 起(b).getTime() || a.id.localeCompare(b.id));
    const 总数 = 开得了.length;
    const 第几页 = Math.min(Math.max(1, Math.floor(页) || 1), Math.max(1, Math.ceil(总数 / 老订单每页)));
    const 这页 = 开得了.slice((第几页 - 1) * 老订单每页, 第几页 * 老订单每页);
    const 库 = await 分段查(这页.map((p) => p.id), (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } },
      select: {
        id: true, name: true, ownerId: true, result: true, currency: true, signDate: true, settleStatus: true, settleAmount: true, settleCurrency: true,
        commissionOfflineSettledAt: true, commissionOfflinePendingAt: true, ...合同格列, customer: { select: { name: true } },
      },
    }));
    const 项目of = new Map(库.map((p) => [p.id, p]));
    const 人 = await 分段查([...new Set(库.map((p) => p.ownerId))], (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
    const 名 = new Map(人.map((u) => [u.id, u.name]));
    const 行: 老订单行[] = [];
    for (const c of 这页) {
      const p = 项目of.get(c.id)!;
      const 差什么 = await 系统算差什么(包库("财务"), p);
      行.push({
        id: p.id, projectId: p.id, 客户: p.customer?.name ?? null, 项目: p.name, 链: `/projects/${encodeURIComponent(p.id)}`,
        ...(p.settleAmount != null ? { 金额: p.settleAmount, 币种: p.settleCurrency ?? p.currency } : { 金额: 取项目合同金额(p).数, 币种: 合同格币种(p) }),
        提人: 名.get(p.ownerId) ?? null,
        天: Math.max(0, Math.round((Date.parse(北京日(现在)) - Date.parse(北京日(起(c)))) / 86_400_000)),
        签约日: p.signDate ? 北京日(p.signDate) : null, 结清日: c.closedAt ? 北京日(c.closedAt) : null,
        会固定: !差什么.length, 差什么, 能办: true,
      });
    }
    return { 总数, 页: 第几页, 每页: 老订单每页, 行 };
  });
}

export async function 批量判老订单提成(me: 判的人 & { name: string }, ids: unknown, 选: 判定选择, 现在: Date = new Date()): Promise<批量结果> {
  if (!有规矩("财务")) return { ok: false, error: "提成是企业版的功能" };
  if (选 !== "线下" && 选 !== "系统算") return { ok: false, error: "请选「线下已结清」或「系统算」" };
  await 视图写拦("Project.commissionPending");
  if (!能判待判定(me, await 权限组织())) return { ok: false, error: 只有财务能判话 };
  const 单 = Array.isArray(ids) ? [...new Set(ids.filter((x): x is string => typeof x === "string" && !!x))] : [];
  if (!单.length) return { ok: false, error: "还没勾选项目" };
  if (单.length > 批量上限) return { ok: false, error: `一次最多选 ${批量上限} 单` };
  const 判了们: Parameters<typeof 告批量判定结果>[0] = [];
  const 结果: 批量一条[] = [];
  for (const id of 单) {
    try {
      const r = await 判待判定提成(me, id, 选, 现在, (p) => { 判了们.push(p); });
      if (!r.ok) 结果.push(r.error === 已判过话 ? { id, 结果: "已经选过" } : { id, 结果: "失败", 说明: r.error });
      else if (!r.变了) 结果.push({ id, 结果: "已经选过" });
      else if (选 === "系统算" && !r.固定了) 结果.push({ id, 结果: "没固定", 说明: r.提示 });
      else 结果.push({ id, 结果: "成了" });
    } catch (e) {
      console.error("[老订单提成] 批量判定出错", e);
      结果.push({ id, 结果: "失败", 说明: "没存上，请刷新后再试" });
    }
  }
  await 告批量判定结果(判了们, 选, me.id);
  return { ok: true, 结果 };
}
