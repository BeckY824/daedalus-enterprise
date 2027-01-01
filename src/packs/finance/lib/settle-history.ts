/**
 * 结算金额·历史迁移（金额第一刀·E 单 1212A-67E，拆单第 5 节）：把上线前订单阶段「预计成交金额」已有值、还没填结算的项目，
 * 一次性补成结算金额。服务端 / 脚本专用（scripts/ent-settle-history.ts 调这里），读写库，不要进浏览器包。
 *
 * 范围（可核的判断，不写死项目 id、不写死条数；期望条数由调用方给，对不上整批不写）：
 *   阶段 = 订单、没删（deletedAt 空）、预计成交金额 amount > 0、结算状态 settleStatus 空，再排掉「历史成交・无合同」（来源 + 合同金额空，system-created.ts）。
 * 分三档（都写 结算金额 = amount、结算币种 = 项目币种 currency、来源「历史迁移」、确认人空）：
 *   已确认      合同金额非空，且与 amount 不同（按两位小数比），且合同币种与项目币种相同（忽略大小写；合同币种空不算相同）。写 settleConfirmedAt = 写入那一刻（67C 撤销确认靠它认「因这次确认才固定」）。
 *   待确认·币种不同  合同金额非空、与 amount 不同、但合同币种与项目币种不同（或合同币种空）：写待确认，等财务核币种。
 *   待确认      其余（合同金额与 amount 相同，或没有合同金额）：写待确认，不写确认时刻。
 * 不碰提成：不写 EntCommission，不触发固定（上线前已固定的提成原样）。待确认的行本来就不固定；已确认的行等补了底价才固定（固定实际提成 的门）。
 *
 * 写入：先把改前各列和这次要写的值落成名单（调用方给路径，权限 600，不进仓库），再整批一个事务写；写的当时逐行核「还是空 + amount 没变」，任一行不符整批回滚。
 * 重跑：已写过的行结算状态不再为空，不在范围里，重跑 = 0 条（期望数也要给 0，否则对不上就停）。
 * 撤回：只撤「来源仍是历史迁移，且结算各列还和写入时一模一样」的行（置回改前）；财务改过 / 确认过 / 系统管理员撤销过确认的、
 *   迁移之后固定了提成的、项目已不在的，一律跳过并分类列出，不静默覆盖。每个项目一条 settle-migrate / settle-migrate-revert 留痕（summary「结算-迁移…」）。
 * 时间一律由调用方传 现在，不在这里取当下时刻。
 */
import type { 包库型 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 读组织于 } from "@/lib/enterprise/org";
import { 是系统管理员of } from "@/lib/enterprise/org-core";
import { 分段查 } from "@/lib/sql-chunk";
import { 历史成交无合同来源 } from "@/lib/project/system-created";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 结算来源 } from "@/lib/project/settle-words";
import type { PrismaClient } from "@/generated/prisma";

export const 迁移动作 = "settle-migrate";
export const 迁移撤回动作 = "settle-migrate-revert";
export const 迁移留痕名 = "结算-迁移";

export type 档 = "已确认" | "待确认·币种不同" | "待确认";
export const 档们: readonly 档[] = ["已确认", "待确认·币种不同", "待确认"];

/** 迁移会动的列（名单里「改前」「写入」都是这一套；时间存 ISO 串） */
export type 结算列 = {
  settleAmount: number | null; settleCurrency: string | null; settleStatus: string | null; settleSource: string | null;
  settleById: string | null; settleAt: string | null; settleConfirmedById: string | null; settleConfirmedAt: string | null;
  invoicedAmount: number | null;
};
const 列名们: (keyof 结算列)[] = ["settleAmount", "settleCurrency", "settleStatus", "settleSource", "settleById", "settleAt", "settleConfirmedById", "settleConfirmedAt", "invoicedAmount"];

/** 名单行：改前 / 写入各结算列；另记写入时核「没变」用的几格（项目币种、合同金额 / 币种、项目来源）和改前的更新时刻（写入用它做条件并写回；撤回不用它，写回的是撤回那刻读到的当前值） */
export type 名单行 = {
  id: string; 档: 档; 改前: 结算列; 写入: 结算列; 预计金额: number; 合同金额: number | null;
  项目币种: string; 合同币种: string | null; 项目来源: string | null; 改前更新时刻: string;
};
export type 名单文件 = { 版本: 2; 批次: string; 依据: string; 写入时刻: string; 期望: 期望数; 档数: Record<档, number>; 行: 名单行[] };
export type 期望数 = { 总: number; 已确认: number; 币种不同: number; 待确认: number };

type 库 = Pick<包库型<"财务">, "project" | "auditLog" | "entCommission">;
const 项目选 = {
  id: true, updatedAt: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, source: true, phase: true, deletedAt: true,
  settleAmount: true, settleCurrency: true, settleStatus: true, settleSource: true, settleById: true, settleAt: true, settleConfirmedById: true, settleConfirmedAt: true, invoicedAmount: true,
} satisfies Prisma.ProjectSelect;
type 项目行 = Prisma.ProjectGetPayload<{ select: typeof 项目选 }>;

const 两位 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const 币同 = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.trim().toUpperCase() === b.trim().toUpperCase();
const 时串 = (d: Date | null) => (d ? d.toISOString() : null);

/** 这一行落在哪一档（纯判断，范围已确认过才调） */
export function 分档(p: { amount: number; currency: string; contractAmount: number | null; contractCurrency: string | null }): 档 {
  if (p.contractAmount == null || 两位(p.contractAmount) === 两位(p.amount)) return "待确认";
  // 合同币种为空按项目币种算（同 order-amount.ts 的 contractCurrency || currency）
  return 币同(p.contractCurrency || p.currency, p.currency) ? "已确认" : "待确认·币种不同";
}

/** 范围条件（订单阶段、没删、预计成交金额 > 0、结算状态空；历史成交・无合同在内存里再排） */
const 范围where = { phase: "订单", deletedAt: null, amount: { gt: 0 }, settleStatus: null } satisfies Prisma.ProjectWhereInput;
const 无合同的老单 = (p: 项目行) => p.source === 历史成交无合同来源 && p.contractAmount == null;

/** 范围里的行 + 分档 + 因「历史成交・无合同」被排掉的条数（给出来让人核，不静默） */
export async function 读范围(db: Pick<包库型<"财务">, "project">): Promise<{ 行: (项目行 & { 档: 档 })[]; 排掉老单: number; 异常状态订单: number }> {
  const 全 = await 看全部(() => 事务里读("财务", "项目", db).project.findMany({ where: 范围where, select: 项目选, orderBy: { id: "asc" } }));
  const 行 = 全.filter((p) => !无合同的老单(p)).map((p) => ({ ...p, 档: 分档(p) }));
  const 异常状态订单 = await 看全部(() => 事务里读("财务", "项目", db).project.count({ where: { phase: "订单", deletedAt: null, AND: [{ settleStatus: { not: null } }, { settleStatus: { not: 结算状态值.待确认 } }, { settleStatus: { not: 结算状态值.已确认 } }] } }));
  return { 行, 排掉老单: 全.length - 行.length, 异常状态订单 };
}

export type 数结果 = { 总: number; /** 订单阶段、没删、结算状态不是空也不是「待确认 / 已确认」的订单条数（异常状态，不在范围里，只列条数让人核） */ 异常状态订单: number; 档数: Record<档, number>; 排掉老单: number; /** 已确认档：合同金额合计 − 结算金额合计（同币种才有意义，只报差） */ 已确认档合同减结算: number };
export function 汇总(行: { 档: 档; amount: number; contractAmount: number | null }[], 排掉老单: number, 异常状态订单 = 0): 数结果 {
  const 档数: Record<档, number> = { 已确认: 0, "待确认·币种不同": 0, 待确认: 0 };
  let 差 = 0;
  for (const r of 行) {
    档数[r.档] += 1;
    if (r.档 === "已确认") 差 += (r.contractAmount ?? 0) - r.amount;
  }
  return { 总: 行.length, 异常状态订单, 档数, 排掉老单, 已确认档合同减结算: 两位(差) };
}

/** 期望数和实际逐项比；全对 = 空数组，否则每项一句话（只有数字） */
export function 核期望(实: 数结果, 期: 期望数): string[] {
  const 错: string[] = [];
  const 比 = (名: string, 该: number, 得: number) => { if (该 !== 得) 错.push(`${名}：期望 ${该}，实际 ${得}`); };
  比("总数", 期.总, 实.总);
  比("已确认档", 期.已确认, 实.档数["已确认"]);
  比("待确认·币种不同档", 期.币种不同, 实.档数["待确认·币种不同"]);
  比("待确认档", 期.待确认, 实.档数["待确认"]);
  return 错;
}

/** 这一行要写的值（现在 = 写入那一刻） */
export function 要写的(p: { amount: number; currency: string; 档: 档 }, 现在: Date): 结算列 {
  const 确认 = p.档 === "已确认";
  return {
    settleAmount: p.amount, settleCurrency: p.currency, settleStatus: 确认 ? 结算状态值.已确认 : 结算状态值.待确认, settleSource: 结算来源.历史迁移,
    settleById: null, settleAt: 现在.toISOString(), settleConfirmedById: null, settleConfirmedAt: 确认 ? 现在.toISOString() : null, invoicedAmount: null,
  };
}
const 取列 = (p: 项目行): 结算列 => ({
  settleAmount: p.settleAmount, settleCurrency: p.settleCurrency, settleStatus: p.settleStatus, settleSource: p.settleSource, settleById: p.settleById,
  settleAt: 时串(p.settleAt), settleConfirmedById: p.settleConfirmedById, settleConfirmedAt: 时串(p.settleConfirmedAt), invoicedAmount: p.invoicedAmount,
});
/** 写入值里 invoicedAmount 不写（迁移不碰已开票金额）：比对时两边都取当前值，所以「写入」里记改前的值 */
export function 造名单(行: (项目行 & { 档: 档 })[], 现在: Date, 批次: string, 依据: string, 期望: 期望数): 名单文件 {
  const 汇 = 汇总(行, 0);
  return {
    版本: 2, 批次, 依据, 写入时刻: 现在.toISOString(), 期望, 档数: 汇.档数,
    行: 行.map((p) => {
      const 前 = 取列(p);
      return {
        id: p.id, 档: p.档, 改前: 前, 写入: { ...要写的(p, 现在), invoicedAmount: 前.invoicedAmount }, 预计金额: p.amount, 合同金额: p.contractAmount,
        项目币种: p.currency, 合同币种: p.contractCurrency, 项目来源: p.source, 改前更新时刻: p.updatedAt.toISOString(),
      };
    }),
  };
}

const 同列 = (a: 结算列, b: 结算列) => 列名们.every((k) => a[k] === b[k]);
const 日 = (s: string | null) => (s ? new Date(s) : null);

export type 操作人 = { id: string; name: string };
/** 留痕正文前缀由调用方（脚本）按企业版批量写入的统一写法给：加前缀(summary)、加详情(detail) */
export type 留痕写法 = { 加前缀: (summary: string) => string; 加详情: (detail: Record<string, unknown>, 项目id: string) => Record<string, unknown> };

/**
 * 整批写：一个事务；每行写的当时核「结算状态还是空、预计金额没变、阶段仍是订单、没删」，任一行不符就抛错，整批回滚、一行不留。
 * 提成不碰。返回写了几条（= 名单行数）
 */
export async function 写入(
  tx: 库, 名单: 名单文件, 操作: 操作人, 现在: Date, 写法: 留痕写法,
): Promise<number> {
  let 写了 = 0;
  for (const r of 名单.行) {
    const 改 = await tx.project.updateMany({
      where: { id: r.id, updatedAt: new Date(r.改前更新时刻), phase: "订单", deletedAt: null, settleStatus: null, amount: r.预计金额, currency: r.项目币种, contractAmount: r.合同金额, contractCurrency: r.合同币种, source: r.项目来源 },
      data: { updatedAt: new Date(r.改前更新时刻), settleAmount: r.写入.settleAmount, settleCurrency: r.写入.settleCurrency, settleStatus: r.写入.settleStatus, settleSource: r.写入.settleSource, settleById: r.写入.settleById, settleAt: 日(r.写入.settleAt), settleConfirmedById: r.写入.settleConfirmedById, settleConfirmedAt: 日(r.写入.settleConfirmedAt) },
    });
    if (改.count !== 1) throw new Error(`写入时发现有一行已变（结算状态不再为空、金额 / 币种 / 合同 / 来源 / 更新时刻变了或阶段变了），整批回滚：${r.id}`);
    await tx.auditLog.create({
      data: {
        userId: 操作.id, userName: 操作.name, action: 迁移动作, entity: "Project", entityId: r.id, at: 现在,
        summary: 写法.加前缀(`${迁移留痕名}：历史预计成交金额补成结算金额（${r.档}）`),
        detail: JSON.stringify(写法.加详情({ 档: r.档, 状态: r.写入.settleStatus, 来源: 结算来源.历史迁移, 确认时刻: r.写入.settleConfirmedAt }, r.id)),
      },
    });
    写了 += 1;
  }
  return 写了;
}

/** 写完回读：库里每行的结算列是否等于名单「写入」；返回不一致的 id */
export async function 回读(db: Pick<包库型<"财务">, "project">, 名单: 名单文件): Promise<string[]> {
  const 现 = await 分段查(名单.行.map((r) => r.id), (段) => 看全部(() => 事务里读("财务", "项目", db).project.findMany({ where: { id: { in: 段 } }, select: 项目选 })));
  const 表 = new Map(现.map((p) => [p.id, p]));
  return 名单.行.filter((r) => { const p = 表.get(r.id); return !p || !同列(取列(p), r.写入) || p.updatedAt.toISOString() !== r.改前更新时刻; }).map((r) => r.id);
}

export type 撤回跳过原因 = "已是改前" | "来源不是历史迁移" | "已被确认或确认被撤销" | "结算值被改过" | "迁移之后固定了提成" | "写入之后有结算留痕" | "项目已不在";
/** 撤: 能撤的行；现更新: 算计划那一刻读到的各项目「最近更新」（毫秒），撤回写回它（迁移后被正常编辑过的项目不退回旧值）；跳过: 不撤的行和原因 */
export type 撤回计划 = { 撤: 名单行[]; 现更新: Record<string, number>; 跳过: { id: string; 原因: 撤回跳过原因 }[] };

/** 逐行判：能撤 / 跳过（带原因）。不写库 */
export async function 算撤回(db: Pick<包库型<"财务">, "project" | "entCommission" | "auditLog">, 名单: 名单文件): Promise<撤回计划> {
  const 全部id = 名单.行.map((r) => r.id);
  const 现 = await 分段查(全部id, (段) => 看全部(() => 事务里读("财务", "项目", db).project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: 项目选 })));
  const 表 = new Map(现.map((p) => [p.id, p]));
  const 提成 = await 分段查(全部id, (段) => 看全部(() => db.entCommission.findMany({ where: { projectId: { in: 段 }, fixedAt: { not: null } }, select: { projectId: true, fixedAt: true } })));
  const 固定于 = new Map(提成.map((c) => [c.projectId, c.fixedAt!]));
  // 写入之后这个项目有没有别的 settle-* 操作留痕（填 / 确认 / 撤销确认 / 退出订单 …；不含迁移自己和迁移撤回）：有就不撤，免得盖掉财务的动作
  const 痕 = await 分段查(全部id, (段) => 看全部(() => db.auditLog.findMany({ where: { entity: "Project", entityId: { in: 段 }, action: { startsWith: "settle-" }, at: { gte: new Date(名单.写入时刻) }, AND: [{ action: { not: 迁移动作 } }, { action: { not: 迁移撤回动作 } }] }, select: { entityId: true } })));
  const 有痕 = new Set(痕.map((x) => x.entityId));
  const 写入刻 = new Date(名单.写入时刻).getTime();
  const 撤: 名单行[] = [];
  const 跳过: 撤回计划["跳过"] = [];
  const 现更新: Record<string, number> = {};
  for (const r of 名单.行) {
    const p = 表.get(r.id);
    if (!p) { 跳过.push({ id: r.id, 原因: "项目已不在" }); continue; }
    const 现列 = 取列(p);
    if (同列(现列, r.改前)) { 跳过.push({ id: r.id, 原因: "已是改前" }); continue; }
    if (现列.settleSource !== 结算来源.历史迁移) { 跳过.push({ id: r.id, 原因: "来源不是历史迁移" }); continue; }
    if (!同列(现列, r.写入)) {
      跳过.push({ id: r.id, 原因: 现列.settleStatus !== r.写入.settleStatus || 现列.settleConfirmedAt !== r.写入.settleConfirmedAt ? "已被确认或确认被撤销" : "结算值被改过" });
      continue;
    }
    const 固 = 固定于.get(r.id);
    if (固 && 固.getTime() >= 写入刻) { 跳过.push({ id: r.id, 原因: "迁移之后固定了提成" }); continue; }
    if (有痕.has(r.id)) { 跳过.push({ id: r.id, 原因: "写入之后有结算留痕" }); continue; }
    撤.push(r);
    现更新[r.id] = p.updatedAt.getTime();
  }
  return { 撤, 现更新, 跳过 };
}

/** 撤回后回读：计划里「撤」的行，库里结算各列是否等于改前、最近更新是否仍是撤回那刻读到的值；返回不一致的 id */
export async function 回读撤(db: Pick<包库型<"财务">, "project">, 撤: 名单行[], 现更新: Record<string, number>): Promise<string[]> {
  const 现 = await 分段查(撤.map((r) => r.id), (段) => 看全部(() => 事务里读("财务", "项目", db).project.findMany({ where: { id: { in: 段 } }, select: 项目选 })));
  const 表 = new Map(现.map((p) => [p.id, p]));
  return 撤.filter((r) => { const p = 表.get(r.id); return !p || !同列(取列(p), r.改前) || p.updatedAt.getTime() !== 现更新[r.id]; }).map((r) => r.id);
}

/** 撤回：只写计划里「撤」的行；写的当时再核一遍结算列没变（变了整批回滚）。返回撤了几条 */
export async function 撤回(tx: 库, 计划: 撤回计划, 操作: 操作人, 现在: Date, 写法: 留痕写法): Promise<number> {
  let 撤了 = 0;
  for (const r of 计划.撤) {
    const w = r.写入;
    const 现 = new Date(计划.现更新[r.id]);
    const 改 = await tx.project.updateMany({
      where: {
        id: r.id, updatedAt: 现, settleSource: 结算来源.历史迁移, settleStatus: w.settleStatus, settleAmount: w.settleAmount, settleCurrency: w.settleCurrency,
        settleAt: 日(w.settleAt), settleConfirmedAt: 日(w.settleConfirmedAt), settleConfirmedById: w.settleConfirmedById, settleById: w.settleById,
      },
      data: { updatedAt: 现, settleAmount: r.改前.settleAmount, settleCurrency: r.改前.settleCurrency, settleStatus: r.改前.settleStatus, settleSource: r.改前.settleSource, settleById: r.改前.settleById, settleAt: 日(r.改前.settleAt), settleConfirmedById: r.改前.settleConfirmedById, settleConfirmedAt: 日(r.改前.settleConfirmedAt) },
    });
    if (改.count !== 1) throw new Error(`撤回时发现有一行已变，整批回滚：${r.id}`);
    await tx.auditLog.create({
      data: {
        userId: 操作.id, userName: 操作.name, action: 迁移撤回动作, entity: "Project", entityId: r.id, at: 现在,
        summary: 写法.加前缀(`${迁移留痕名}撤回：结算各列回到迁移前（${r.档}）`),
        detail: JSON.stringify(写法.加详情({ 档: r.档, 回到: "改前" }, r.id)),
      },
    });
    撤了 += 1;
  }
  return 撤了;
}

/** 操作人必须在职（active）且是系统管理员（业务角色总管理、没设业务线或带系统管理员标记）；返回话，空 = 通过 */
export async function 核操作人(db: Pick<包库型<"财务">, "user" | "entMember" | "entDept" | "setting">, id: string): Promise<string | null> {
  const u = await 事务里读("财务", "人员", db).user.findUnique({ where: { id }, select: { id: true, active: true } });
  if (!u) return `找不到操作人「${id}」（--操作人 要填账号的 userId）`;
  if (!u.active) return "操作人账号已停用，不能用";
  const org = await 读组织于(db);
  if (!是系统管理员of(org, u.id)) return "操作人不是系统管理员（业务角色总管理、没设业务线或带系统管理员标记），不能用";
  return null;
}

export type 核对结果 = {
  /** 来源仍是历史迁移的订单数 */ 迁移行: number;
  /** ① 结算金额 / 币种和现在的预计不同，或合同金额 / 币种换算出的档和写入时记的不同（含找不到写入留痕）的行数 */ 变了: number;
  变了_金额币种: number; 变了_分档: number; 变了_无留痕: number;
  /** ② 写入时刻之后固定的提成数（只数迁移写过的项目） */ 写后固定提成: number;
  /** 提示用（不影响通过与否）：迁移留痕里写过的项目数 / 其中仍在订单阶段的 / 其中现在的结算状态和写入时记的不同的（财务确认过、系统管理员撤销过都算） */
  写过: number; 仍在订单: number; 状态不同: number;
};
/** 只读：开开关前跑。两个数都是 0 才算过 */
export async function 核对(db: Pick<包库型<"财务">, "project" | "auditLog" | "entCommission">): Promise<核对结果> {
  const 行 = await 看全部(() => 事务里读("财务", "项目", db).project.findMany({ where: { settleSource: 结算来源.历史迁移, phase: "订单", deletedAt: null }, select: 项目选 }));
  const 留 = await 看全部(() => db.auditLog.findMany({ where: { action: 迁移动作, entity: "Project" }, select: { entityId: true, detail: true, at: true }, orderBy: { at: "asc" } }));
  const 写过 = new Map<string, { 档: string | null; 状态: string | null; at: Date }>();
  for (const x of 留) {
    let 档值: string | null = null, 状态值: string | null = null;
    try { const d = JSON.parse(x.detail ?? "{}") as { 档?: unknown; 状态?: unknown }; 档值 = typeof d.档 === "string" ? d.档 : null; 状态值 = typeof d.状态 === "string" ? d.状态 : null; } catch { 档值 = null; 状态值 = null; }
    写过.set(x.entityId ?? "", { 档: 档值, 状态: 状态值, at: x.at }); // 同一项目多条取最后一条
  }
  let 金额币种 = 0, 分档变 = 0, 无痕 = 0, 变了 = 0;
  for (const p of 行) {
    const 金 = p.settleAmount == null || 两位(p.settleAmount) !== 两位(p.amount) || !币同(p.settleCurrency, p.currency);
    const 痕 = 写过.get(p.id);
    const 档变 = !!痕 && 痕.档 !== 分档(p);
    const 缺 = !痕 || 痕.档 == null;
    if (金) 金额币种 += 1;
    if (档变 && !缺) 分档变 += 1;
    if (缺) 无痕 += 1;
    if (金 || (档变 && !缺) || 缺) 变了 += 1;
  }
  const 项目们 = [...写过.keys()];
  const 提成 = await 分段查(项目们, (段) => 看全部(() => db.entCommission.findMany({ where: { projectId: { in: 段 }, fixedAt: { not: null } }, select: { projectId: true, fixedAt: true } })));
  const 写后固定提成 = 提成.filter((c) => c.fixedAt!.getTime() >= 写过.get(c.projectId)!.at.getTime()).length;
  const 现状 = await 分段查(项目们, (段) => 看全部(() => 事务里读("财务", "项目", db).project.findMany({ where: { id: { in: 段 } }, select: { id: true, phase: true, deletedAt: true, settleStatus: true } })));
  const 订单中 = 现状.filter((p) => p.phase === "订单" && p.deletedAt == null);
  const 状态不同 = 订单中.filter((p) => { const 记 = 写过.get(p.id)?.状态; return 记 != null && p.settleStatus !== 记; }).length;
  return { 迁移行: 行.length, 变了, 变了_金额币种: 金额币种, 变了_分档: 分档变, 变了_无留痕: 无痕, 写后固定提成, 写过: 项目们.length, 仍在订单: 订单中.length, 状态不同 };
}
