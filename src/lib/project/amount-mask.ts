/**
 * 项目金额遮盖（E-1266，1213A-B6）：独立文件，和结算分支动金额读取的文件不撞。
 * 两条（Even 12 月 12 日定，以这次为准）：
 *   ① 市场管理看直属下级建的项目：已经由别人负责的遮金额，下级自己还负责的照常；项目本身照样能看。
 *   ② 公海里的项目：市场管理、渠道运营不给任何金额（预计成交、定金、合同、可开票、回款、开票记录里的金额）；下级建的进了公海也一样。
 * 销售、销售管理、总管理、系统管理员等别的角色不变；一个人兼了别的角色（销售、销售管理、总管理、管理员、教练、项目组员）= 不遮（取并集）。
 * 与「创建人只读」（E-846，permissions.ts 创建人只读看）是两回事：那条连详情都收成只读视图，这条只遮钱。
 * 服务端判，调用方拿结果置空数据；各入口都用这一处判断，不另写一套。
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 有 } from "@/lib/enterprise/permissions";
import { 实线下属, type 组织 } from "@/lib/enterprise/org-core";
import { 权限组织 } from "@/lib/enterprise/org";
import { 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";

export type 金额遮项目 = { ownerId: string; creatorId?: string | null; pooledAt?: Date | null; 已加入?: readonly string[] };

/** 「全部公海项目都遮」的记号：放在名单里表示 pooledAt 不为空的项目全遮（名单不用列几千个 id） */
export const 全公海金额遮 = "*公海*";

/** 这个人是不是「只有市场管理 / 渠道运营」这类会被遮的身份（兼了别的角色就不遮） */
export function 金额遮角色(org: 组织 | null, 我: string): { 市场管理: boolean; 渠道运营: boolean } | null {
  if (!org) return null;
  const 市场管理 = 有(org, 我, ["marketing_mgr"]);
  const 渠道运营 = 有(org, 我, ["channel_ops"]);
  if (!市场管理 && !渠道运营) return null;
  if (有(org, 我, ["director", "admin", "sales_mgr", "sales", "project_ops", "coach"])) return null;
  return { 市场管理, 渠道运营 };
}

/** 纯判断：这个项目的金额对我遮不遮（只管本件两条；创建人只读那条另算，调用方取并集） */
export function 项目金额遮(me: { id: string }, org: 组织 | null, p: 金额遮项目): boolean {
  if (!企业版()) return false;
  const 角色 = 金额遮角色(org, me.id);
  if (!角色 || !org) return false;
  if (p.pooledAt) return true;
  if (!角色.市场管理 || !p.creatorId) return false;
  if (p.ownerId === p.creatorId || p.ownerId === me.id || p.已加入?.includes(me.id)) return false;
  return 实线下属(org, me.id, 1).has(p.creatorId);
}

/** 这一批项目里金额遮的那几个（客户页、历史、搜索、通知等按 id 取的入口用）；不是遮角色的人不查库 */
export async function 金额遮的项目ids(me: { id: string }, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!ids.length || !企业版()) return 出;
  const org = await 权限组织();
  if (!金额遮角色(org, me.id)) return 出;
  const 行们 = await 分段查([...new Set(ids)], (段) => prisma.project.findMany({
    where: { id: { in: 段 } },
    select: { id: true, ownerId: true, creatorId: true, pooledAt: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } },
  }));
  for (const r of 行们) if (项目金额遮(me, org, { ...r, 已加入: r.members.map((m) => m.userId) })) 出.add(r.id);
  return 出;
}

/** 单个项目：同上，一条 */
export async function 金额遮这个项目(me: { id: string }, 项目id: string): Promise<boolean> {
  return (await 金额遮的项目ids(me, [项目id])).has(项目id);
}

const 名单上限 = 900;

/**
 * 列表、看板、统计合计用：新增遮盖名单（不含创建人只读那批）。遮角色以外回空集；
 * 公海全遮用 全公海金额遮 记号，下级建的、别人负责的、不在公海的列成 id（不多）。
 */
export async function 新增金额遮名单(me: { id: string }): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!企业版()) return 出;
  const org = await 权限组织();
  const 角色 = 金额遮角色(org, me.id);
  if (!角色 || !org) return 出;
  出.add(全公海金额遮);
  if (!角色.市场管理) return 出;
  const 下 = [...实线下属(org, me.id, 1)];
  if (!下.length) return 出;
  const 行们 = await 分段查(下, (段) => prisma.project.findMany({
    where: { creatorId: { in: 段 }, pooledAt: null, ownerId: { not: me.id } },
    select: { id: true, ownerId: true, creatorId: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } },
  }));
  for (const r of 行们) if (项目金额遮(me, org, { ...r, pooledAt: null, 已加入: r.members.map((m) => m.userId) })) 出.add(r.id);
  return 出;
}

/** 名单 → 库条件：看板列头、合计里 NOT 掉这批用。超过上限的 id 退成「公海 + 下级建的别人负责的」近似（多算遮、少算金额，不会漏遮） */
export function 新增金额遮条件(me: { id: string }, 名单: ReadonlySet<string>, 下级们: readonly string[] = []): Prisma.ProjectWhereInput | null {
  if (!名单.size) return null;
  const 或: Prisma.ProjectWhereInput[] = [];
  if (名单.has(全公海金额遮)) 或.push({ pooledAt: { not: null } });
  const ids = [...名单].filter((x) => x !== 全公海金额遮);
  if (ids.length && ids.length <= 名单上限) 或.push({ id: { in: ids } });
  else if (ids.length) 或.push({ creatorId: { in: [...下级们] }, ownerId: { not: me.id }, pooledAt: null });
  return 或.length ? { OR: 或 } : null;
}

/** 把一份项目行里的钱清掉（读出来的行上改，不写库） */
export const 清空项目钱 = { amount: 0, contractAmount: null, depositAmount: null, brokerFee: null, otherFee: null, invoiceAmountOverride: null } as const;

/** 名单里带「全公海」记号时，把这批 id 里在公海的补进名单（按行判 has 的入口用）；没记号原样返回 */
export async function 展开金额遮(名单: ReadonlySet<string>, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set(名单);
  if (!名单.has(全公海金额遮) || !ids.length) return 出;
  const 行们 = await 分段查([...new Set(ids)], (段) => prisma.project.findMany({ where: { id: { in: 段 }, pooledAt: { not: null } }, select: { id: true } }));
  for (const r of 行们) 出.add(r.id);
  return 出;
}
