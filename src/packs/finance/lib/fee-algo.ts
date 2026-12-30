/**
 * 可开票金额的算法设置 + 自定义费用字段（1217A-187）：读取和设置。
 * 算法只有一处出口：invoice-amount.ts 的 可开票金额()；这里只负责把「设置 + 每个项目的自定义费用值」批量取好、交给它。
 *   - 全部随「财务管理」开关：关着 = 读算法包 回 undefined、不查库，调用方照旧传不传都和改前一字不差；设置没存过也回 undefined（上线当天数一分不变）
 *   - 设置存 Setting 键 feeAlgo：{ 模式, 居间费, 其他费用, 勾的字段 }；字段停用 = 不减（设置里勾的记着，再启用就又算）
 *   - 取数批量：一批项目一次查 EntProjectFeeValue（分段），不是每个项目多查一次
 * 字段增删改和值的存取在 fee-fields-admin.ts / fee-values.ts
 */
import { 包库 } from "@/lib/pack-db";
import { getSetting } from "@/lib/settings";
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 设其他费用已迁出镜像 } from "@/packs/finance/lib/fee-other-mirror";
import { 业务角色 } from "@/lib/sync/dept-policy";
import { 开票比分母, type 可开票算法, type 费用扣口径 } from "@/lib/project/invoice-amount";

const prisma = 包库("财务");

export const 算法设置键 = "feeAlgo";

export type 算法设置 = { 模式: "合同金额" | "算法"; 居间费: boolean; 其他费用: boolean; 勾的字段: string[] };
/** 没存过 = 现在的算式（合同金额 − 居间费 − 其他费用，不含任何自定义字段） */
export const 默认算法设置: 算法设置 = { 模式: "算法", 居间费: true, 其他费用: true, 勾的字段: [] };

export function 规整算法设置(v: unknown): 算法设置 {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  return {
    模式: o.模式 === "合同金额" ? "合同金额" : "算法",
    居间费: o.居间费 !== false,
    其他费用: o.其他费用 !== false,
    勾的字段: Array.isArray(o.勾的字段) ? [...new Set(o.勾的字段.filter((x): x is string => typeof x === "string"))] : [],
  };
}

/** 可填角色里的「财务名单」（认 org-structure 的财务名单，和已开票、汇率同一份）；系统管理员不用勾也总能填 */
export const 财务名单键 = "finance_roster";
/** 只读角色（管理员、销售教练）填不了任何业务数据：不能当可填角色。老设置里已勾的按没勾处理（读出来就滤掉，设置页提示） */
export const 费用不可填角色: readonly string[] = ["admin", "coach"];
export const 可填角色键们: readonly string[] = [...业务角色.filter((k) => !费用不可填角色.includes(k)), 财务名单键];

export type 费用字段行 = { id: string; name: string; sortOrder: number; enabled: boolean; fillRoles: string[]; viewRoles: string[] | null; /** 老设置里勾过的只读角色（已按没勾处理）；没有 = 不出现这个键 */ 只读已勾?: string[] };
export const 角色们of = (raw: string | null): string[] | null => {
  if (raw == null) return null;
  try { const v: unknown = JSON.parse(raw); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};
export const 转字段行 = (f: { id: string; name: string; sortOrder: number; enabled: boolean; fillRoles: string; viewRoles: string | null }): 费用字段行 => {
  const 全 = 角色们of(f.fillRoles) ?? [];
  const 只读 = 全.filter((k) => 费用不可填角色.includes(k));
  return { id: f.id, name: f.name, sortOrder: f.sortOrder, enabled: f.enabled, fillRoles: 全.filter((k) => !费用不可填角色.includes(k)), viewRoles: 角色们of(f.viewRoles), ...(只读.length ? { 只读已勾: 只读 } : {}) };
};

export async function 读费用字段们(db: Pick<Prisma.TransactionClient, "entCustomFeeField"> = prisma): Promise<费用字段行[]> {
  return (await db.entCustomFeeField.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }] })).map(转字段行);
}

/** 库连接：事务里调就传 tx（企业版库只开一条连接，事务里走外面的 prisma 会排在事务后面干等）；表和 Setting 都直接读、不走设置缓存 */
export type 费用库 = Pick<Prisma.TransactionClient, "setting" | "entCustomFeeField" | "entProjectFeeValue">;

/** 存着的设置（没存过 = null）；不看开关，设置页用 */
export async function 读已存算法设置(db: 费用库 = prisma): Promise<算法设置 | null> {
  const 行 = await db.setting.findUnique({ where: { key: 算法设置键 } });
  if (!行) return null;
  try { return 规整算法设置(JSON.parse(行.value)); } catch { return null; }
}

export type 算法包 = { 算法: 可开票算法; /** 算法里真在减的自定义字段（启用 + 勾了），按设置里的顺序；算式文字、明细用 */ 字段们: { id: string; name: string }[]; 值of: (项目id: string) => { 字段Id: string; 金额: number | null; 币种: string }[] | undefined };

/**
 * 一批项目算可开票金额要的东西。财务管理关着 / 设置没存过 = undefined（不查库）。
 * 勾的字段里停用的、已不存在的不进 字段Ids（停用即不减）；没有可算的字段 = 不查值
 */
export async function 读算法包(项目ids: readonly string[], db: 费用库 = prisma): Promise<算法包 | undefined> {
  if (!结算开着()) return undefined;
  const 设 = await 读已存算法设置(db);
  if (!设) return undefined;
  const 勾 = new Set(设.勾的字段);
  const 在减 = (await db.entCustomFeeField.findMany({ where: { enabled: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true } })).filter((f) => 勾.has(f.id));
  const 启用 = new Set(在减.map((f) => f.id));
  const 算法: 可开票算法 = { 模式: 设.模式, 居间费: 设.居间费, 其他费用: 设.其他费用, 字段Ids: 启用 };
  const 值 = new Map<string, { 字段Id: string; 金额: number | null; 币种: string }[]>();
  if (设.模式 === "算法" && 启用.size && 项目ids.length) {
    for (const r of await 分段查([...new Set(项目ids)], (段) => db.entProjectFeeValue.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, fieldId: true, amount: true, currency: true } }))) {
      if (!启用.has(r.fieldId)) continue;
      (值.get(r.projectId) ?? 值.set(r.projectId, []).get(r.projectId)!).push({ 字段Id: r.fieldId, 金额: r.amount, 币种: r.currency });
    }
  }
  return { 算法, 字段们: 在减, 值of: (id) => 值.get(id) };
}

/** 把这个项目的自定义费用值挂到行上再交给 可开票金额()（没有算法包 = 原样返回，不多一个键） */
export const 带自定义费用 = <T extends { id: string }>(p: T, 包?: 算法包): T & { 自定义费用?: { 字段Id: string; 金额: number | null; 币种: string }[] } => (包 ? { ...p, 自定义费用: 包.值of(p.id) } : p);

/** 开票%的分母（含算法设置和自定义费用）：超开提醒这类一次只算一个项目的地方用，自己取算法包 */
export async function 开票分母含算法(db: 费用库, p: { id: string; contractAmount: number | null; brokerFee: number | null; otherFee: number | null; invoiceAmountOverride: number | null; contractCurrency?: string | null; currency?: string }, 扣?: 费用扣口径): Promise<number | null> {
  const 包 = await 读算法包([p.id], db);
  return 开票比分母(带自定义费用(p, 包), 扣, 包?.算法);
}

/** 迁移标记（Setting）：值是 JSON { 批次, 字段Id, 时刻 }；迁移脚本写、撤回删。「已迁出」只认它，不看算法设置里「其他费用」那个勾（设置里手动取消勾 ≠ 迁过） */
export const 其他费用迁出标记键 = "feeOtherMigrated";
const 标记有效 = (v: unknown): boolean => !!v && typeof v === "object" && typeof (v as Record<string, unknown>).字段Id === "string";

/**
 * 「其他费用」标准字段已迁成同名自定义字段（T-0499）：财务管理开着、且库里有迁移标记 feeOtherMigrated（迁移脚本写、撤回删）。
 * 项目详情、设置页、AI 查询据此不再摆这个标准字段（值留在 Project.otherFee 列、已迁进自定义字段，不再参与算法）；服务端也不再收这一列的新值。
 * 不看算法设置里「其他费用」那一勾：开票按金额开着时迁移只取消这一勾、不勾新字段，且设置里手动取消勾的不算迁过。
 * 不传 db = 走设置缓存，不多查库；事务里传 tx（企业版库只开一条连接，事务里走外面的 prisma 会排在事务后面干等）
 */
export async function 其他费用已迁出(db?: Pick<Prisma.TransactionClient, "setting">): Promise<boolean> {
  if (!结算开着()) return false;
  if (db) {
    const 行 = await db.setting.findUnique({ where: { key: 其他费用迁出标记键 } });
    if (!行) return false;
    try { return 标记有效(JSON.parse(行.value)); } catch { return false; }
  }
  return 标记有效(await getSetting<unknown>(其他费用迁出标记键));
}

/** AI 查询每次执行前调一次：把库里的迁移标记同步进 fee-other-mirror.ts，之后的同步字段表（项目字段按开票开关）据此去掉「其他费用」列，与页面同数 */
export async function 刷新其他费用迁出镜像(): Promise<boolean> {
  const v = await 其他费用已迁出();
  设其他费用已迁出镜像(v);
  return v;
}
