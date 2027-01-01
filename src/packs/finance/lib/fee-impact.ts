/**
 * 改算法 / 改勾选 / 停用字段前先算：会让几个项目的可开票金额变（1217A-211 项 4、5）。
 * 只数没删的、没手改过的项目（手改值不动）；币种和合同币种不同的自定义费用本来就不减，另数一句。
 * 用的是和真算同一个 可开票金额()，旧设置 = 库里现在存的（没存过 = 默认），新设置 = 传进来的；不写库
 */
import { 包库 } from "@/lib/pack-db"; import { 事务里读 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 可开票金额, type 可开票算法 } from "@/lib/project-core/invoice-amount";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 读已存算法设置, 默认算法设置, 规整算法设置, type 算法设置, type 费用库 } from "@/packs/finance/lib/fee-algo";

const prisma = 包库("财务");

export type 影响数 = { 影响: number; 币种不同: number };

/** 新另启 = 数据库里还停用着、但新设置里要当启用算的字段（再启用前问影响）；币种去掉 = 币种不同数「改前有、改后没有」的项目（停用 / 去勾时「本来就没减」那句） */
export type 影响选项 = { 新另启?: readonly string[]; 币种去掉?: boolean };

export async function 算法改动影响(新入: unknown, db: 费用库 & Pick<typeof prisma, "project" | "entProjectContract"> = prisma, 选: 影响选项 = {}): Promise<影响数> {
  const 新 = 规整算法设置(新入);
  const 旧 = (await 读已存算法设置(db)) ?? 默认算法设置;
  const 启用 = new Set((await db.entCustomFeeField.findMany({ where: { enabled: true }, select: { id: true } })).map((f) => f.id));
  const 转 = (s: 算法设置, 另启: readonly string[] = []): 可开票算法 => ({ 模式: s.模式, 居间费: s.居间费, 其他费用: s.其他费用, 字段Ids: new Set(s.勾的字段.filter((id) => 启用.has(id) || 另启.includes(id))) });
  const 旧算 = 转(旧), 新算 = 转(新, 选.新另启);
  const 扣 = 费用口径of();
  // 多合同开着时合同金额 = 合同表合计，和真算同一个入口取（238 甲 1）：影响数 = 真改完后变了的个数
  const 项目们 = await 改写合同列(await 事务里读("财务", "项目", db).project.findMany({ where: { deletedAt: null, invoiceAmountOverride: null }, select: { id: true, contractAmount: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, contractCurrency: true, currency: true } }), db);
  const 值们 = new Map<string, { 字段Id: string; 金额: number | null; 币种: string }[]>();
  const 要取值 = new Set([...启用, ...(选.新另启 ?? [])]);
  if (要取值.size) {
    for (const v of await 分段查([...要取值], (段) => db.entProjectFeeValue.findMany({ where: { amount: { not: null }, fieldId: { in: 段 }, project: { deletedAt: null, invoiceAmountOverride: null } }, select: { projectId: true, fieldId: true, amount: true, currency: true } }))) {
      (值们.get(v.projectId) ?? 值们.set(v.projectId, []).get(v.projectId)!).push({ 字段Id: v.fieldId, 金额: v.amount, 币种: v.currency });
    }
  }
  let 影响 = 0, 币种不同 = 0;
  for (const p of 项目们) {
    const 底 = { ...p, 自定义费用: 值们.get(p.id) };
    const a = 可开票金额(底, 扣, 旧算), b = 可开票金额(底, 扣, 新算);
    if (a.值 !== b.值) 影响 += 1;
      if (选.币种去掉 ? (a.币种不同 ?? 0) > (b.币种不同 ?? 0) : (b.币种不同 ?? 0) > (a.币种不同 ?? 0)) 币种不同 += 1;
  }
  return { 影响, 币种不同 };
}

/**
 * 停用 / 再启用某字段的影响（按字段现在的状态分）：
 *   现在启用着 = 要停用：新设置里去掉它，币种不同数「改前有、改后没有」的；
 *   现在停用着 = 要再启用：设置里还勾着它才有影响，旧按停用算、新按启用算（238 甲 4，和停用一样先问影响数）
 */
export async function 停用影响(字段id: string, db: 费用库 & Pick<typeof prisma, "project" | "entProjectContract"> = prisma): Promise<影响数> {
  const 设 = (await 读已存算法设置(db)) ?? 默认算法设置;
  if (设.模式 !== "算法" || !设.勾的字段.includes(字段id)) return { 影响: 0, 币种不同: 0 };
  const 字段 = await db.entCustomFeeField.findUnique({ where: { id: 字段id }, select: { enabled: true } });
  if (!字段) return { 影响: 0, 币种不同: 0 };
  if (!字段.enabled) return 算法改动影响(设, db, { 新另启: [字段id] });
  return 算法改动影响({ ...设, 勾的字段: 设.勾的字段.filter((x) => x !== 字段id) }, db, { 币种去掉: true });
}

/** 只要个数（不数已删的、手改过的） */
export const 停用影响项目数 = async (字段id: string): Promise<number> => (await 停用影响(字段id)).影响;
