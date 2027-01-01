/**
 * 项目上的自定义费用值：存取 + 谁能看 / 谁能填 + 留痕（1217A-187）。项目详情的界面（等 17-amtcard、17-attach 合了再接）只调这里两个入口：
 *   读项目费用(me, projectId)      → 只读取数：只回我看得到的字段和值；看不到的字段整个不在返回里（不是前端藏）
 *   存项目费用值(me, projectId, 字段id, 金额, 币种?) → 存值动作：服务端再判一遍能不能填，直接调也拦
 *   读费用日志(me, projectId)       → 项目操作日志里这类改动，只回我看得到的字段的那几条
 * 看 = 先看得到这个项目的金额（能看项目 + 不被金额遮 + 不是创建人只读，同项目页那把尺），再过字段自己的谁能看（没设 = 到此为止）；
 * 填 = 字段启用 + 我有可填角色 + 我看得到这个项目的金额。全部随「财务管理」：关着 = 回空 / 拒绝
 */
import { 查操作, 记操作 } from "@/lib/pack-write/notice";
import { 读项目 } from "@/lib/pack-read";
import { 读离职交接批, 带交接痕, 带交接痕于 } from "@/lib/enterprise/offboard-trace";
import { 包库 } from "@/lib/pack-db";
import { 范围里的一行 } from "@/lib/request-rows";
import { 查完再写 } from "@/lib/check-then-write";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能看项目, 带已加入, 权限项目选, 有业务角色, 是系统管理员, 能填结算, type 谁, type 权限项目 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 创建人只读看带豁免 } from "@/lib/project/pool-owner";
import { 停用下属的项目原上级可看, 是停用直属上级 } from "@/lib/enterprise/offboard-scope";
import { 项目金额遮 } from "@/lib/project/amount-mask";
import { 公式补齐补固定 } from "@/packs/finance/lib/commission-formula-autofix";
import { 业务角色 } from "@/lib/role-policy";
import { 认币种, 默认币种, 金额 } from "@/lib/currency";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 读费用字段们, 财务名单键, 费用不可填角色, type 费用字段行 } from "@/packs/finance/lib/fee-algo";

import { 费用值动作, 没看到话, 只能看话 } from "@/lib/project-core/settle-words";
import type { 金额尺行 } from "@/lib/pack-slots";

const prisma = 包库("财务");

export { 费用值动作, 没看到话, 只能看话 };
export const 不能填话 = "你没有填这个费用字段的权限";
const 金额上限 = 1e12;

/** 只因停用下属才看得到的项目（负责人是停用下属 / 创建人是停用直属下属，T-0565）：同时去掉这两条路径后看不到（同 隔级才看得到 的判法） */
const 只因停用下属才看得到 = (me: 谁, org: 组织 | null, p: 权限项目) => !!org && (停用下属的项目原上级可看(org, me.id, p.ownerId) || 是停用直属上级(org, me.id, p.creatorId)) && !能看项目(me, { ...p, ownerId: "", creatorId: 是停用直属上级(org, me.id, p.creatorId) ? null : p.creatorId }, org);

/** 金额这把尺只有这一份：逐个版、批量版只差取数。p = 带已加入、交接痕之后的项目 */
const 金额看得见 = async (me: 谁, org: 组织 | null, p: 权限项目 & { id: string; poolPrevOwnerId: string | null }) =>
  能看项目(me, p, org) && !(await 创建人只读看带豁免(prisma, me, p, org)) && !项目金额遮(me, org, p);

/** 批量版（首页新想法用）：收项目行（权限项目选 + id、poolPrevOwnerId，没删的），不另查项目；回看得到金额的 id */
export async function 看得到金额的(me: 谁, org: 组织 | null, 行们: readonly 金额尺行[]): Promise<Set<string>> {
  const 痕们 = await 读离职交接批(org, me.id, 行们);
  const 出 = new Set<string>();
  for (const r of 行们) if (await 金额看得见(me, org, 带交接痕(带已加入(r), 痕们))) 出.add(r.id);
  return 出;
}

export async function 看得到金额(me: 谁, org: 组织 | null, projectId: string): Promise<{ ownerId: string; name: string; 只能看: boolean } | null> {
  const r = await 范围里的一行(prisma, "金额项目", projectId, () => 读项目("财务").project.findFirst({ where: { id: projectId, deletedAt: null }, select: { name: true, poolPrevOwnerId: true, ...权限项目选 } }));
  if (!r) return null;
  const p = await 带交接痕于(org, me.id, { ...带已加入(r), id: projectId }); // T-0643：交接走的旧上级不再看到金额
  if (!(await 金额看得见(me, org, p))) return null;
  return { ownerId: r.ownerId, name: r.name, 只能看: 只因停用下属才看得到(me, org, p) };
}
const 有角色 = (me: 谁, org: 组织 | null, 们: readonly string[]) => 有业务角色(me, org, ...(们.filter((k) => (业务角色 as readonly string[]).includes(k)) as (typeof 业务角色)[number][]));
/** 填 = 启用 + 系统管理员总能填 / 勾了「财务名单」且在财务名单里 / 有勾的业务角色（管理员、销售教练这两个只读角色不算，老数据里勾着也当没勾） */
const 能填字段 = (me: 谁, org: 组织 | null, f: 费用字段行) => f.enabled && (是系统管理员(me, org) || (f.fillRoles.includes(财务名单键) && 能填结算(me, org)) || 有角色(me, org, f.fillRoles.filter((k) => !费用不可填角色.includes(k))));
/**
 * 看 = 谁能看允许 / 没设 / 能填的人（能填的人必能看，238 甲 3：谁能看只选销售管理时系统管理员、财务名单仍填得了）；
 * 停用字段的历史值再给系统管理员和财务名单照看（停用后没人能填，但历史值他们要对账）
 */
export const 能看字段 = (me: 谁, org: 组织 | null, f: 费用字段行) => f.viewRoles == null || 有角色(me, org, f.viewRoles) || 能填字段(me, org, f) || (!f.enabled && (是系统管理员(me, org) || 能填结算(me, org)));

export type 项目费用格 = { 字段Id: string; 名称: string; 启用: boolean; 金额: number | null; 币种: string; 能填: boolean };

/** 取数：我看得到的字段（停用的有历史值才出，历史值照旧能看）和值。关着 / 看不到金额 = 空数组 */
export async function 读项目费用(me: 谁, projectId: string): Promise<{ ok: true; 字段们: 项目费用格[] } | { ok: false; error: string }> {
  if (!结算开着()) return { ok: true, 字段们: [] };
  const org = await 权限组织();
  const 项 = await 看得到金额(me, org, String(projectId ?? ""));
  if (!项) return { ok: false, error: 没看到话 };
  const 字段们 = (await 读费用字段们()).filter((f) => 能看字段(me, org, f));
  if (!字段们.length) return { ok: true, 字段们: [] };
  const 值 = new Map((await prisma.entProjectFeeValue.findMany({ where: { projectId } })).map((v) => [v.fieldId, v]));
  return { ok: true, 字段们: 字段们.filter((f) => f.enabled || 值.get(f.id)?.amount != null).map((f) => ({ 字段Id: f.id, 名称: f.name, 启用: f.enabled, 金额: 值.get(f.id)?.amount ?? null, 币种: 值.get(f.id)?.currency ?? 默认币种, 能填: !项.只能看 && 能填字段(me, org, f) })) };
}

/** 存值：金额空 = 清空（按 0）；币种不传沿用已有的，没有就人民币 */
export async function 存项目费用值(me: 谁 & { name: string }, projectId: string, 字段id: string, 值: unknown, 币种?: unknown, 现在: Date = new Date()): Promise<{ ok: true; 变了: boolean } | { ok: false; error: string }> {
  if (!结算开着()) return { ok: false, error: "财务管理还没开，不能填费用" };
  await 视图写拦("Project.feeValue");
  const 数 = 值 === null || 值 === undefined || 值 === "" ? null : typeof 值 === "number" && Number.isFinite(值) && 值 >= 0 && 值 <= 金额上限 ? Math.round(值 * 100) / 100 : undefined;
  if (数 === undefined) return { ok: false, error: "费用要填不小于 0 的数字" };
  const 币 = 币种 === undefined || 币种 === null || 币种 === "" ? null : 认币种(币种);
  if (币种 !== undefined && 币种 !== null && 币种 !== "" && !币) return { ok: false, error: "币种不对" };
  const org = await 权限组织();
  const 项目 = await 看得到金额(me, org, String(projectId ?? ""));
  if (!项目) return { ok: false, error: 没看到话 };
  if (项目.只能看) return { ok: false, error: 只能看话 };
  return 查完再写(async (tx) => {
    const f = (await 读费用字段们(tx)).find((x) => x.id === 字段id);
    if (!f || !能看字段(me, org, f) || !能填字段(me, org, f)) return { ok: false as const, error: 不能填话 };
    const 旧 = await tx.entProjectFeeValue.findUnique({ where: { fieldId_projectId: { fieldId: f.id, projectId } } });
    const 新币 = 币 ?? 旧?.currency ?? 默认币种;
    if ((旧?.amount ?? null) === 数 && (旧?.currency ?? 默认币种) === 新币) return { ok: true as const, 变了: false };
    await tx.entProjectFeeValue.upsert({ where: { fieldId_projectId: { fieldId: f.id, projectId } }, update: { amount: 数, currency: 新币, updatedById: me.id }, create: { fieldId: f.id, projectId, amount: 数, currency: 新币, updatedById: me.id } });
    const 字 = (v: number | null, c: string) => (v === null ? "—" : 金额(v, c));
    await 记操作("财务", tx, { userId: me.id, userName: me.name, action: 费用值动作, entity: "Project", entityId: projectId, at: 现在, summary: `项目「${项目.name}」${f.name}：${字(旧?.amount ?? null, 旧?.currency ?? 新币)} → ${字(数, 新币)}`, detail: JSON.stringify({ 字段Id: f.id, 字段名: f.name, 改前: 旧?.amount ?? null, 改后: 数, 改前币种: 旧?.currency ?? null, 币种: 新币, 负责人: 项目.ownerId }) });
    await 公式补齐补固定(tx, me, projectId, "改费用", 现在);
    return { ok: true as const, 变了: true };
  });
}

/** 我（在一个项目上）看得到的费用字段 id：项目金额看不到 / 财务管理关着 = 空；历史变更按它筛（只认这些字段的改动） */
export async function 我看得到的费用字段ids(me: 谁, projectId: string): Promise<string[]> {
  if (!结算开着()) return [];
  const org = await 权限组织();
  if (!(await 看得到金额(me, org, projectId))) return [];
  return (await 读费用字段们()).filter((f) => 能看字段(me, org, f)).map((f) => f.id);
}

/** 不看具体项目：这个人按「谁能看」看得到哪些费用字段（开票列表悬停明细用；列表里的金额本来就给他看）；关着 = 空 */
export async function 我看得到的费用字段集(me: 谁): Promise<ReadonlySet<string>> {
  if (!结算开着()) return new Set();
  const org = await 权限组织();
  return new Set((await 读费用字段们()).filter((f) => 能看字段(me, org, f)).map((f) => f.id));
}

/** 不看具体项目：每一个费用字段这个人都看得到（T-0836） */
export async function 全部费用看得到(me: 谁): Promise<boolean> {
  const org = await 权限组织();
  return (await 读费用字段们()).every((f) => 能看字段(me, org, f));
}

/** 项目操作日志里的费用字段改动：先看得到项目金额，再按字段的谁能看筛；看不到的字段那几条整条不回 */
export async function 读费用日志(me: 谁, projectId: string): Promise<{ id: string; at: string; 谁: string; 文: string }[]> {
  if (!结算开着()) return [];
  const org = await 权限组织();
  if (!(await 看得到金额(me, org, projectId))) return [];
  const 可 = new Set((await 读费用字段们()).filter((f) => 能看字段(me, org, f)).map((f) => f.id));
  if (!可.size) return [];
  const 行们 = await 查操作("财务", prisma, { where: { entity: "Project", entityId: projectId, action: 费用值动作 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true, at: true, userId: true, userName: true, summary: true, detail: true } });
  return 行们.filter((a) => { try { return 可.has((JSON.parse(a.detail ?? "{}") as { 字段Id?: string }).字段Id ?? ""); } catch { return false; } })
    .map((a) => ({ id: a.id, at: a.at.toISOString(), 谁: a.userName ?? "已不在的成员", 文: a.summary }));
}

/**
 * 设置 › 操作日志（范围不是「全部」的人，如销售管理）里的费用字段改动：分页往旧里翻，只留「看得到这个项目的金额 + 看得到这个字段」的，攒够 要几条 条为止。
 * 筛在取数这一步做（被筛掉的不占名额）；财务管理关着 = 一条没有。范围 = 谁做的人们（log-scope.ts）
 */
export const 费用日志翻页上限 = 20;
export async function 读可见费用日志(me: 谁, 人们: readonly string[], 要几条: number, 截止?: { at: Date; id: string }) {
  return (await 读可见费用日志页(me, 人们, 要几条, 截止)).行们;
}
/** 同上，另回「翻到页数上限还没攒够」：true = 更早的还可能有，界面给「加载更早的」，用最后一条的 at / id 当 截止 再取（238 甲 5） */
export async function 读可见费用日志页(me: 谁, 人们: readonly string[], 要几条: number, 截止?: { at: Date; id: string }) {
  const { 行们, 到上限 } = await 读可见费用日志页带扫到(me, 人们, 要几条, 截止);
  return { 行们, 到上限 };
}
/** 同上，另回「扫到哪一条」（最后翻过的一行的 at / id）：到上限时界面按它接着往前翻，哪怕翻过的页里一条都不可见（T-0506） */
export async function 读可见费用日志页带扫到(me: 谁, 人们: readonly string[], 要几条: number, 截止?: { at: Date; id: string }) {
  const 空 = { 行们: [] as Awaited<ReturnType<typeof prisma.auditLog.findMany>>, 到上限: false, 扫到: null as { at: Date; id: string } | null };
  if (!结算开着() || !人们.length || 要几条 <= 0) return 空;
  const org = await 权限组织();
  const 可 = await 我看得到的费用字段集(me);
  if (!可.size) return 空;
  const 人集 = new Set(人们);
  const 项目可 = new Map<string, boolean>();
  const 出: Awaited<ReturnType<typeof prisma.auditLog.findMany>> = [];
  let 游标: string | undefined;
  let 页数 = 0, 到上限 = false;
  let 扫到: { at: Date; id: string } | null = null;
  while (出.length < 要几条) {
    if (页数 >= 费用日志翻页上限) { 到上限 = true; break; }
    页数 += 1;
    // 带上 entity 走 (entity, entityId) 索引（写这类行的只有上面存值一处，entity 都是 Project），不再沿 at 索引翻整张日志表（T-1309）
    const 页 = await 查操作("财务", prisma, { where: { entity: "Project", action: 费用值动作, ...(截止 ? { OR: [{ at: { lt: 截止.at } }, { at: 截止.at, id: { lt: 截止.id } }] } : {}) }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 要几条, ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}) });
    if (!页.length) break;
    扫到 = { at: 页[页.length - 1].at, id: 页[页.length - 1].id };
    for (const a of 页) {
      if (出.length >= 要几条) break;
      if (!a.userId || !人集.has(a.userId)) continue; // 范围按人在内存里认：人们 可能很长，不拼进查询条件（P2029）
      let 字 = "";
      try { 字 = (JSON.parse(a.detail ?? "{}") as { 字段Id?: string }).字段Id ?? ""; } catch { /* 读不懂的不给 */ }
      if (!可.has(字) || !a.entityId) continue;
      if (!项目可.has(a.entityId)) 项目可.set(a.entityId, !!(await 看得到金额(me, org, a.entityId)));
      if (项目可.get(a.entityId)) 出.push(a);
    }
    if (页.length < 要几条) break;
    游标 = 页[页.length - 1].id;
  }
  return { 行们: 出, 到上限, 扫到 };
}
