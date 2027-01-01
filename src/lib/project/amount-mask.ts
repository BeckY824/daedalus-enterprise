/**
 * 项目金额遮盖（E-1266，1213A-B6）：独立文件，和结算分支动金额读取的文件不撞。
 * 两条（Even 12 月 12 日定，以这次为准）：
 *   ① 市场管理看下级（直属 + 逐级 + 虚线，E-1226 第二步看的范围放大，遮跟着放大）建的项目：已经由别人负责的遮金额，下级自己还负责的照常；项目本身照样能看。
 *   ② 公海里的项目：市场管理、渠道运营不给任何金额（预计成交、定金、合同、可开票、回款、开票记录里的金额）；下级建的进了公海也一样。
 * 销售、销售管理、总管理、系统管理员等别的角色不变；一个人兼了别的角色（销售、销售管理、总管理、管理员、教练；渠道运营兼项目组员也算）或在财务名单里 = 不遮（取并集）。
 * 市场管理兼项目组员（T-1439，Even E-821 / E-1266）：别人的项目加入了才看得到金额（公海的也是），没加入的同市场管理。
 * 与「创建人只读」（E-846，permissions.ts 创建人只读看）是两回事：那条连详情都收成只读视图，这条只遮钱。
 * 服务端判，调用方拿结果置空数据；各入口都用这一处判断，不另写一套。
 */
import { prisma } from "@/lib/prisma";
import { 有, 能填结算, 市场管理看的下级 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 权限组织 } from "@/lib/enterprise/org";
import { 停用可看集 } from "@/lib/enterprise/offboard-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import type { Prisma } from "@/generated/prisma";

export type 金额遮项目 = { ownerId: string; creatorId?: string | null; pooledAt?: Date | null; 已加入?: readonly string[] };

/** 「全部公海项目都遮」的记号：放在名单里表示 pooledAt 不为空的项目全遮（名单不用列几千个 id） */
export const 全公海金额遮 = "*公海*";

/** 这个人是不是「只有市场管理 / 渠道运营」这类会被遮的身份（兼了别的角色就不遮） */
export function 金额遮角色(org: 组织 | null, 我: string): { 市场管理: boolean; 渠道运营: boolean; 兼组员?: true } | null {
  if (!org) return null;
  const 市场管理 = 有(org, 我, ["marketing_mgr"]);
  const 渠道运营 = 有(org, 我, ["channel_ops"]);
  if (!市场管理 && !渠道运营) return null;
  if (有(org, 我, ["director", "admin", "sales_mgr", "sales", "coach"])) return null;
  if (能填结算({ id: 我 }, org)) return null; // 财务名单里的人要核回款、看合同，按最宽的算
  if (!有(org, 我, ["project_ops"])) return { 市场管理, 渠道运营 };
  return 市场管理 ? { 市场管理, 渠道运营, 兼组员: true } : null;
}

/**
 * 遮金额的下级：市场管理看得到的下级（逐级含虚线 + 直属一级，E-1226 第二步，同 能看项目 的「下级建的项目」）
 * 加上停用（离职）后手填直属上级还是我的人（他建的项目仍遮，E-1266 审后补），
 * 再加上停用前的直属 / 虚线上级在这份名单里（或虚线上级就是我）的停用者，逐级往下（T-0753：隔级下级停用后不能从遮变成露）。
 * 只多遮、不多露：「看」的范围仍以 停用可看集 为准（只认直属一级），这份名单不给任何「能不能看」的判断用。
 * 逐行判的入口每个项目问一次：同一份组织、同一个人只算一遍，返回只读集合
 */
export function 遮金额的下级们(org: 组织, 我: string): ReadonlySet<string> {
  let 按人 = 遮下级缓存.get(org);
  if (!按人) { 按人 = new Map(); 遮下级缓存.set(org, 按人); }
  const 有的 = 按人.get(我);
  if (有的) return 有的;
  const 出 = new Set(市场管理看的下级(org, 我));
  for (const 人 of 停用可看集(org, 我)) 出.add(人); // 含我接任快照里的停用下属（T-0565②）：我看得到的，金额同样遮
  const 停用边 = [...(org.离职上级 ?? []), ...(org.离职虚线上级 ?? [])];
  for (let 加了 = true; 加了;) {
    加了 = false;
    for (const [停用, 上] of 停用边) if (停用 !== 我 && !出.has(停用) && (上 === 我 || 出.has(上))) { 出.add(停用); 加了 = true; }
  }
  按人.set(我, 出);
  return 出;
}
const 遮下级缓存 = new WeakMap<组织, Map<string, ReadonlySet<string>>>();

/** 纯判断：这个项目的金额对我遮不遮（只管本件两条；创建人只读那条另算，调用方取并集） */
export function 项目金额遮(me: { id: string }, org: 组织 | null, p: 金额遮项目): boolean {
  const 角色 = 金额遮角色(org, me.id);
  if (!角色 || !org) return false;
  if (角色.兼组员 && p.已加入?.includes(me.id)) return false;
  if (p.pooledAt) return true;
  if (!角色.市场管理 || !p.creatorId) return false;
  if (p.ownerId === p.creatorId || p.ownerId === me.id || p.已加入?.includes(me.id)) return false;
  return 遮金额的下级们(org, me.id).has(p.creatorId);
}

/** 这一批项目里金额遮的那几个（客户页、历史、搜索、通知等按 id 取的入口用）；不是遮角色的人不查库 */
export async function 金额遮的项目ids(me: { id: string }, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!ids.length) return 出;
  const org = await 权限组织();
  if (!金额遮角色(org, me.id)) return 出;
  const 选 = { id: true, ownerId: true, creatorId: true, pooledAt: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } };
  const 行们 = await 分段查([...new Set(ids)], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 选 }));
  for (const r of 行们) if (项目金额遮(me, org, { ...r, 已加入: r.members.map((m) => m.userId) })) 出.add(r.id);
  return 出;
}

/** 单个项目：同上，一条 */
export async function 金额遮这个项目(me: { id: string }, 项目id: string): Promise<boolean> {
  return (await 金额遮的项目ids(me, [项目id])).has(项目id);
}

/** 市场管理兼项目组员的公海记号：公海里我没加入的才遮（带我的 id） */
const 组外公海记号头 = "*组外公海:";
const 组外公海记号 = (我: string) => `${组外公海记号头}${我}*`;
const 组外公海条件 = (我: string): Prisma.ProjectWhereInput => ({ pooledAt: { not: null }, members: { none: { userId: 我, inviteStatus: "JOINED" } } });

/** 「下级建、别人负责」的记号：每位直属下级一条（带我的 id），名单里不列项目 id，没有个数上限 */
const 下级记号头 = "*下级遮:";
const 下级记号 = (我: string, 下级: string) => `${下级记号头}${我}:${下级}*`;
const 认下级记号 = (x: string): { 我: string; 下级: string } | null => {
  if (!x.startsWith(下级记号头) || !x.endsWith("*")) return null;
  const [我, 下级] = x.slice(下级记号头.length, -1).split(":");
  return 我 && 下级 ? { 我, 下级 } : null;
};
/** 某位下级建的、别人负责的、不在公海的、我没加入的项目（同 项目金额遮 的第二条，库条件版） */
const 下级遮条件 = ({ 我, 下级 }: { 我: string; 下级: string }): Prisma.ProjectWhereInput => ({
  creatorId: 下级, ownerId: { notIn: [下级, 我] }, ...项目不在公海, members: { none: { userId: 我, inviteStatus: "JOINED" } },
});

/**
 * 列表、看板、统计合计用：新增遮盖名单（不含创建人只读那批）。遮角色以外回空集；
 * 名单里只放记号：公海全遮一条（兼项目组员的换成「组外公海」），市场管理每位下级（逐级含虚线）一条（不读下级的项目，不列项目 id）。
 */
export async function 新增金额遮名单(me: { id: string }): Promise<Set<string>> {
  const 出 = new Set<string>();
  const org = await 权限组织();
  const 角色 = 金额遮角色(org, me.id);
  if (!角色 || !org) return 出;
  出.add(角色.兼组员 ? 组外公海记号(me.id) : 全公海金额遮);
  if (角色.市场管理) for (const s of 遮金额的下级们(org, me.id)) 出.add(下级记号(me.id, s));
  return 出;
}

/** 名单 → 库条件：看板列头、合计里 NOT 掉这批用。记号逐条展开成库条件，不退近似 */
export function 新增金额遮条件(名单: ReadonlySet<string>): Prisma.ProjectWhereInput | null {
  const 或: Prisma.ProjectWhereInput[] = [];
  if (名单.has(全公海金额遮)) 或.push({ pooledAt: { not: null } });
  for (const x of 名单) {
    if (x.startsWith(组外公海记号头)) 或.push(组外公海条件(x.slice(组外公海记号头.length, -1)));
    const k = 认下级记号(x); if (k) 或.push(下级遮条件(k));
  }
  return 或.length ? { OR: 或 } : null;
}

/** 把一份项目行里的钱清掉（读出来的行上改，不写库） */
export const 清空项目钱 = {
  amount: 0, contractAmount: null, depositAmount: null, brokerFee: null, otherFee: null, invoiceAmountOverride: null,
  // 结算各列 + 已开票金额（1213-t2 并车补）：不清则详情结算卡、已开票卡漏钱
  settleAmount: null, settleStatus: null, settleCurrency: null, invoicedAmount: null, settleSource: null, settleById: null, settleAt: null, settleConfirmedById: null, settleConfirmedAt: null,
} as const;
/** 只清「订单展示金额」会用到的几格（合计、分组、按行算展示金额的地方）：预计、合同、结算三列 */
/* amountPending 一起清：看不到金额的人也不能从「含待核 N 单」看出这里有单（T-0879） */
export const 清订单展示钱 = { amount: 0, contractAmount: null, settleAmount: null, settleStatus: null, settleCurrency: null, amountPending: false } as const;

/** 名单里带记号时，把这批 id 里被记号遮住的（公海的、下级建别人负责的）补进名单（按行判 has 的入口用）；没记号原样返回 */
export async function 展开金额遮(名单: ReadonlySet<string>, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set(名单);
  const 条 = 新增金额遮条件(名单);
  if (!条 || !ids.length) return 出;
  const 行们 = await 分段查([...new Set(ids)], (段) => prisma.project.findMany({ where: { AND: [{ id: { in: 段 } }, 条] }, select: { id: true } }));
  for (const r of 行们) 出.add(r.id);
  return 出;
}
