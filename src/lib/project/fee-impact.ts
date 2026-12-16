/**
 * 改算法 / 改勾选 / 停用字段前先算：会让几个项目的可开票金额变（1217A-211 项 4、5）。
 * 只数没删的、没手改过的项目（手改值不动）；币种和合同币种不同的自定义费用本来就不减，另数一句。
 * 用的是和真算同一个 可开票金额()，旧设置 = 库里现在存的（没存过 = 默认），新设置 = 传进来的；不写库
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 费用口径of } from "./invoiced-state";
import { 可开票金额, type 可开票算法 } from "./invoice-amount";
import { 读已存算法设置, 默认算法设置, 规整算法设置, type 算法设置, type 费用库 } from "./fee-algo";

export type 影响数 = { 影响: number; 币种不同: number };

export async function 算法改动影响(新入: unknown, db: 费用库 & Pick<typeof prisma, "project"> = prisma): Promise<影响数> {
  const 新 = 规整算法设置(新入);
  const 旧 = (await 读已存算法设置(db)) ?? 默认算法设置;
  const 启用 = new Set((await db.entCustomFeeField.findMany({ where: { enabled: true }, select: { id: true } })).map((f) => f.id));
  const 转 = (s: 算法设置): 可开票算法 => ({ 模式: s.模式, 居间费: s.居间费, 其他费用: s.其他费用, 字段Ids: new Set(s.勾的字段.filter((id) => 启用.has(id))) });
  const 旧算 = 转(旧), 新算 = 转(新);
  const 扣 = 费用口径of();
  const 项目们 = await db.project.findMany({ where: { deletedAt: null, invoiceAmountOverride: null }, select: { id: true, contractAmount: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, contractCurrency: true, currency: true } });
  const 值们 = new Map<string, { 字段Id: string; 金额: number | null; 币种: string }[]>();
  if (启用.size) {
    for (const v of await 分段查([...启用], (段) => db.entProjectFeeValue.findMany({ where: { amount: { not: null }, fieldId: { in: 段 }, project: { deletedAt: null, invoiceAmountOverride: null } }, select: { projectId: true, fieldId: true, amount: true, currency: true } }))) {
      (值们.get(v.projectId) ?? 值们.set(v.projectId, []).get(v.projectId)!).push({ 字段Id: v.fieldId, 金额: v.amount, 币种: v.currency });
    }
  }
  let 影响 = 0, 币种不同 = 0;
  for (const p of 项目们) {
    const 底 = { ...p, 自定义费用: 值们.get(p.id) };
    const a = 可开票金额(底, 扣, 旧算), b = 可开票金额(底, 扣, 新算);
    if (a.值 !== b.值) 影响 += 1;
    if ((b.币种不同 ?? 0) > (a.币种不同 ?? 0)) 币种不同 += 1;
  }
  return { 影响, 币种不同 };
}

/** 停用 / 启用某字段的影响：停用 = 新设置里去掉它；启用 = 新设置里本来勾着的它又算上（旧按停用算） */
export async function 停用影响(字段id: string): Promise<影响数> {
  const 设 = (await 读已存算法设置()) ?? 默认算法设置;
  if (设.模式 !== "算法" || !设.勾的字段.includes(字段id)) return { 影响: 0, 币种不同: 0 };
  return 算法改动影响({ ...设, 勾的字段: 设.勾的字段.filter((x) => x !== 字段id) });
}

/** 只要个数（不数已删的、手改过的） */
export const 停用影响项目数 = async (字段id: string): Promise<number> => (await 停用影响(字段id)).影响;
