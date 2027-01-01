/**
 * 12-22 第 2 阶段 B 段 · 异议未裁定时的拦截（判定页 #20）：这条客户 / 项目上有异议在「待裁定」（「待手工退回」不拦：它等系统管理员去改负责人手工退回，拦了就死锁，12-22 审查 M1），
 * 不能再转（改负责人、批量转让、项目转让）、不能申请合并（客户合并、项目合并）。
 * 单独一个小文件、只引 Prisma 类型：转让、合并、改项目几处都要问这里，不能把裁定本身那一串依赖带进去（会成环）。
 *   - 客户异议（kind = 客户）：挡这位客户转让 / 合并，也挡它名下归接手人的项目（连客户带当次随转的项目一起退，这些项目不能先被动走）
 *   - 项目异议（kind = 项目）：挡这个项目转让 / 合并；客户本身不挡（别的项目照常能转），但整客户转让会带走这个项目（项目在接手人手里 = 客户负责人的项目），所以客户转让也挡
 * 不是企业版一律不拦。
 */
import type { EntTransferObjection, Prisma } from "@/generated/prisma";
import { 分错线拦话 } from "@/lib/biz-core/line-fix-core";
import { 有规矩 } from "@/lib/house-rules";
import { 合并异议类, 未落地状态们, 未裁定拦话, 异议待手工退回, 异议已退回 } from "@/lib/biz-core/objection-core";
import { 读组织, type 组织 } from "@/lib/biz-core/org";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 分段查, 分片 } from "@/lib/sql-chunk";

type 读 = Pick<Prisma.TransactionClient, "entTransferObjection" | "entLineFix">;

/** 报了分错业务线、还在等市场管理确认的（T-0435）：和待裁定的异议一样拦换人、合并、放回，超时也停着。处理中（正由系统改派）也算，同意那一次自己带放行 */
const 没办完的线 = () => ({ OR: [{ status: "待确认" }, { status: "处理中" }] });
/** 这几位里有没有报了分错业务线还没办完的；有 → 拦话。放回公海、分配、自动收回各处问这里（转让、合并走下面两道，一并带上） */
export async function 等确认的分错线(db: Pick<Prisma.TransactionClient, "entLineFix">, customerIds: readonly string[]): Promise<string | null> {
  if (!有规矩("教练")) return null;
  for (const 段 of 分片([...new Set(customerIds)])) if (await db.entLineFix.findFirst({ where: { ...没办完的线(), customerId: { in: 段 } }, select: { id: true } })) return 分错线拦话;
  return null;
}

/** 这几位客户里有没有挂着没裁定的异议（客户或其名下项目的都算）；有 → 拦话，没有 null */
/** 「待裁定」那几个状态的 OR 条件（状态数组很短，不走 in:，也不占 in 的基线） */
const 未落地条件 = () => ({ OR: 未落地状态们.map((status) => ({ status })) });

export async function 客户有未裁定异议(db: 读, customerIds: readonly string[], 动作: "再转" | "合并" = "再转"): Promise<string | null> {
  if (!有规矩("教练") || !customerIds.length) return null;
  // 逐段 findFirst，命中就停（不用把后面几段也查完）
  for (const 段 of 分片([...new Set(customerIds)])) {
    const 行 = await db.entTransferObjection.findFirst({ where: { customerId: { in: 段 }, AND: [未落地条件()] }, select: { kind: true } });
    if (行) return 未裁定拦话(动作, 行.kind);
  }
  return 等确认的分错线(db, customerIds);
}

export type 待裁定行 = { projectId: string | null; kind: string; customerId: string; toOwnerId: string; createdAt: Date; submittedAt?: Date | null };

/** 一次读全部「待裁定」的异议行（超时转扫描开头读一遍、内存匹配，不用每个项目各查一次） */
export async function 读全部待裁定行(db: 读): Promise<待裁定行[]> {
  const 异议 = await db.entTransferObjection.findMany({
    where: 未落地条件(),
    select: { projectId: true, kind: true, customerId: true, toOwnerId: true, createdAt: true, submittedAt: true },
  });
  // 分错业务线等确认的：当成「客户」那一类，负责人还是提交的那位才停他的钟
  const 线 = await db.entLineFix.findMany({ where: 没办完的线(), select: { customerId: true, byUserId: true, createdAt: true } });
  return [...异议, ...线.map((r) => ({ projectId: null, kind: "客户", customerId: r.customerId, toOwnerId: r.byUserId, createdAt: r.createdAt, submittedAt: r.createdAt }))];
}

/** 内存匹配：这个项目被哪几行待裁定的异议挡着（项目自己的，或所在客户的客户异议且项目就在那次转让的接手人手里） */
export function 挡着项目的异议(行们: readonly 待裁定行[], p: { id: string; customerId: string; ownerId: string }): 待裁定行[] {
  // 只有客户异议按「客户 + 接手人」匹配；项目异议、项目合并异议都按 projectId（合并异议的 projectId = 留下项目，别的项目不受牵连）
  return 行们.filter((r) => (r.kind !== "客户" ? r.projectId === p.id : r.customerId === p.customerId && r.toOwnerId === p.ownerId));
}

/** 这几个项目有没有挂着没裁定的异议：项目自己的，或所在客户的客户异议且项目就在那次转让的接手人手里 */
export async function 项目有未裁定异议(db: 读, 项目们: readonly { id: string; customerId: string; ownerId: string }[], 动作: "再转" | "合并" = "再转"): Promise<string | null> {
  if (!有规矩("教练") || !项目们.length) return null;
  const 选 = { projectId: true, kind: true, customerId: true, toOwnerId: true, createdAt: true } as const;
  // 项目自己的 + 所在客户的客户异议，两路各分段查；同一行可能两路都命中，下面只数条数 / 找合并类，重复无碍
  const 行们 = [
    ...(await 分段查(项目们.map((p) => p.id), (段) => db.entTransferObjection.findMany({ where: { projectId: { in: 段 }, AND: [未落地条件()] }, select: 选 }))),
    ...(await 分段查([...new Set(项目们.map((p) => p.customerId))], (段) => db.entTransferObjection.findMany({ where: { kind: "客户", customerId: { in: 段 }, AND: [未落地条件()] }, select: 选 }))),
  ];
  const 挡 = 项目们.flatMap((p) => 挡着项目的异议(行们, p));
  return 挡.length ? 未裁定拦话(动作, 挡.find((r) => r.kind === 合并异议类)?.kind) : 等确认的分错线(db, 项目们.map((p) => p.customerId));
}

type 写 = Pick<Prisma.TransactionClient, "entTransferObjection">;

/**
 * 系统管理员把客户 / 项目改回给异议人后（12-22 审查 M1）：这条对象上、异议人 = 新负责人、状态「待手工退回」的异议顺带记成「已退回」，
 * 和「已手工退回」按钮同一个终态、同一种说明写法。不是系统管理员办的不记（要他自己去点「已手工退回」）。返回记成「已退回」的那几行（调用方在提交后补留痕和通知）
 */
export async function 改回异议人记已退回(
  db: 写, 操作人: { id: string; name?: string }, 新负责人: string, 对象: { customerId?: string; customerIds?: readonly string[]; projectId?: string },
  /** 批量调用时传进来，不用每位客户各读一遍组织 */
  已读org?: 组织 | null,
  /** 每写成一行就 push 进来：整批写到一半抛错时，调用方凭它拿到已经记成「已退回」的行，补留痕和通知，不丢 */
  已记?: EntTransferObjection[],
): Promise<EntTransferObjection[]> {
  if (!有规矩("教练")) return [];
  const 客户们 = [...new Set([...(对象.customerId ? [对象.customerId] : []), ...(对象.customerIds ?? [])])];
  if (!客户们.length && !对象.projectId) return [];
  const org = 已读org ?? (await 读组织());
  if (!org || !系统管理员们(org).includes(操作人.id)) return [];
  const 行们 = [
    ...(await 分段查(客户们, (段) => db.entTransferObjection.findMany({ where: { status: 异议待手工退回, objectorUserId: 新负责人, kind: "客户", customerId: { in: 段 } } }))),
    ...(对象.projectId ? await db.entTransferObjection.findMany({ where: { status: 异议待手工退回, objectorUserId: 新负责人, kind: "项目", projectId: 对象.projectId } }) : []),
  ];
  const 记了: EntTransferObjection[] = [];
  for (const 行 of 行们) {
    const judgeNote = `${行.judgeNote ?? ""}${行.judgeNote ? "；" : ""}手工退回：${操作人.name ?? "系统管理员"}已把负责人改回异议人（改负责人时自动记）`.slice(0, 600);
    const r = await db.entTransferObjection.updateMany({ where: { id: 行.id, status: 异议待手工退回 }, data: { status: 异议已退回, judgeNote } });
    if (r.count) {
      const 记 = { ...行, status: 异议已退回, judgeNote };
      记了.push(记);
      已记?.push(记);
    }
  }
  return 记了;
}

/**
 * 1215A-06c：系统管理员手工退回时，接手人（异议人）正被手拨「暂停」也放行——退回是把原负责人还回去，不是新增（否则这条异议永远退不回，死锁）。
 * 三条都满足才放行：操作人是系统管理员 + 这些对象每一个都有「待手工退回」异议 + 异议人 = 新负责人。只管手拨那一半，回收满 / 本人关了接收照旧。
 */
export async function 手工退回放行手拨(
  db: 读, 操作人id: string, 新负责人: string, 对象: { customerIds?: readonly string[]; projectId?: string; 随转?: readonly unknown[] },
): Promise<boolean> {
  if (!有规矩("教练") || !操作人id || !新负责人) return false;
  // 1215A-06d：带了「随转」项目的不放行（项目不能随客户落到暂停接收的人名下）；只退客户本身才放行
  if (对象.随转?.some((x) => typeof x === "string")) return false;
  const 客户们 = [...new Set(对象.customerIds ?? [])];
  if (!客户们.length && !对象.projectId) return false;
  const org = await 读组织();
  if (!org || !系统管理员们(org).includes(操作人id)) return false;
  if (客户们.length) {
    const 有 = new Set<string>();
    for (const 行 of await 分段查(客户们, (段) => db.entTransferObjection.findMany({ where: { status: 异议待手工退回, objectorUserId: 新负责人, kind: "客户", customerId: { in: 段 } }, select: { customerId: true } }))) if (行.customerId) 有.add(行.customerId);
    if (客户们.some((id) => !有.has(id))) return false;
  }
  if (对象.projectId) {
    const 行 = await db.entTransferObjection.findFirst({ where: { status: 异议待手工退回, objectorUserId: 新负责人, kind: "项目", projectId: 对象.projectId }, select: { id: true } });
    if (!行) return false;
  }
  return true;
}

/** 1215A-06d：因为带了「随转」才没放行的，在原来的不接收话后面补一句说清；其余原话照给 */
export async function 随转不放行补话(db: 读, 原话: string, 操作人id: string, 新负责人: string, 客户们: readonly string[], 随转: readonly unknown[] | undefined): Promise<string> {
  if (!随转?.some((x) => typeof x === "string")) return 原话;
  return (await 手工退回放行手拨(db, 操作人id, 新负责人, { customerIds: 客户们 })) ? `${原话}；随转的项目不能给暂停接收的人，请取消随转、只退客户本身` : 原话;
}
