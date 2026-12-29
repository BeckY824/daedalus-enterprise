/** 导入换负责人的两道拦（从 apply.ts 搬出）：转让异议待裁定、现负责人的移交没了结。再导入、定冲突、恢复共用 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 客户有未裁定异议, 项目有未裁定异议 } from "../enterprise/objection-guard";
import { 名下挂着移交 } from "../enterprise/transfer-recheck";
import { 是项目 } from "./project-target";
import type { 实体 } from "./types";
import type { 标量, 值表 } from "./values";

type Tx = Prisma.TransactionClient;
const 串 = (v: 标量): string | null => (v === null ? null : String(v));

/**
 * 12-22 审查 M5：导入要给客户 / 项目换负责人（项目还有所属客户）时，碰上这条有转让异议在「待裁定」就拦（口径 A7）：
 * 命中的行整行跳过、不写，原因进这一批「没写进去的」明细；返回拦话，没命中 / 没换负责人 / 不是企业版 = null。
 * 只看改动里真变了的负责人格；同一客户别的格不动的行不受影响
 */
export async function 负责人被异议拦(tx: Tx, e: 实体, id: string, 改动: 值表, 现值: 值表 | null): Promise<string | null> {
  if (!有规矩("导入")) return null;
  const 变 = (k: string) => k in 改动 && 串(改动[k] ?? null) !== 串(现值?.[k] ?? null);
  if (e === "customer") return 变("salesOwnerId") ? 客户有未裁定异议(tx, [id]) : null;
  if (e !== "opportunity" || !(变("ownerId") || 变("customerId")) || !(await 是项目(tx, id))) return null;
  const p = await tx.project.findUnique({ where: { id }, select: { id: true, customerId: true, ownerId: true } });
  return p ? 项目有未裁定异议(tx, [p]) : null;
}

/**
 * 改动里要换负责人，而现负责人自己发起的客户移交还没了结（T-0926）：回不能写的那一格，没碰上 = null。
 * 客户：换了的话客户归了新人、那笔移交还挂着，谁也确认不了。
 * 项目：和所属客户同一个负责人的跟着客户走，也不换，不然客户没换、项目换了，拆成两个人；本来就归别人的不拦
 */
export async function 换负责人碰上移交(tx: Tx, e: 实体, id: string, 改动: 值表, 现值: 值表 | null): Promise<"salesOwnerId" | "ownerId" | null> {
  if (!有规矩("导入") || (e !== "customer" && e !== "opportunity")) return null;
  const 键 = e === "customer" ? "salesOwnerId" : "ownerId";
  const 现 = 串(现值?.[键] ?? null);
  if (!现 || !(键 in 改动) || 串(改动[键] ?? null) === 现) return null;
  let 客户id = id;
  if (e === "opportunity") {
    if (!(await 是项目(tx, id))) return null;
    const p = await tx.project.findUnique({ where: { id }, select: { customerId: true, customer: { select: { salesOwnerId: true } } } });
    if (!p?.customerId || p.customer?.salesOwnerId !== 现) return null;
    客户id = p.customerId;
  }
  return (await 名下挂着移交(tx, [客户id], 现)) > 0 ? 键 : null;
}
