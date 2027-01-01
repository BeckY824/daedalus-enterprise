/** 撤回 / 恢复一批时「导入之后有没有被人改过」的比对，和老批次项目会不会退回原客户（从 revert.ts 拆出） */
import type { Prisma } from "@/generated/prisma";
import { 锁定名们, 读现值, 引用键 } from "./apply";
import { 不动, 解, 一致 } from "./revert-parts";
import { 没处挂, type 值表 } from "./values";
import { 锁定类 } from "@/lib/biz-core/assign-derive";
import type { 来源, 实体 } from "./types";

type Tx = Prisma.TransactionClient;

/**
 * 撤回 / 恢复前核「导入之后有没有被人改过」：客户的分配方式现在会被系统按项目重算（1213A-B4），重算不算「有人改过」，比对时不看这一格；
 * 只有页面上人工改过（assignLock 有值）、或导入之后从公海领走（现值公海捞取，老数据可能没标记）才仍算改过。其余格照旧逐格比
 * 个人自持不算在内：重算本身会写它
 */
export async function 一致吗(tx: Tx, e: 实体, id: string, 现值: 值表, 期望: 值表): Promise<boolean> {
  if (e !== "customer" || !("assignWay" in 期望)) return 一致(现值, 期望);
  const 锁 = (await tx.customer.findUnique({ where: { id }, select: { assignLock: true } }))?.assignLock;
  const 现 = 现值.assignWay == null ? "" : String(现值.assignWay).trim();
  // 公海捞取按字典现名 + 原名认（设置里改名后新领的客户存的是新名；原名被别的项占了就不认）；字典名复用 apply.ts 按事务缓存的那份，同一事务只读一次
  const 是公海捞取 = 现 !== "" && 锁定类(现, await 锁定名们(tx)) === "公海捞取";
  if ((锁 && String(锁).trim() !== "") || 是公海捞取) return 一致(现值, 期望);
  const { assignWay: _略, ...其余 } = 期望;
  return 一致(现值, 其余);
}
export const 转不动 = (e: unknown): never => {
  throw e instanceof 没处挂 ? new 不动(e.message) : e;
};

/**
 * 老批次（T-0767 上线前）同时改过项目客户和沟通客户：撤回先退沟通、后退项目。这一批里这个项目的那一行会把它退回这位客户
 * （没被别的批次接手、导入之后没改过，同 撤一行 的判法）
 */
export async function 项目会退回(tx: Tx, 源: 来源, 批次Id: string, projectId: string, 客户: string): Promise<boolean> {
  for (const r of await tx.entImportRow.findMany({ where: { batchId: 批次Id, entity: "opportunity", targetId: projectId, kind: "update", undo: null } })) {
    const 写过 = 解<值表>(r.written, {});
    if (解<值表>(r.before, {}).customerId !== 客户 || !写过.customerId) continue;
    const ref = await tx.entExternalRef.findUnique({ where: 引用键(源, "opportunity", r.externalId) });
    if (ref && ref.batchId !== 批次Id) continue;
    const 现值 = await 读现值(tx, "opportunity", projectId);
    if (现值 && (await 一致吗(tx, "opportunity", projectId, 现值, 写过))) return true;
  }
  return false;
}
