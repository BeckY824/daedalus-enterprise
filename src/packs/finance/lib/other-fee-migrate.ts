/**
 * 「其他费用」标准字段 → 同名自定义金额字段（T-0499；E-1146 第 4 条、E-1147 二.4，E-1149 未反对）。脚本 scripts/ent-other-fee-migrate.ts 和用例都调这里。
 *
 * 做什么（一个事务）：
 *   ① 建「其他费用」自定义金额字段（启用；可填角色调用方给，不给 = 字段权限里「商机金额」级别为「改」的角色，规则关着 = 全部可填角色；谁能看 = 同项目金额）；
 *   ② 每个 otherFee 非 0 的项目写一格值（金额原样，币种取合同币种，没有取项目币种；Project.otherFee 列原值不改、不删）；
 *   ③ 可开票算法设置（只第一次迁）：取消系统字段「其他费用」；「开票按金额」关着时再把新字段勾上（模式保持原样，没存过设置按默认算式起）；
 *      「开票按金额」开着时其他费用本来就不扣，只写「其他费用: false」、不勾新字段（E-1147：可开票金额不变）；
 *   ④ 每个项目一条操作日志、设置一条；写一个标记（Setting feeOtherMigrated），以后重跑只补标记之后新冒出来的非 0 项目的值，不动算法设置。
 * 铁规矩（E-1147）：迁移不许改任何项目的可开票金额。空跑按新设置模拟，会变的项目数 > 0 就不写；写入时事务里按新设置再用真算法重算一遍，
 * 会变的项目数必须 0，否则整批回滚。财务管理关着时算法设置不生效，可开票金额仍按旧列算 = 数不变。
 *
 * 默认只数不写。写入要同时给：apply、期望项目数、名单文件路径（权限 600，已存在不覆盖，写在事务之前，事务失败就删掉）、可填角色、在库的操作人。
 * 输出只有条数和项目 id，没有名称、号码、金额明细。时间由调用方给（脚本用当下，用例用固定时钟）。
 * 撤回：按名单，只撤「值仍是写入时那一格」的项目；设置仍是写入后的原文才还原；字段上没剩值才删。
 */
import { 事务里读, 读人员 } from "@/lib/pack-read";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync, unlinkSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { 包库带原始, type 包库型 } from "@/lib/pack-db";
import { invalidateSettingsCache } from "@/lib/settings";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 可开票金额 } from "@/lib/project/invoice-amount";
import { 默认算法设置, 规整算法设置, 算法设置键, 可填角色键们, 费用不可填角色, 其他费用迁出标记键, 读算法包, 带自定义费用, type 算法设置 } from "@/packs/finance/lib/fee-algo";
import { 业务角色 } from "@/lib/role-policy";
import { 字段权限key, 字段级别of, 规整字段配置 } from "@/lib/enterprise/field-perm-table";
import { getSetting } from "@/lib/settings";
import { 分段查 } from "@/lib/sql-chunk";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";

const prisma = 包库带原始("财务");

export const 迁出字段名 = "其他费用";
export const 标记键 = 其他费用迁出标记键;
export const 迁移动作 = "other-fee-migrate";
const 事务选项 = { timeout: 15_000, maxWait: 15_000 };
type 库 = 包库型<"财务">;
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
  /** 写入后会不会勾上新字段：「开票按金额」开着 = 不勾（E-1147）；重跑（已迁过）= 不动设置，不算 */
  勾新字段: boolean;
  /** 重跑只补值、不动算法设置 */
  只补值: boolean;
};
type 标记 = { 批次: string; 字段Id: string; 时刻: string };

const 读标记 = async (db: 库 | typeof prisma): Promise<标记 | null> => {
  const 行 = await db.setting.findUnique({ where: { key: 标记键 } });
  if (!行) return null;
  try { const v = JSON.parse(行.value) as 标记; return v && typeof v.字段Id === "string" ? v : null; } catch { return null; }
};

/**
 * 不给 --fill-roles 时新字段的可填角色：字段权限规则开着 = 「商机金额」级别为「改」的业务角色（去管理员、销售教练）；规则关着 = 全部可填角色（含财务名单）。
 * 空跑把这份列出来，写入沿用同一份
 */
export async function 默认可填角色(): Promise<string[]> {
  const { 规则开着 } = await import("@/lib/enterprise/rules");
  if (!(await 规则开着("字段权限"))) return [...可填角色键们];
  const 配置 = 规整字段配置(await getSetting<unknown>(字段权限key));
  return 业务角色.filter((r) => !费用不可填角色.includes(r) && 字段级别of(配置, "商机金额", r) === "改");
}

/** 新算法设置：只第一次迁才改；「开票按金额」开着（其他费用本来就不扣）只取消系统字段、不勾新字段，可开票金额才不会变 */
const 勾新字段吗 = () => 费用口径of().其他费用;
const 新设置of = (旧: 算法设置, 字段Id: string): 算法设置 => ({ ...旧, 其他费用: false, 勾的字段: 勾新字段吗() ? [...new Set([...旧.勾的字段, 字段Id])] : 旧.勾的字段 });

/** 回收站里的项目也数、也迁、也撤（头注「已软删的一并迁、值不丢」）：企业版全局软删过滤会滤掉它们，所以三处都包在 看已删() 里（先例 customer-follow-feed.ts） */
export const 数其他费用 = (db: 库 | typeof prisma = prisma): Promise<数结果> => 看已删(() => 数其他费用内(db));
async function 数其他费用内(db: 库 | typeof prisma): Promise<数结果> {
  const 标 = await 读标记(db);
  const 行们 = await 事务里读("财务", "项目", db).project.findMany({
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
    const 字段Id = 标?.字段Id ?? "新";
    const 字段启用 = 标 ? !!(await db.entCustomFeeField.findFirst({ where: { id: 字段Id, enabled: true }, select: { id: true } })) : true;
    const 新设 = 标 ? 旧 : 新设置of(旧, 字段Id);
    const 旧算法 = 行 ? { 模式: 旧.模式, 居间费: 旧.居间费, 其他费用: 旧.其他费用, 字段Ids: new Set<string>() } : undefined;
    const 新算法 = { 模式: 新设.模式, 居间费: 新设.居间费, 其他费用: 新设.其他费用, 字段Ids: new Set(字段启用 && 新设.勾的字段.includes(字段Id) ? [字段Id] : []) };
    for (const p of 范围) {
      if (p.invoiceAmountOverride != null || p.contractAmount == null) continue;
      const 底 = { contractAmount: p.contractAmount, brokerFee: p.brokerFee, otherFee: p.otherFee, invoiceAmountOverride: null, contractCurrency: p.contractCurrency, currency: p.currency };
      const 前 = 可开票金额(底, 扣, 旧算法).值;
      const 后 = 可开票金额({ ...底, 自定义费用: [{ 字段Id, 金额: p.otherFee, 币种: p.contractCurrency || p.currency }] }, 扣, 新算法).值;
      if (前 !== 后) 会变 += 1;
    }
  }
  return { 项目数: 项目们.length, 币种分布, 已删项目数: 范围.filter((p) => p.deletedAt).length, 可开票会变项目数: 会变, 项目们, 已迁字段Id: 标?.字段Id ?? null, 勾新字段: !标 && 勾新字段吗(), 只补值: !!标 };
}

export type 迁移选项 = {
  现在: Date;
  apply?: boolean;
  期望项目数?: number;
  名单路径?: string;
  批次?: string;
  依据?: string;
  操作人: 操作人;
  /** 不给 = 默认可填角色()（字段权限「商机金额」为「改」的角色） */
  可填角色?: readonly string[];
};
export type 名单文件 = {
  批次: string; 依据: string | null; 写于: string; 字段Id: string; 创建了字段: boolean; 可填角色: string[];
  /** 这一批动没动算法设置（重跑只补值 = false；老名单没这个键 = 动过） */
  动了设置?: boolean;
  旧设置原文: string | null; 新设置原文: string; 项目们: { id: string; 金额: number; 币种: string }[];
};
export type 迁移结果 =
  | { 状态: "只数"; 数: 数结果 }
  | { 状态: "停"; 原因: string[]; 数: 数结果 }
  | { 状态: "已写"; 数: 数结果; 写了: number; 名单路径: string | null; 可填角色: string[] };

function 落名单(路径: string, 内容: 名单文件) {
  mkdirSync(path.dirname(路径), { recursive: true });
  writeFileSync(路径, JSON.stringify(内容), { mode: 0o600, flag: "wx" });
  chmodSync(路径, 0o600);
}

export const 迁其他费用 = (o: 迁移选项): Promise<迁移结果> => 看已删(() => 迁其他费用内(o));
async function 迁其他费用内(o: 迁移选项): Promise<迁移结果> {
  const 数 = await 数其他费用();
  if (!o.apply) return { 状态: "只数", 数 };
  const 原因: string[] = [];
  const 角色 = o.可填角色 ? [...o.可填角色] : await 默认可填角色();
  if (o.期望项目数 === undefined) 原因.push("没给期望项目数");
  else if (o.期望项目数 !== 数.项目数) 原因.push(`期望项目数 ${o.期望项目数} 和实际 ${数.项目数} 对不上`);
  if (数.可开票会变项目数 > 0) 原因.push(`写入后有 ${数.可开票会变项目数} 个项目的可开票金额会变（E-1147：迁移不许改可开票金额），不写，先报`);
  if (数.项目数 > 0) {
    if (!o.名单路径) 原因.push("没给名单文件路径");
    else if (existsSync(o.名单路径)) 原因.push("名单文件已存在（不覆盖，换路径）");
    if (!角色.length) 原因.push("可填角色必选至少一个");
    else if (角色.some((k) => !可填角色键们.includes(k) || 费用不可填角色.includes(k))) 原因.push("可填角色里有认不出或只读的角色（管理员、销售教练不能填费用）");
  }
  if (!(await 读人员("财务").user.findUnique({ where: { id: o.操作人.id }, select: { id: true } }))) 原因.push("操作人不在库里");
  if (原因.length) return { 状态: "停", 原因, 数 };
  if (数.项目数 === 0) return { 状态: "已写", 数, 写了: 0, 名单路径: null, 可填角色: 角色 };

  const 批次 = o.批次 ?? `T-0499-${o.现在.getTime().toString(36)}`;
  const 字段Id = 数.已迁字段Id ?? `feeother_${randomBytes(8).toString("hex")}`;
  const 创建 = 数.已迁字段Id === null;
  const 动设置 = 创建; // 有迁移标记 = 重跑，只补值，不动算法设置
  const 行 = await prisma.setting.findUnique({ where: { key: 算法设置键 } });
  const 旧原文 = 行?.value ?? null;
  let 旧: 算法设置 = 默认算法设置;
  try { if (行) 旧 = 规整算法设置(JSON.parse(行.value)); } catch { /* 坏了当默认 */ }
  const 新原文 = 动设置 ? JSON.stringify(新设置of(旧, 字段Id)) : (旧原文 ?? JSON.stringify(旧));
  if (创建 && (await prisma.entCustomFeeField.count({ where: { name: 迁出字段名 } }))) return { 状态: "停", 原因: [`库里已有名叫「${迁出字段名}」的自定义费用字段，先弄清它是谁建的再迁`], 数 };
  if (!创建 && !(await prisma.entCustomFeeField.findUnique({ where: { id: 字段Id } }))) return { 状态: "停", 原因: ["标记里的字段已不在库里，不自动重建，先查"], 数 };
  const 路径 = o.名单路径!;
  落名单(路径, { 批次, 依据: o.依据 ?? null, 写于: o.现在.toISOString(), 字段Id, 创建了字段: 创建, 可填角色: 角色, 动了设置: 动设置, 旧设置原文: 旧原文, 新设置原文: 新原文, 项目们: 数.项目们 });
  try {
    await prisma.$transaction(async (tx) => {
      // 可开票金额不许变（E-1147）：写之前按真算法取一份，写完再取一份比；财务管理关着时算法包是 undefined，两边都按旧列算 = 不变
      const ids = 数.项目们.map((p) => p.id);
      const 行们 = await 分段查(ids, (段) => 事务里读("财务", "项目", tx).project.findMany({ where: { id: { in: 段 } }, select: { id: true, contractAmount: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, contractCurrency: true, currency: true } }));
      const 扣 = 费用口径of();
      const 算 = async () => { const 包 = await 读算法包(ids, tx); return new Map(行们.map((r) => [r.id, 可开票金额(带自定义费用(r, 包), 扣, 包?.算法).值])); };
      const 前 = await 算();
      if (创建) {
        const 序 = (await tx.entCustomFeeField.aggregate({ _max: { sortOrder: true } }))._max.sortOrder ?? 0;
        await tx.entCustomFeeField.create({ data: { id: 字段Id, name: 迁出字段名, sortOrder: 序 + 1, enabled: true, fillRoles: JSON.stringify(角色), viewRoles: null } });
      }
      for (const p of 数.项目们) {
        await tx.entProjectFeeValue.create({ data: { fieldId: 字段Id, projectId: p.id, amount: p.金额, currency: p.币种, updatedById: o.操作人.id } });
        await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Project", entityId: p.id, at: o.现在, summary: `[批次 ${批次}] 其他费用迁入自定义费用字段「${迁出字段名}」，金额原样`, detail: JSON.stringify({ 批次, 字段Id, 金额: p.金额, 币种: p.币种, 依据: o.依据 ?? null }) } });
      }
      if (动设置) {
        await tx.setting.upsert({ where: { key: 算法设置键 }, update: { value: 新原文 }, create: { key: 算法设置键, value: 新原文 } });
        await tx.setting.upsert({ where: { key: 标记键 }, update: { value: JSON.stringify({ 批次, 字段Id, 时刻: o.现在.toISOString() }) }, create: { key: 标记键, value: JSON.stringify({ 批次, 字段Id, 时刻: o.现在.toISOString() }) } });
        await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Setting", entityId: 算法设置键, at: o.现在, summary: `[批次 ${批次}] 可开票算法：取消系统字段「其他费用」${数.勾新字段 ? `，勾上自定义费用字段「${迁出字段名}」` : "，没勾新字段（E-1147：开票按金额开着，其他费用本来就不扣）"}（迁入 ${数.项目数} 个项目）`, detail: JSON.stringify({ 批次, 改前: 旧原文, 改后: 新原文, 项目数: 数.项目数 }) } });
      }
      // 回读：值条数、金额逐个对
      const 值 = await tx.entProjectFeeValue.findMany({ where: { fieldId: 字段Id } });
      const 不符 = 数.项目们.filter((p) => { const v = 值.find((x) => x.projectId === p.id); return !v || v.amount !== p.金额 || v.currency !== p.币种; }).map((p) => p.id);
      if (不符.length) throw new Error(`回读不符：${不符.join("、")}`);
      // 按新设置用真算法重算：可开票金额变了的项目数必须 0，否则抛出去整批回滚
      const 后 = await 算();
      const 变 = ids.filter((id) => { const x = 前.get(id), y = 后.get(id); return x == null || y == null ? x !== y : Math.abs(x - y) > 0.001; });
      if (变.length) throw new Error(`可开票金额会变的项目 ${变.length} 个（${变.join("、")}），E-1147 要求 0`);
    }, 事务选项);
  } catch (e) {
    try { unlinkSync(路径); } catch { /* 名单没落成也行 */ }
    return { 状态: "停", 原因: [`事务回滚，什么都没写：${e instanceof Error ? e.message : String(e)}`], 数 };
  }
  invalidateSettingsCache();
  return { 状态: "已写", 数, 写了: 数.项目数, 名单路径: 路径, 可填角色: 角色 };
}

export type 撤回选项 = { 名单路径: string; 期望行数?: number; apply?: boolean; 现在: Date; 操作人: 操作人 };
export type 撤回结果 =
  | { 状态: "只数"; 行数: number }
  | { 状态: "停"; 原因: string[] }
  | { 状态: "已撤"; 撤了: number; 跳过: { 值被改过: string[]; 已无值: string[] }; 设置已变没动: boolean; 字段已删: boolean };

export const 撤回其他费用迁移 = (o: 撤回选项): Promise<撤回结果> => 看已删(() => 撤回其他费用迁移内(o));
async function 撤回其他费用迁移内(o: 撤回选项): Promise<撤回结果> {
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
    let 设置已还原 = false;
    if (单.动了设置 === false) {
      // 重跑那一批没动过设置：撤回也不动设置和标记（字段是第一批建的）
    } else if ((现设?.value ?? null) === 单.新设置原文) {
      if (单.旧设置原文 === null) await tx.setting.delete({ where: { key: 算法设置键 } });
      else await tx.setting.update({ where: { key: 算法设置键 }, data: { value: 单.旧设置原文 } });
      设置已还原 = true;
    } else 设置已变没动 = true;
    // 标记 = 「已迁出」的唯一依据：字段删了、或算法设置还原回迁前，都要一起去掉，不然页面不摆标准字段、算法却又扣它
    if (字段已删 || 设置已还原) await tx.setting.deleteMany({ where: { key: 标记键 } });
    await tx.auditLog.create({ data: { userId: o.操作人.id, userName: o.操作人.name, action: 迁移动作, entity: "Setting", entityId: 算法设置键, at: o.现在, summary: `[批次 ${单.批次}] 撤回其他费用迁移：撤 ${撤了} 个项目的值，跳过 ${值被改过.length + 已无值.length} 个${设置已变没动 ? "；算法设置在迁后被改过，没动" : ""}`, detail: JSON.stringify({ 批次: 单.批次, 撤了, 值被改过, 已无值, 设置已变没动, 字段已删 }) } });
    return { 撤了, 值被改过, 已无值, 设置已变没动, 字段已删 };
  }, 事务选项);
  invalidateSettingsCache();
  return { 状态: "已撤", 撤了: 结果.撤了, 跳过: { 值被改过: 结果.值被改过, 已无值: 结果.已无值 }, 设置已变没动: 结果.设置已变没动, 字段已删: 结果.字段已删 };
}
