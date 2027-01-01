/**
 * 多份合同的读写和「合同金额」统一取数（金额第二刀 A 单）。服务端专用，不进浏览器包（纯计算在 contracts.ts）。
 *
 * 读合同金额的地方清单在 docs 之外就写在这里的 读合同金额清单（文件:行，交回里同一份）；它们都走 改写合同列 / 合同金额们of：
 *   开关关着（多合同开着() = false）→ 第一句就原样返回、不查库，数字和改之前一分不差；
 *   开着 → 按项目查合同行，有行的项目用合计，没行的项目仍取项目上那一格（开关刚打开、还没带入时数字不掉）。
 *
 * 谁能写（服务端判，不靠界面）= 能写合同：项目负责人（能编辑项目）、系统管理员、财务名单里的人（能填结算）；
 *   市场管理 / 渠道运营（只有这两个角色）看不到也写不了；只读管理员（非财务）、销售教练、创建人只读、只看某人的只读。
 * 谁能看 = 能看合同：同上去掉写的限制——不是金额遮、不是遮角色（兼项目组员的市场管理：自己负责或已加入的放过）、不是创建人只读视图；其余人看项目金额的规矩不变。
 */
import { 原因填写开着, 读原因门槛 } from "@/lib/enterprise/reason-text-db";
import { 核手填原因 } from "@/lib/enterprise/reason-text";
import { 记原因待归, 请归原因 } from "@/lib/enterprise/reason-class-run";
import { prisma } from "@/lib/prisma";
import { 范围里的一行 } from "@/lib/request-rows";
import { 查完再写 } from "@/lib/check-then-write";
import { 分段查, 分片 } from "@/lib/sql-chunk";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 创建人只读看, 能编辑项目, 能填结算, 是系统管理员, 老, type 谁 } from "@/lib/enterprise/permissions";
import { 金额遮角色, 项目金额遮 } from "./amount-mask";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 合同写 } from "@/lib/team-scope";
import { 合同口 } from "@/packs/contract-steps";
import type { 组织 } from "@/lib/project-core/org-core";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import type { 加回标记 } from "@/lib/pack-slots";
import { 零单补录话 } from "@/lib/project-core/contract-words";
import { 刚有人改过话 } from "./contract-card";
import { 查同款合同, 同款合同话, type 同款合同 } from "./contract-dup";
import { 别币种们, 合计合同, 取项目合同金额, 规整合同, 两位, 变成混币, 减款混币话, type 合同行, type 合同金额 } from "@/lib/project-core/contracts";

export type 合同操作人 = 谁 & { name: string };
export const 多合同关着话 = "多合同还没打开，合同金额取项目上的那一格";
export const 不能写合同话 = "只有项目负责人、系统管理员或财务能录合同";
export const 不能看合同话 = "你没有看这个项目合同金额的权限";
const 项目不在话 = "这个项目已经不在了，刷新看看";
const 合同不在话 = "这份合同已经不在了，刷新看看";

/** 界面打开这份合同时看到的样子：保存时和库里现状对不上 = 两人同时改，后存的那个收到「刚有人改过」（合同行没有更新时间列，不动 schema，按内容对） */
export type 合同期望 = { contractNo: string | null; kind: string; amount: number; currency: string; status: string };
function 对不上(c: { contractNo: string | null; kind: string; amount: number; currency: string; status: string }, e: 合同期望 | undefined): boolean {
  return !!e && (c.contractNo !== e.contractNo || c.kind !== e.kind || c.amount !== e.amount || c.currency !== e.currency || c.status !== e.status);
}

type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });

/** 判权限要的项目字段 */
export type 合同项目 = { id?: string; ownerId: string; creatorId?: string | null; pooledAt?: Date | null; deletedAt?: Date | null; 已加入?: readonly string[] };

/** 能不能看这个项目的合同（金额）：不是遮角色（只有市场管理 / 渠道运营）、不是金额遮、不是创建人只读视图 */
export function 能看合同(me: 谁, org: 组织 | null, p: 合同项目): boolean {
  if (老() || !org) return false;
  const 遮角色 = 金额遮角色(org, me.id);
  // T-1439：市场管理兼项目组员，自己负责的和已加入的项目照常往下判
  if (遮角色 && !(遮角色.兼组员 && (p.ownerId === me.id || p.已加入?.includes(me.id)))) return false;
  if (项目金额遮(me, org, p)) return false;
  return !创建人只读看(me, p, org);
}

/** 能不能写这个项目的合同：能看，且是负责人（能编辑项目）/ 系统管理员 / 财务名单（能填结算）。公海里的项目负责人和财务都不行，系统管理员也要先领取 */
export function 能写合同(me: 谁, org: 组织 | null, p: 合同项目): boolean {
  if (!能看合同(me, org, p)) return false;
  if (p.deletedAt) return false;
  if (p.pooledAt) return false;
  return 能编辑项目(me, p, org) || 是系统管理员(me, org) || 能填结算(me, org);
}

const 取合同行 = { id: true, projectId: true, contractNo: true, kind: true, amount: true, currency: true, status: true } as const;

type 带钱行 = { id: string; contractAmount?: number | null; contractCurrency?: string | null; currency?: string | null };

/**
 * 统一取数：一批项目行 → 每个项目的 合同金额。关着：纯内存，按项目上那一格，不查库。开着：一次（分段）查合同行。
 * 行里要有 id、contractAmount、contractCurrency（最好带 currency 作币种兜底）。
 */
export async function 合同金额们of(rows: readonly 带钱行[], 库: { entProjectContract: typeof prisma.entProjectContract } = prisma): Promise<Map<string, 合同金额>> {
  const 出 = new Map<string, 合同金额>();
  if (!多合同开着() || !rows.length) {
    for (const r of rows) 出.set(r.id, 取项目合同金额(r));
    return 出;
  }
  const 查 = () => 分段查(rows.map((r) => r.id), (段) => 库.entProjectContract.findMany({ where: { projectId: { in: 段 } }, select: 取合同行, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }));
  const 行们 = await 看已删(() => (rows.length === 1 ? 范围里的一行(库, "合同行", rows[0].id, 查) : 查()));
  const 按项目 = new Map<string, 合同行[]>();
  for (const c of 行们) (按项目.get(c.projectId) ?? 按项目.set(c.projectId, []).get(c.projectId)!).push(c);
  for (const r of rows) 出.set(r.id, 合计合同(按项目.get(r.id) ?? [], r));
  return 出;
}

/**
 * 接读合同金额的各入口用：把行里的 contractAmount / contractCurrency 换成合计（只换有合同行的项目）。
 * 关着：原数组原样返回（同一个引用），不查库。币种多于一种时行里只放主币种那一份（别的币种用 合同金额们of 的 分币种 取）。
 */
export async function 改写合同列<T extends 带钱行>(rows: T[], 库: { entProjectContract: typeof prisma.entProjectContract } = prisma): Promise<T[]> {
  if (!多合同开着() || !rows.length) return rows;
  const m = await 合同金额们of(rows, 库);
  return rows.map((r) => {
    const c = m.get(r.id);
    if (!c || c.来源 === "项目") return r;
    return { ...r, contractAmount: c.数, contractCurrency: c.币种 };
  });
}

/**
 * 已经取好合同合计（合同后）的页面，把它套到整行上给结算卡 / 提成卡用：和 改写合同列 同一个结果，不多查一次库。
 * 合同金额、币种没变（多合同关着 / 没有合同行）= 原行原样返回（同一个引用）。
 */
export function 套合同合计<T extends 带钱行>(p: T, 后: { contractAmount?: number | null; contractCurrency?: string | null }): T {
  if (后.contractAmount === p.contractAmount && 后.contractCurrency === p.contractCurrency) return p;
  return { ...p, contractAmount: 后.contractAmount, contractCurrency: 后.contractCurrency };
}

/**
 * 同 改写合同列，再带上合同合计里别的币种（金额第二刀 G）：有合同行的项目，行里 contractAmount / contractCurrency 换成主币种那份，另加 别币（别的币种各一份）。
 * 做合计的入口（看板、数据页、渠道统计、复盘、AI）用它：每个币种各进各的合计，不只取主币种。关着：原数组原样返回（同一引用），不查库。
 */
export type 带别币<T> = T & { 别币?: { 币种: string; 数: number }[] };
export async function 换合同合计<T extends 带钱行>(rows: T[], 库: { entProjectContract: typeof prisma.entProjectContract } = prisma): Promise<带别币<T>[]> {
  if (!多合同开着() || !rows.length) return rows;
  const m = await 合同金额们of(rows, 库);
  return rows.map((r) => {
    const c = m.get(r.id);
    if (!c || c.来源 === "项目") return r;
    return { ...r, contractAmount: c.数, contractCurrency: c.币种, 别币: 别币种们(c) };
  });
}

/** 一个项目的合同金额（单个入口用） */
export async function 项目合同金额(p: 带钱行): Promise<合同金额> {
  return (await 合同金额们of([p])).get(p.id)!;
}

// ---------------------------------------------------------------- 读合同列表

export type 合同列表结果 = { ok: true; 合同们: (合同行 & { createdAt: string; createdById: string | null; voidedAt: string | null })[]; 合计: 合同金额 } | 错;

export async function 列合同(me: 谁, projectId: string): Promise<合同列表结果> {
  if (!多合同开着()) return 拒(多合同关着话);
  const org = await 权限组织();
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, contractAmount: true, contractCurrency: true, currency: true, members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } });
  if (!p || p.deletedAt) return 拒(项目不在话);
  if (!能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能看合同话);
  const 们 = await prisma.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return {
    ok: true,
    合同们: 们.map((c) => ({ id: c.id, contractNo: c.contractNo, kind: c.kind, amount: c.amount, currency: c.currency, status: c.status, createdAt: c.createdAt.toISOString(), createdById: c.createdById, voidedAt: c.voidedAt?.toISOString() ?? null })),
    合计: 合计合同(们, p),
  };
}

// ---------------------------------------------------------------- 写

type 写结果 = { ok: true; id: string; projectId: string; 合计: 合同金额 } | (错 & { 同款?: 同款合同 });

async function 开头(): Promise<错 | { org: 组织 | null }> {
  if (!多合同开着()) return 拒(多合同关着话);
  await 视图写拦("EntProjectContract");
  return { org: await 权限组织() };
}

const 项目选 = { phase: true, node: true, result: true, id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, contractAmount: true, contractCurrency: true, currency: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } };

async function 记日志(tx: { auditLog: typeof prisma.auditLog }, me: 合同操作人, action: string, projectId: string, name: string, 摘要: string, detail: unknown) {
  return (await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action, entity: "Project", entityId: projectId, summary: `${摘要}（${name}）`, detail: JSON.stringify(detail) } })).id;
}

/** 合同落库后把付款阶段合计调到新应收（T-1056） */
async function 调完(me: 合同操作人, 做: Promise<写结果>, 标记: () => 加回标记 = () => ({})): Promise<写结果> {
  const r = await 做;
  if (r.ok) await 合同口.调平付款阶段(me, r.projectId, 标记());
  return r;
}

/** 签订合同完成后，这一笔写下去合同合计会变的不写（走「发起变更」）。总开关关着不拦 */
/** 合同合计能拿来比的样子：一份生效合同都没有、项目那格也没填正数 = 没有（建下一份时直接比） */
const 比价钱 = (c: 合同金额) => (c.来源 === "项目" && !((c.数 ?? 0) > 0) ? [] : c.生效份数 ? c.分币种 : []);
/** 这一笔写下去合同合计和参考底价比（T-1056） */
async function 低价拦(tx: Parameters<typeof 合同口.查低价>[0] & { entProjectContract: typeof prisma.entProjectContract }, p: Parameters<typeof 合计合同>[1] & { id: string }, 改成: (原: 合同行[]) => 合同行[]): Promise<错 | null> {
  const 原: 合同行[] = await tx.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 话 = await 合同口.查低价(tx, p.id, 比价钱(合计合同(改成(原), p)), 比价钱(合计合同(原, p)));
  return 话 ? 拒(话) : null;
}

async function 旁路拦(tx: { entProjectContract: typeof prisma.entProjectContract }, p: Parameters<typeof 合同口.要走改合同>[0] & Parameters<typeof 合计合同>[1] & { id: string; result: string | null }, 改成: (原: 合同行[]) => 合同行[], 补零 = false, 可补的单 = false): Promise<错 | null> {
  const 原: 合同行[] = await tx.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 前 = 合计合同(原, p), 后 = 合计合同(改成(原), p);
  if (变成混币(前, 后)) return 拒(减款混币话);
  if (补零 && !原.length) return null;
  return 合同口.要走改合同(p, 前, 后) ? 拒(可补的单 && !原.length ? 零单补录话 : 合同口.拒补话(p, 后.数)) : null;
}

/** 建一份合同（主合同 / 补充协议）。照记 = 点过「照录」时带回的那几份同款合同 id（contract-dup.ts） */
export async function 建合同(me: 合同操作人, projectId: string, x: unknown, 照记?: unknown): Promise<写结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  const 好 = 规整合同(x);
  if ("error" in 好) return 拒(好.error);
  return 调完(me, 合同写(() => 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: 项目选 });
    if (!p || p.deletedAt) return 拒(项目不在话);
    if (!能写合同(me, 头.org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能写合同话);
    // 0 元补充协议要挂在已有的合同后面：单独一份会把项目上那一格的金额盖成 0
    if (好.amount === 0 && !(await tx.entProjectContract.count({ where: { projectId: p.id, status: "生效" } }))) return 拒("先录主合同，再录补充协议");
    // 合同金额 0、没有合同记录的已签单：发起变更不认 0，负责人和系统管理员直接建第一份（同项目页直接改）
    const 可补的单 = 合同口.是补零(p, { contractAmount: 好.amount }) && !(await 合同口.取消不补零(tx, p));
    const 补零 = ((!p.pooledAt && p.ownerId === me.id) || (!!头.org && 是系统管理员(me, 头.org))) && 可补的单;
    const 拦 = await 旁路拦(tx, p, (原) => [...原, { ...好, status: "生效", id: "", projectId: p.id }], 补零, 可补的单);
    if (拦) return 拦;
    const 低 = await 低价拦(tx, p, (原) => [...原, { ...好, status: "生效", id: "", projectId: p.id }]);
    if (低) return 低;
    const 同款 = await 查同款合同(tx, p.id, 好, 照记);
    if (同款) return { ok: false as const, error: 同款合同话(同款), 同款 };
    const c = await tx.entProjectContract.create({ data: { projectId: p.id, ...好, createdById: me.id } });
    await 记日志(tx, me, "contract-create", p.id, p.name, `录了一份${好.kind}`, { 合同: c.id, ...好 });
    // 走到这里的补零要么放行、要么本来就不拦（有合同记录的已被上面挡掉）
    if (补零 && !(await tx.entProjectContract.count({ where: { projectId: p.id, id: { not: c.id } } }))) await 合同口.记补零(tx, me, p);
    await 合同口.公式补齐补固定(tx, me, p.id, "录合同");
    const 们 = await tx.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    return { ok: true as const, id: c.id, projectId: p.id, 合计: 合计合同(们, p) };
  })));
}

/** 改一份合同（合同号 / 类型 / 金额 / 币种）；作废的不能改 */
export async function 改合同(me: 合同操作人, contractId: string, x: unknown, 期望?: 合同期望): Promise<写结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  const 好 = 规整合同(x);
  if ("error" in 好) return 拒(好.error);
  let 标记: 加回标记 = {};
  return 调完(me, 合同写(() => 查完再写(async (tx) => {
    const c = await tx.entProjectContract.findUnique({ where: { id: String(contractId ?? "") }, include: { project: { select: 项目选 } } });
    if (!c) return 拒(合同不在话);
    const p = c.project;
    if (p.deletedAt) return 拒(项目不在话);
    if (!能写合同(me, 头.org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能写合同话);
    if (对不上(c, 期望)) return 拒(刚有人改过话);
    if (c.status !== "生效") return 拒("作废的合同不能改");
    // 0 元只给新录的补充协议；原来有钱的不能改成 0（要去掉用作废）
    if (好.amount === 0 && c.amount !== 0) return 拒("合同金额要填，不能是 0");
    if (c.amount < 0 && 好.amount > c.amount) 标记 = { 加回: true, 后有加款: await 合同口.后来签过加款(tx, c) };
    const 拦 = await 旁路拦(tx, p, (原) => 原.map((x) => (x.id === c.id ? { ...x, ...好 } : x)));
    if (拦) return 拦;
    const 低 = await 低价拦(tx, p, (原) => 原.map((x) => (x.id === c.id ? { ...x, ...好 } : x)));
    if (低) return 低;
    await tx.entProjectContract.update({ where: { id: c.id }, data: 好 });
    await 记日志(tx, me, "contract-update", p.id, p.name, "改了一份合同", { 合同: c.id, 改前: { contractNo: c.contractNo, kind: c.kind, amount: c.amount, currency: c.currency }, 改后: 好 });
    await 合同口.公式补齐补固定(tx, me, p.id, "改合同");
    const 们 = await tx.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    return { ok: true as const, id: c.id, projectId: p.id, 合计: 合计合同(们, p) };
  })), () => 标记);
}

/** 作废一份合同（不删行；作废不计入合计）。已经作废的再作废 = 当作成功、不重复记日志 */
export async function 作废合同(me: 合同操作人, contractId: string, 选项?: { 原因?: string; 期望?: 合同期望; 界面?: boolean }): Promise<写结果> {
  const 头 = await 开头();
  if ("ok" in 头) return 头;
  // 原因填写开着时界面交来的是整句（T-1041）；对账那条路是固定写法，照旧
  const 手填 = 选项?.界面 && 原因填写开着() ? await 读原因门槛() : null;
  const 判 = 手填 ? 核手填原因(选项?.原因, 手填, "作废合同") : null;
  if (判 && !判.ok) return 拒(判.error);
  const 原因 = 判?.ok ? 判.值 : 选项?.原因;
  const 待归: string[] = [];
  let 标记: 加回标记 = {};
  const 结果 = await 调完(me, 合同写(() => 查完再写(async (tx) => {
    const c = await tx.entProjectContract.findUnique({ where: { id: String(contractId ?? "") }, include: { project: { select: 项目选 } } });
    if (!c) return 拒(合同不在话);
    const p = c.project;
    if (p.deletedAt) return 拒(项目不在话);
    if (!能写合同(me, 头.org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能写合同话);
    if (对不上(c, 选项?.期望)) return 拒(刚有人改过话);
    if (c.amount < 0) 标记 = { 加回: true, 后有加款: await 合同口.后来签过加款(tx, c) };
    if (c.status === "生效") {
      const 拦 = await 旁路拦(tx, p, (原) => 原.map((x) => (x.id === c.id ? { ...x, status: "作废" } : x)));
      if (拦) return 拦;
      const 低 = await 低价拦(tx, p, (原) => 原.map((x) => (x.id === c.id ? { ...x, status: "作废" } : x)));
      if (低) return 低;
      await tx.entProjectContract.update({ where: { id: c.id }, data: { status: "作废", voidedAt: new Date(), voidedById: me.id } });
      const 志 = await 记日志(tx, me, "contract-void", p.id, p.name, "作废了一份合同", { 合同: c.id, kind: c.kind, amount: c.amount, currency: c.currency, ...(原因 ? { 原因 } : {}) });
      if (判?.ok) 待归.push(await 记原因待归(tx, { 来源: "作废合同", sourceId: `${c.id}:${志}`, 原文: 判.值, authorId: me.id }));
      await 合同口.公式补齐补固定(tx, me, p.id, "作废合同");
    }
    const 们 = await tx.entProjectContract.findMany({ where: { projectId: p.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    return { ok: true as const, id: c.id, projectId: p.id, 合计: 合计合同(们, p) };
  })), () => 标记);
  请归原因(待归);
  return 结果;
}

// ---------------------------------------------------------------- 开关第一次打开：带入现有单合同金额

const 可带入条件 = { contractAmount: { gt: 0 }, entContracts: { none: {} } } as const;

/** 只读计数：开关打开时有多少个项目有单合同金额、还没有合同行（= 带入会写几份）。不写库，随时可调，开关开关都能调（给 Even 报数用） */
export async function 带入计数(): Promise<{ 可带入项目数: number; 已有合同行项目数: number }> {
  return 看已删(async () => ({
    可带入项目数: await prisma.project.count({ where: 可带入条件 }),
    已有合同行项目数: await prisma.project.count({ where: { entContracts: { some: {} } } }),
  }));
}

/**
 * 把现有单合同金额写成合同表第一行（主合同、生效、币种 = 合同币种，没有取项目币种）。**没有任何自动调用**：开关第一次打开后由系统管理员决定要不要跑，
 * 或由写入脚本先在 3703 副本演练再上 c2（先报 Even 项目数再写）。只带「合同金额 > 0 且还没有合同行」的项目，已有合同行的不动，所以重复跑不会多写。
 * 回滚 = 删这批行（返回的 创建的项目ids 留给撤回用），项目上那一格不动。只有系统管理员、且开关开着才能跑。
 */
export async function 带入现有单合同(me: 合同操作人): Promise<{ ok: true; 写了: number; 创建的项目ids: string[] } | 错> {
  if (!多合同开着()) return 拒(多合同关着话);
  await 视图写拦("EntProjectContract");
  const org = await 权限组织();
  if (!是系统管理员(me, org)) return 拒("只有系统管理员能带入现有合同金额");
  const 项目们 = await 看已删(() => prisma.project.findMany({ where: 可带入条件, select: { id: true, contractAmount: true, contractCurrency: true, currency: true }, orderBy: { id: "asc" } }));
  const 写进: string[] = [];
  for (const 段 of 分片(项目们)) {
    await 查完再写(async (tx) => {
      const 已有 = new Set((await 分段查(段.map((p) => p.id), (子) => tx.entProjectContract.findMany({ where: { projectId: { in: 子 } }, select: { projectId: true } }))).map((c) => c.projectId));
      const 要写 = 段.filter((p) => !已有.has(p.id));
      if (!要写.length) return;
      await tx.entProjectContract.createMany({ data: 要写.map((p) => ({ projectId: p.id, kind: "主合同", amount: 两位(p.contractAmount!), currency: p.contractCurrency || p.currency, createdById: me.id })) });
      for (const p of 要写) 写进.push(p.id);
    });
  }
  return { ok: true, 写了: 写进.length, 创建的项目ids: 写进 };
}
