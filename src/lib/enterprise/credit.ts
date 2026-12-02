/**
 * 企业版点数账本（P2-L1 阶段 2，总表 8.1 / 8.3）：只有读写函数骨架，没接任何 AI 入口。
 *
 * 一条链：入账 → 冻结（调用前预扣）→ 结算（按实耗）或 退回（失败全退）。
 * 多进程安全靠条件 UPDATE：余额只在 EntCreditAccount("pool") 一行上改，
 *   - 冻结：UPDATE … SET balance = balance - n WHERE balance >= n，改到 0 行 = 余额不足；
 *   - 结算 / 退回：先 UPDATE 冻结行 WHERE status = '冻结中'，改到 1 行才继续，所以同一笔冻结只能收口一次。
 * 每个函数一个短事务，不在事务里做任何网络调用或等待。
 *
 * 规则：
 *   - 点数都是整数；冻结 / 结算的点数 < 0 或非整数（NaN 等）一律抛错，不静默取整；结算的实耗 0 允许（全额退回差额）。
 *   - 结算 > 冻结：超出部分照扣，不拦、不退单（已经发生的消耗必须入账），余额可能因此变负；结算行同时记 points（实耗）和 frozen，超额 = points - frozen。
 *   - 结算 < 冻结：差额退回余额。
 *   - 点数只记账（授权 点数只记账 = true）：冻结永不因余额不足拒绝，余额可以为负，其余记账照常。
 *   - 同一笔冻结第二次结算 / 退回、对已结算的冻结退回，返回「已处理」，不动余额。
 */
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { 授权 } from "@/lib/license";

const 池 = "pool";

type 记账选项 = { 授权?: Pick<授权, "点数只记账"> | null };

function 要整数(n: number, 名: string, 允许零: boolean) {
  if (!Number.isInteger(n) || n < 0 || (!允许零 && n === 0)) throw new Error(`${名}要${允许零 ? "非负" : "正"}整数`);
}

async function 确保账户(db: Pick<typeof prisma, "entCreditAccount">) {
  try {
    await db.entCreditAccount.create({ data: { id: 池, balance: 0 } });
  } catch (e) {
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
  }
}

export async function 余额(): Promise<number> {
  const a = await prisma.entCreditAccount.findUnique({ where: { id: 池 } });
  return a?.balance ?? 0;
}

/** 入账：月额下发、充值码、人工调整。返回入账后的余额 */
export async function 入账(参数: { 点数: number; 来源: "月额" | "充值码" | "调整"; 备注?: string; 操作人?: string }): Promise<{ 入账id: string; 余额: number }> {
  要整数(参数.点数, "入账点数", false);
  await 确保账户(prisma);
  return prisma.$transaction(async (tx) => {
    const g = await tx.entCreditGrant.create({ data: { accountId: 池, points: 参数.点数, source: 参数.来源, note: 参数.备注 ?? null, operatorId: 参数.操作人 ?? null } });
    const a = await tx.entCreditAccount.update({ where: { id: 池 }, data: { balance: { increment: 参数.点数 } } });
    return { 入账id: g.id, 余额: a.balance };
  });
}

export type 冻结结果 = { 状态: "已冻结"; 冻结id: string; 余额: number } | { 状态: "余额不足"; 需要: number; 余额: number };

/** 冻结（预扣）。余额不足返回「余额不足」、什么都不写；只记账模式不拦，余额可变负 */
export async function 冻结(参数: { 入口: string; 用户: string; 点数: number } & 记账选项): Promise<冻结结果> {
  要整数(参数.点数, "冻结点数", false);
  const 只记账 = 参数.授权?.点数只记账 === true;
  await 确保账户(prisma);
  return prisma.$transaction(async (tx) => {
    if (只记账) {
      await tx.entCreditAccount.update({ where: { id: 池 }, data: { balance: { decrement: 参数.点数 } } });
    } else {
      const r = await tx.entCreditAccount.updateMany({ where: { id: 池, balance: { gte: 参数.点数 } }, data: { balance: { decrement: 参数.点数 } } });
      if (r.count === 0) {
        const a = await tx.entCreditAccount.findUnique({ where: { id: 池 } });
        return { 状态: "余额不足" as const, 需要: 参数.点数, 余额: a?.balance ?? 0 };
      }
    }
    const h = await tx.entCreditHold.create({ data: { accountId: 池, entry: 参数.入口, userId: 参数.用户, points: 参数.点数, ledgerOnly: 只记账 } });
    const a = await tx.entCreditAccount.findUniqueOrThrow({ where: { id: 池 } });
    return { 状态: "已冻结" as const, 冻结id: h.id, 余额: a.balance };
  });
}

export type 收口结果 = { 状态: "已结算"; 实耗: number; 冻结: number; 超额: number; 余额: number } | { 状态: "已退回"; 点数: number; 余额: number } | { 状态: "已处理" | "没有这笔冻结" };

/** 结算：按实耗。实耗 > 冻结额时超出部分照扣（不拦），< 冻结额时差额退回余额 */
export async function 结算(冻结id: string, 实耗: number): Promise<Extract<收口结果, { 状态: "已结算" | "已处理" | "没有这笔冻结" }>> {
  要整数(实耗, "实耗点数", true);
  return prisma.$transaction(async (tx) => {
    const h = await tx.entCreditHold.findUnique({ where: { id: 冻结id } });
    if (!h) return { 状态: "没有这笔冻结" as const };
    const r = await tx.entCreditHold.updateMany({ where: { id: 冻结id, status: "冻结中" }, data: { status: "已结算", closedAt: new Date() } });
    if (r.count === 0) return { 状态: "已处理" as const };
    const 差 = h.points - 实耗; // 正 = 退回余额，负 = 超额补扣
    const a = 差 === 0 ? await tx.entCreditAccount.findUniqueOrThrow({ where: { id: h.accountId } }) : await tx.entCreditAccount.update({ where: { id: h.accountId }, data: { balance: { increment: 差 } } });
    await tx.entCreditSettle.create({ data: { holdId: h.id, entry: h.entry, userId: h.userId, points: 实耗, frozen: h.points } });
    return { 状态: "已结算" as const, 实耗, 冻结: h.points, 超额: Math.max(0, -差), 余额: a.balance };
  });
}

/** 退回：失败全退，冻结额原数回到余额 */
export async function 退回(冻结id: string, 原因?: string): Promise<Extract<收口结果, { 状态: "已退回" | "已处理" | "没有这笔冻结" }>> {
  return prisma.$transaction(async (tx) => {
    const h = await tx.entCreditHold.findUnique({ where: { id: 冻结id } });
    if (!h) return { 状态: "没有这笔冻结" as const };
    const r = await tx.entCreditHold.updateMany({ where: { id: 冻结id, status: "冻结中" }, data: { status: "已退回", closedAt: new Date() } });
    if (r.count === 0) return { 状态: "已处理" as const };
    const a = await tx.entCreditAccount.update({ where: { id: h.accountId }, data: { balance: { increment: h.points } } });
    await tx.entCreditRefund.create({ data: { holdId: h.id, entry: h.entry, userId: h.userId, points: h.points, reason: 原因 ?? null } });
    return { 状态: "已退回" as const, 点数: h.points, 余额: a.balance };
  });
}
