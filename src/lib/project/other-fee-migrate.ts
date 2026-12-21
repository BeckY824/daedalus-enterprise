/**
 * 「其他费用」标准字段 → 同名自定义金额字段（T-0499；E-1146 第 4 条、E-1147 二.4，E-1149 未反对）。脚本 scripts/ent-other-fee-migrate.ts 和用例都调这里。
 *
 * 做什么（一个事务）：
 *   ① 建「其他费用」自定义金额字段（启用，可填角色由调用方给，谁能看 = 同项目金额）；
 *   ② 每个 otherFee 非 0 的项目写一格值（金额原样，币种取合同币种，没有取项目币种；Project.otherFee 列原值不改、不删）；
 *   ③ 可开票算法设置：取消系统字段「其他费用」、把新字段勾上（模式保持原样，没存过设置按默认算式起）；
 *   ④ 每个项目一条操作日志、设置一条；写一个标记（Setting feeOtherMigrated），以后重跑只补标记之后新冒出来的非 0 项目。
 * 财务管理关着时算法设置不生效，可开票金额仍按旧列算 = 数不变；开着且「开票按金额」关着：迁前扣旧列、迁后扣新字段 = 数不变；
 * 「开票按金额」开着：迁前其他费用不扣、迁后新字段要扣 = 可开票金额会变，空跑把会变的项目数单独报，写入要带 期望可开票会变，对不上不写。
 *
 * 默认只数不写。写入要同时给：apply、期望项目数、名单文件路径（权限 600，已存在不覆盖，写在事务之前，事务失败就删掉）、可填角色、在库的操作人。
 * 输出只有条数和项目 id，没有名称、号码、金额明细。时间由调用方给（脚本用当下，用例用固定时钟）。
 * 撤回：按名单，只撤「值仍是写入时那一格」的项目；设置仍是写入后的原文才还原；字段上没剩值才删。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync, unlinkSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { 结算开着 } from "./settle-switch";
import { 费用口径of } from "./invoiced-state";
import { 可开票金额 } from "./invoice-amount";
import { 默认算法设置, 规整算法设置, 算法设置键, 可填角色键们, 费用不可填角色, type 算法设置 } from "./fee-algo";

export const 迁出字段名 = "其他费用";
export const 标记键 = "feeOtherMigrated";
export const 迁移动作 = "other-fee-migrate";
const 事务选项 = { timeout: 15_000, maxWait: 15_000 };
type 库 = Prisma.TransactionClient;
export type 操作人 = { id: string; name: string };

export type 数结果 = {
  项目数: number;
  币种分布: Record<string, number>;
  /** 其中已软删的项目数（也一并迁，值不丢） */
  已删项目数: number;
  /** 写入后可开票金额会变的项目数（只有「开票按金额」开着才会 > 0；手改过可开票金额的项目不受影响） */
  可开票会变项目数: number;
  项目们: { id: string; 金额: number; 币种: string }[];
  /** 之前迁过：标记里的字段 id；没迁过 = null */
  已迁字段Id: string | null;
};
type 标记 = { 批次: string; 字段Id: string; 时刻: string };

const 读标记 = async (db: 库 | typeof prisma): Promise<标记 | null> => {
  const 行 = await db.setting.findUnique({ where: { key: 标记键 } });
  if (!行) return null;
  try { const v = JSON.parse(行.value) as 标记; return v && typeof v.字段Id === "string" ? v : null; } catch { return null; }
};

export async function 数其他费用(db: 库 | typeof prisma = prisma): Promise<数结果> {
  const 标 = await 读标记(db);
  const 行们 = await db.project.findMany({
    where: { AND: [{ otherFee: { not: null } }, { otherFee: { not: 0 } }] },
    select: { id: true, otherFee: true, currency: true, contractCurrency: true, contractAmount: true, brokerFee: true, invoiceAmountOverride: true, deletedAt: true },
    orderBy: { id: "asc" },
  });
  const 已有 = 标 ? new Set((await db.entProjectFeeValue.findMany({ where: { fieldId: 标.字段Id }, select: { projectId: true } })).map((v) => v.projectId)) : new Set<string>();
  const 范围 = 行们.filter((p) => !已有.has(p.id));
  const 币种分布: Record<string, number> = {};
  const 项目们 = 范围.map((p) => { const 币 = p.contractCurrency || p.currency; 币种分布[币] = (币种分布[币] ?? 0) + 1; return { id: p.id, 金额: p.otherFee as number, 币种: 币 }; });
  // 可开票会变：只在财务管理开着时算法才生效；手改过的、合同金额没填的不受影响
  let 会变 = 0;
  if (结算开着()) {
    const 行 = await db.setting.findUnique({ where: { key: 算法设置键 } });
    let 旧: 算法设置 = 默认算法设置;
    try { if (行) 旧 = 规整算法设置(JSON.parse(行.value)); } catch { /* 坏了当默认 */ }
    const 扣 = 费用口径of();
    const 旧算法 = 行 ? { 模式: 旧.模式, 居间费: 旧.居间费, 其他费用: 旧.其他费用, 字段Ids: new Set<string>() } : undefined;
    const 新算法 = { 模式: 旧.模式, 居间费: 旧.居间费, 其他费用: false, 字段Ids: new Set(["新"]) };
    for (const p of 范围) {
      if (p.invoiceAmountOverride != null || p.contractAmount == null) continue;
      const 底 = { contractAmount: p.contractAmount, brokerFee: p.brokerFee, otherFee: p.otherFee, invoiceAmountOverride: null, contractCurrency: p.contractCurrency, currency: p.currency };
      const 前 = 可开票金额(底, 扣, 旧算法).值;
      const 后 = 可开票金额({ ...底, 自定义费用: [{ 字段Id: "新", 金额: p.otherFee, 币种: p.contractCurrency || p.currency }] }, 扣, 新算法).值;
      if (前 !== 后) 会变 += 1;
    }
  }
  return { 项目数: 项目们.length, 币种分布, 已删项目数: 范围.filter((p) => p.deletedAt).length, 可开票会变项目数: 会变, 项目们, 已迁字段Id: 标?.字段Id ?? null };
}

export type 迁移选项 = {
  现在: Date;
  apply?: boolean;
  期望项目数?: number;
  期望可开票会变?: number;
  名单路径?: string;
  批次?: string;
  依据?: string;
  操作人: 操作人;
  可填角色: readonly string[];
};
export type 名单文件 = {
  批次: string; 依据: string | null; 写于: string; 字段Id: string; 创建了字段: boolean; 可填角色: string[];
  旧设置原文: string | null; 新设置原文: string; 项目们: { id: string; 金额: number; 币种: string }[];
};
export type 迁移结果 =
  | { 状态: "只数"; 数: 数结果 }
  | { 状态: "停"; 原因: string[]; 数: 数结果 }
  | { 状态: "已写"; 数: 数结果; 写了: number; 名单路径: string | null };

function 落名单(路径: string, 内容: 名单文件) {
  mkdirSync(path.dirname(路径), { recursive: true });
  writeFileSync(路径, JSON.stringify(内容), { mode: 0o600, flag: "wx" });
  chmodSync(路径, 0o600);
}

export async function 迁其他费用(o: 迁移选项): Promise<迁移结果> {
  const 数 = await 数其他费用();
  if (!o.apply) return { 状态: "只数", 数 };
  const 原因: string[] = [];
  if (o.期望项目数 === undefined) 原因.push("没给期望项目数");
  else if (o.期望项目数 !== 数.项目数) 原因.push(`期望项目数 ${o.期望项目数} 和实际 ${数.项目数} 对不上`);
  if (数.可开票会变项目数 > 0 && o.期望可开票会变 === undefined) 原因.push(`写入后有 ${数.可开票会变项目数} 个项目的可开票金额会变，要带期望可开票会变`);
  else if (o.期望可开票会变 !== undefined && o.期望可开票会变 !== 数.可开票会变项目数) 原因.push(`期望可开票会变 ${o.期望可开票会变} 和实际 ${数.可开票会变项目数} 对不上`);
  if (数.项目数 > 0) {
    if (!o.名单路径) 原因.push("没给名单文件路径");
    else if (existsSync(o.名单路径)) 原因.push("名单文件已存在（不覆盖，换路径）");
    if (!o.可填角色.length) 原因.push("可填角色必选至少一个");
    else if (o.可填角色.some((k) => !可填角色键们.includes(k) || 费用不可填角色.includes(k))) 原因.push("可填角色里有认不出或只读的角色（管理员、销售教练不能填费用）");
  }
  if (!(await prisma.user.findUnique({ where: { id: o.操作人.id }, select: { id: true } }))) 原因.push("操作人不在库里");
  if (原因.length) return { 状态: "停", 原因, 数 };
  if (数.项目数 === 0) return { 状态: "已写", 数, 写了: 0, 名单路径: null };

  const 批次 = o.批次 ?? `T-0499-${o.现在.getTime().toString(36)}`;
  const 字段Id = 数.已迁字段Id ?? `feeother_${randomBytes(8).toString("hex")}`;
  const 创建 = 数.已迁字段Id === null;
  const 行 = await prisma.setting.findUnique({ where: { key: 算法设置键 } });
  const 旧原文 = 行?.value ?? null;
  let 旧: 算法设置 = 默认算法设置;
  try { if (行) 旧 = 规整算法设置(JSON.parse(行.value)); } catch { /* 坏了当默认 */ }
  const 新设置: 算法设置 = { ...旧, 其他费用: false, 勾的字段: [...new Set([...旧.勾的字段, 字段Id])] };
  const 新原文 = JSON.stringify(新设置);
  if (创建 && (await prisma.entCustomFeeField.count({ where: { name: 迁出字段名 } }))) return { 状态: "停", 原因: [`库里已有名叫「${迁出字段名}」的自定义费用字段，先弄清它是谁建的再迁`], 数 };
  if (!创建 && !(await prisma.entCustomFeeField.findUnique({ where: { id: 字段Id } }))) return { 状态: "停", 原因: ["标记里的字段已不在库里，不自动重建，先查"], 数 };
  const 路径 = o.名单路径!;
  落名单(路径, { 批次, 依据: o.依据 ?? null, 写于: o.现在.toISOString(), 字段Id, 创建了字段: 创建, 可填角色: [...o.可填角色], 旧设置原文: 旧原文, 新设置原文: 新原文, 项目们: 数.项目们 });
  try {
    await prisma.$transaction(async (tx) => {
      if (创建) {
        const 序 = (await tx.entCustomFeeField.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0;
        await tx.entCustomFeeField.create({ data: { id: 字段Id, name: 迁出字段名, sortOrder: 序 + 1, enabled: true, fillRoles: JSON.stringify(o.可填角色), viewRoles: null } });
      }
      for (const p of 数.项目们) {
        await tx.entProjectFeeValue.create({ data: { fieldId: 字段Id, projectId: p.id, amount: p.金额, currency: p.币种, updatedById: o.操作人.id } });
        await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Project", entityId: p.id, at: o.现在, summary: `[批次 ${批次}] 其他费用迁入自定义费用字段「${迁出字段名}」，金额原样`, detail: JSON.stringify({ 批次, 字段Id, 金额: p.金额, 币种: p.币种, 依据: o.依据 ?? null }) } });
      }
      await tx.setting.upsert({ where: { key: 算法设置键 }, update: { value: 新原文 }, create: { key: 算法设置键, value: 新原文 } });
      await tx.setting.upsert({ where: { key: 标记键 }, update: { value: JSON.stringify({ 批次, 字段Id, 时刻: o.现在.toISOString() }) }, create: { key: 标记键, value: JSON.stringify({ 批次, 字段Id, 时刻: o.现在.toISOString() }) } });
      await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Setting", entityId: 算法设置键, at: o.现在, summary: `[批次 ${批次}] 可开票算法：取消系统字段「其他费用」，勾上自定义费用字段「${迁出字段名}」（迁入 ${数.项目数} 个项目）`, detail: JSON.stringify({ 批次, 改前: 旧原文, 改后: 新原文, 项目数: 数.项目数 }) } });
      // 回读：值条数、金额逐个对
      const 值 = await tx.entProjectFeeValue.findMany({ where: { fieldId: 字段Id, projectId: { in: 数.项目们.map((p) => p.id) } } });
      const 不符 = 数.项目们.filter((p) => { const v = 值.find((x) => x.projectId === p.id); return !v || v.amount !== p.金额 || v.currency !== p.币种; }).map((p) => p.id);
      if (不符.length) throw new Error(`回读不符：${不符.join("、")}`);
    }, 事务选项);
  } catch (e) {
    try { unlinkSync(路径); } catch { /* 名单没落成也行 */ }
    return { 状态: "停", 原因: [`事务回滚，什么都没写：${e instanceof Error ? e.message : String(e)}`], 数 };
  }
  invalidateSettingsCache();
  return { 状态: "已写", 数, 写了: 数.项目数, 名单路径: 路径 };
}

export type 撤回选项 = { 名单路径: string; 期望行数?: number; apply?: boolean; 现在: Date; 操作人: 操作人 };
export type 撤回结果 =
  | { 状态: "只数"; 行数: number }
  | { 状态: "停"; 原因: string[] }
  | { 状态: "已撤"; 撤了: number; 跳过: { 值被改过: string[]; 已无值: string[] }; 设置已变没动: boolean; 字段已删: boolean };

export async function 撤回其他费用迁移(o: 撤回选项): Promise<撤回结果> {
  if (!existsSync(o.名单路径)) return { 状态: "停", 原因: ["名单文件不存在"] };
  let 单: 名单文件;
  try { 单 = JSON.parse(readFileSync(o.名单路径, "utf8")) as 名单文件; } catch { return { 状态: "停", 原因: ["名单文件读不懂"] }; }
  if (!Array.isArray(单.项目们) || typeof 单.字段Id !== "string") return { 状态: "停", 原因: ["名单文件格式不对"] };
  if (o.期望行数 === undefined || o.期望行数 !== 单.项目们.length) return { 状态: "停", 原因: [`期望行数 ${o.期望行数 ?? "没给"} 和名单 ${单.项目们.length} 对不上`] };
  if (!o.apply) return { 状态: "只数", 行数: 单.项目们.length };
  const 结果 = await prisma.$transaction(async (tx) => {
    const 值被改过: string[] = [], 已无值: string[] = [];
    let 撤了 = 0;
    for (const p of 单.项目们) {
      const v = await tx.entProjectFeeValue.findUnique({ where: { fieldId_projectId: { fieldId: 单.字段Id, projectId: p.id } } });
      if (!v) { 已无值.push(p.id); continue; }
      if (v.amount !== p.金额 || v.currency !== p.币种) { 值被改过.push(p.id); continue; }
      await tx.entProjectFeeValue.delete({ where: { id: v.id } });
      await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Project", entityId: p.id, at: o.现在, summary: `[批次 ${单.批次}] 撤回：其他费用迁入的自定义字段值已删（Project.otherFee 列没动过）`, detail: JSON.stringify({ 批次: 单.批次, 撤回: true }) } });
      撤了 += 1;
    }
    const 剩 = await tx.entProjectFeeValue.count({ where: { fieldId: 单.字段Id } });
    let 字段已删 = false;
    if (单.创建了字段 && 剩 === 0 && (await tx.entCustomFeeField.count({ where: { id: 单.字段Id } }))) { await tx.entCustomFeeField.delete({ where: { id: 单.字段Id } }); 字段已删 = true; }
    const 现设 = await tx.setting.findUnique({ where: { key: 算法设置键 } });
    let 设置已变没动 = false;
    if ((现设?.value ?? null) === 单.新设置原文) {
      if (单.旧设置原文 === null) await tx.setting.delete({ where: { key: 算法设置键 } });
      else await tx.setting.update({ where: { key: 算法设置键 }, data: { value: 单.旧设置原文 } });
    } else 设置已变没动 = true;
    if (字段已删) await tx.setting.deleteMany({ where: { key: 标记键 } });
    await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Setting", entityId: 算法设置键, at: o.现在, summary: `[批次 ${单.批次}] 撤回其他费用迁移：撤 ${撤了} 个项目的值，跳过 ${值被改过.length + 已无值.length} 个${设置已变没动 ? "；算法设置在迁后被改过，没动" : ""}`, detail: JSON.stringify({ 批次: 单.批次, 撤了, 值被改过, 已无值, 设置已变没动, 字段已删 }) } });
    return { 撤了, 值被改过, 已无值, 设置已变没动, 字段已删 };
  }, 事务选项);
  invalidateSettingsCache();
  return { 状态: "已撤", 撤了: 结果.撤了, 跳过: { 值被改过: 结果.值被改过, 已无值: 结果.已无值 }, 设置已变没动: 结果.设置已变没动, 字段已删: 结果.字段已删 };
}
