/**
 * 企业版点数账本（P2-L1 阶段 2，总表 8.1 / 8.3）：只有读写函数骨架，没接任何 AI 入口。
 *
 * 一条链：入账 → 冻结（调用前预扣）→ 结算（按实耗）或 退回（失败全退）。
 * 多进程安全靠条件 UPDATE：余额只在 EntCreditAccount("pool") 一行上改，
 *   - 冻结：UPDATE … SET balance = balance - n WHERE balance >= n，改到 0 行 = 余额不足；
 *   - 结算 / 退回：先 UPDATE 冻结行 WHERE status = '冻结中'，改到 1 行才继续，所以同一笔冻结只能收口一次。
 * 每个函数一个短事务，不在事务里做任何网络调用或等待。事务一律走 lib/check-then-write 的 查完再写：
 *   写锁超时 / 撞别的进程的写入会重来，几轮都不行抛 库忙错误（「系统正忙，请稍后再试」），不把 Prisma 原始错误甩给调用方。
 *
 * 规则：
 *   - 点数都是安全整数、单笔不超过 100 万；冻结 / 结算的点数 < 0、非整数（NaN 等）、超上限一律抛错，不静默取整；结算的实耗 0 允许（全额退回差额）。
 *   - 结算 > 冻结：超出部分照扣，不拦、不退单（已经发生的消耗必须入账），余额可能因此变负；结算行同时记 points（实耗）和 frozen，超额 = points - frozen。
 *   - 结算 < 冻结：差额退回余额。
 *   - 点数只记账（授权 点数只记账 = true）：冻结永不因余额不足拒绝，余额可以为负，其余记账照常。
 *   - 冻结可带「请求号」（幂等键）：同一个请求号再冻结，返回原来那笔，不冻第二笔。
 *   - 超时退回：创建早于某时刻、还「冻结中」的冻结一律退回（原因「超时」）。没挂定时任务，只有函数。AI 调用超时整笔退回写「AI超时」，不写这个词。
 *   - 同一笔冻结第二次结算 / 退回、对已结算的冻结退回，返回「已处理」，不动余额。
 *   - 透支清零（E-771 第 3 条）：「只记账」切回正常扣点之前，把负余额补到 0（入账一笔来源「透支清零」，金额 = 负数绝对值），透支不收费、从 0 开始扣。
 *     换授权文件触发，代码里没有「切换」动作，所以是手工动作（scripts/credit-zero-out.mjs 调同一套规则），请求号放进入账行的 id 防重复。
 *     8.3 补强（移植自旧分支 feat/ent-credit-neg-zero）：事务里读余额 + 有冻结中不清、备注带原值、审计同事务、可按请求号撤回；脚本写前备份、--expect 校验。
 */
import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import type { 授权 } from "@/lib/license";

const 池 = "pool";

/** 单笔点数上限（入账 / 冻结 / 结算实耗都认） */
export const 单笔上限 = 1_000_000;
const 入账来源 = ["月额", "充值码", "调整"] as const;
export type 入账来源类型 = (typeof 入账来源)[number];

type 记账选项 = { 授权?: Pick<授权, "点数只记账"> | null };
type Tx = Prisma.TransactionClient;

function 要整数(n: number, 名: string, 允许零: boolean) {
  if (!Number.isSafeInteger(n) || n < 0 || (!允许零 && n === 0)) throw new Error(`${名}要${允许零 ? "非负" : "正"}整数`);
  if (n > 单笔上限) throw new Error(`${名}单笔不能超过 ${单笔上限}`);
}

/** 账户行不存在就建（在调用方的事务里，写锁已拿到，不会两边同时建） */
async function 确保账户(tx: Tx) {
  await tx.entCreditAccount.upsert({ where: { id: 池 }, create: { id: 池, balance: 0 }, update: {} });
}

export async function 余额(): Promise<number> {
  const a = await prisma.entCreditAccount.findUnique({ where: { id: 池 } });
  return a?.balance ?? 0;
}

type 入账参数 = { 点数: number; 来源: 入账来源类型; 备注?: string; 操作人?: string };

function 校验入账(参数: 入账参数) {
  要整数(参数.点数, "入账点数", false);
  if (!(入账来源 as readonly string[]).includes(参数.来源)) throw new Error(`入账来源只认 ${入账来源.join(" / ")}`);
}

/** 入账的事务内部：调用方已经在一个 查完再写 事务里（兑换充值码要和改码状态同事务） */
async function 入账于(tx: Tx, 参数: 入账参数): Promise<{ 入账id: string; 余额: number }> {
  校验入账(参数);
  await 确保账户(tx);
  const g = await tx.entCreditGrant.create({ data: { accountId: 池, points: 参数.点数, source: 参数.来源, note: 参数.备注 ?? null, operatorId: 参数.操作人 ?? null } });
  const a = await tx.entCreditAccount.update({ where: { id: 池 }, data: { balance: { increment: 参数.点数 } } });
  return { 入账id: g.id, 余额: a.balance };
}

/** 入账：月额下发、充值码、人工调整。返回入账后的余额 */
export async function 入账(参数: 入账参数): Promise<{ 入账id: string; 余额: number }> {
  return 查完再写((tx) => 入账于(tx, 参数));
}

/**
 * 充值码的哈希：码去掉空格、横线、转大写后取 sha256 十六进制。库里只存这个，不存明文。
 * scripts/credit-code-issue.mjs 里是同一个写法（tests/ent-credit-code.test.ts 钉着两边一致）
 */
export function 码哈希(码: string): string {
  return createHash("sha256").update(码.replace(/[\s-]/g, "").toUpperCase()).digest("hex");
}

export type 兑换结果 = { 状态: "已兑换"; 点数: number; 余额: number } | { 状态: "码不存在" | "已用" | "已过期" | "已作废" };

/**
 * 兑换充值码：条件 UPDATE（WHERE status = '未用'）保证同一个码只成功一次；
 * 改码状态和入账（来源「充值码」）在同一个事务里，要么都成、要么都不成。
 * 失败不写任何东西。先看状态再看有效期：已用 / 已作废的码，过期了也报原来的状态。
 */
export async function 兑换充值码(码: string, 用户: string): Promise<兑换结果> {
  if (typeof 码 !== "string" || !码.trim()) return { 状态: "码不存在" };
  if (!用户) throw new Error("兑换要有用户");
  const 哈希 = 码哈希(码);
  return 查完再写(async (tx) => {
    const c = await tx.entCreditCode.findUnique({ where: { codeHash: 哈希 } });
    if (!c) return { 状态: "码不存在" as const };
    if (c.status === "作废") return { 状态: "已作废" as const };
    if (c.status !== "未用") return { 状态: "已用" as const };
    const 现在 = new Date();
    if (c.expiresAt.getTime() < 现在.getTime()) return { 状态: "已过期" as const };
    const r = await tx.entCreditCode.updateMany({ where: { id: c.id, status: "未用" }, data: { status: "已用", usedBy: 用户, usedAt: 现在 } });
    if (r.count === 0) return { 状态: "已用" as const };
    const g = await 入账于(tx, { 点数: c.points, 来源: "充值码", 备注: `充值码 ${c.id}`, 操作人: 用户 });
    return { 状态: "已兑换" as const, 点数: c.points, 余额: g.余额 };
  });
}

export type 冻结结果 =
  | { 状态: "已冻结"; 冻结id: string; 余额: number; 重复?: true }
  | { 状态: "余额不足"; 需要: number; 余额: number }
  /** 同一请求号的原冻结已结算 / 已退回：调用方不能再放行（再放行 = 免费用一次） */
  | { 状态: "请求号已收口"; 冻结id: string }
  /** 同一请求号但用户、入口或点数和原冻结不一致 */
  | { 状态: "请求号冲突"; 冻结id: string };

/**
 * 冻结（预扣）。余额不足返回「余额不足」、什么都不写；只记账模式不拦，余额可变负。
 * 请求号（可选，幂等键）：同一个请求号已冻结过且原笔还在「冻结中」，返回原来那笔（带 重复: true），不再冻第二笔、不动余额；
 * 原笔已结算 / 已退回返回「请求号已收口」，用户 / 入口 / 点数对不上返回「请求号冲突」，两者都不动余额、调用方不得放行
 */
export async function 冻结(参数: { 入口: string; 用户: string; 点数: number; 请求号?: string } & 记账选项): Promise<冻结结果> {
  要整数(参数.点数, "冻结点数", false);
  if (参数.请求号 !== undefined && !参数.请求号) throw new Error("请求号不能是空串");
  const 只记账 = 参数.授权?.点数只记账 === true;
  return 查完再写(async (tx) => {
    await 确保账户(tx);
    if (参数.请求号) {
      const 旧 = await tx.entCreditHold.findUnique({ where: { requestKey: 参数.请求号 } });
      if (旧) {
        if (旧.userId !== 参数.用户 || 旧.entry !== 参数.入口 || 旧.points !== 参数.点数) return { 状态: "请求号冲突" as const, 冻结id: 旧.id };
        if (旧.status !== "冻结中") return { 状态: "请求号已收口" as const, 冻结id: 旧.id };
        const a = await tx.entCreditAccount.findUniqueOrThrow({ where: { id: 池 } });
        return { 状态: "已冻结" as const, 冻结id: 旧.id, 余额: a.balance, 重复: true as const };
      }
    }
    if (只记账) {
      await tx.entCreditAccount.update({ where: { id: 池 }, data: { balance: { decrement: 参数.点数 } } });
    } else {
      // 冻结时余额不足拦不拦，由签发授权的「点数只记账」决定；当前口径签发一律只记账，所以这个拦截分支现状走不到
      const r = await tx.entCreditAccount.updateMany({ where: { id: 池, balance: { gte: 参数.点数 } }, data: { balance: { decrement: 参数.点数 } } });
      if (r.count === 0) {
        const a = await tx.entCreditAccount.findUnique({ where: { id: 池 } });
        return { 状态: "余额不足" as const, 需要: 参数.点数, 余额: a?.balance ?? 0 };
      }
    }
    const h = await tx.entCreditHold.create({ data: { accountId: 池, entry: 参数.入口, userId: 参数.用户, points: 参数.点数, ledgerOnly: 只记账, requestKey: 参数.请求号 ?? null } });
    const a = await tx.entCreditAccount.findUniqueOrThrow({ where: { id: 池 } });
    return { 状态: "已冻结" as const, 冻结id: h.id, 余额: a.balance };
  });
}

export type 收口结果 = { 状态: "已结算"; 实耗: number; 冻结: number; 超额: number; 余额: number } | { 状态: "已退回"; 点数: number; 余额: number } | { 状态: "已处理" | "没有这笔冻结" };

/**
 * 结算：按实耗。实耗 > 冻结额时超出部分照扣（不拦），< 冻结额时差额退回余额。
 *
 * 待 Even 定：冻结已被「超时退回」收口之后，AI 才真的返回、迟到的结算拿到「已处理」——这次消耗目前**不记账**。
 * 另一种口径是超时退回后迟到结算仍补记一笔（超额部分照扣）；没定之前按「已处理」返回。
 */
export async function 结算(冻结id: string, 实耗: number, 用量?: { 输入token?: number | null; 输出token?: number | null; token?: number | null; 模型?: string | null }): Promise<Extract<收口结果, { 状态: "已结算" | "已处理" | "没有这笔冻结" }>> {
  要整数(实耗, "实耗点数", true);
  return 查完再写(async (tx) => {
    const h = await tx.entCreditHold.findUnique({ where: { id: 冻结id } });
    if (!h) return { 状态: "没有这笔冻结" as const };
    const r = await tx.entCreditHold.updateMany({ where: { id: 冻结id, status: "冻结中" }, data: { status: "已结算", closedAt: new Date() } });
    if (r.count === 0) return { 状态: "已处理" as const };
    const 差 = h.points - 实耗; // 正 = 退回余额，负 = 超额补扣
    const a = 差 === 0 ? await tx.entCreditAccount.findUniqueOrThrow({ where: { id: h.accountId } }) : await tx.entCreditAccount.update({ where: { id: h.accountId }, data: { balance: { increment: 差 } } });
    await tx.entCreditSettle.create({ data: { holdId: h.id, entry: h.entry, userId: h.userId, points: 实耗, frozen: h.points, tokensIn: 用量?.输入token ?? null, tokensOut: 用量?.输出token ?? null, tokens: 用量?.token ?? null, model: 用量?.模型 ?? null } });
    return { 状态: "已结算" as const, 实耗, 冻结: h.points, 超额: Math.max(0, -差), 余额: a.balance };
  });
}

/** 这个请求号是不是已经有过冻结（含已收口的）：月上限判定据此跳过，交给 冻结() 里现成的去重 */
export async function 请求号已有冻结(请求号: string): Promise<boolean> {
  return (await prisma.entCreditHold.findUnique({ where: { requestKey: 请求号 }, select: { id: true } })) !== null;
}

/** 退回：失败全退，冻结额原数回到余额 */
export async function 退回(冻结id: string, 原因?: string): Promise<Extract<收口结果, { 状态: "已退回" | "已处理" | "没有这笔冻结" }>> {
  return 查完再写(async (tx) => {
    const h = await tx.entCreditHold.findUnique({ where: { id: 冻结id } });
    if (!h) return { 状态: "没有这笔冻结" as const };
    const r = await tx.entCreditHold.updateMany({ where: { id: 冻结id, status: "冻结中" }, data: { status: "已退回", closedAt: new Date() } });
    if (r.count === 0) return { 状态: "已处理" as const };
    const a = await tx.entCreditAccount.update({ where: { id: h.accountId }, data: { balance: { increment: h.points } } });
    await tx.entCreditRefund.create({ data: { holdId: h.id, entry: h.entry, userId: h.userId, points: h.points, reason: 原因 ?? null } });
    return { 状态: "已退回" as const, 点数: h.points, 余额: a.balance };
  });
}

/**
 * 超时退回：创建早于「早于」、状态还是「冻结中」的冻结（进程崩溃 / 部署重启 / 调用方漏收口留下的悬挂冻结）一律退回，原因「超时」。
 * AI 调用超时的整笔退回不写这个词，写「AI超时」（credit-meter.ts）。按原因对账时两个词不要并成一个。
 * 逐笔走 退回()（各自一个短事务，复用条件 UPDATE），和迟到的结算天然互斥：谁先改到状态谁赢，后到的拿「已处理」。
 * 只是函数，没挂定时任务。返回这次退回了几笔、共多少点
 */
export async function 超时退回(早于: Date): Promise<{ 笔数: number; 点数: number }> {
  const 悬挂 = await prisma.entCreditHold.findMany({ where: { status: "冻结中", createdAt: { lt: 早于 } }, select: { id: true }, orderBy: { createdAt: "asc" } });
  let 笔数 = 0;
  let 点数 = 0;
  for (const { id } of 悬挂) {
    const r = await 退回(id, "超时");
    if (r.状态 === "已退回") {
      笔数++;
      点数 += r.点数;
    }
  }
  return { 笔数, 点数 };
}

export type 清零结果 =
  | { 状态: "已清零"; 点数: number; 余额: 0 }
  | { 状态: "预演"; 点数: number }
  | { 状态: "不用清零"; 余额: number }
  /** 请求号 = 库里已有的那次清零（不一定是这次传的；传了「再清」才不拦别的请求号） */
  | { 状态: "已清过"; 请求号: string }
  /** 授权仍是只记账：现在清零，后面的透支又会冒出来，拒绝 */
  | { 状态: "仍是只记账" }
  /** 还有冻结中的笔：清了会和迟到的结算 / 超时退回打架，不清，等收口后再跑（事务里读，不用事务外的数） */
  | { 状态: "有冻结中"; 笔数: number; 点数: number }
  /** --expect：事务里读到的透支点数和调用方预期的不一样（余额在预演后又动了），不写 */
  | { 状态: "与预期不符"; 预期: number; 实际: number };

/** 清零入账行的 id：请求号做主键，同一个请求号天然只能入一次（并发撞主键也只成一边）。scripts/credit-zero-out.mjs 是同一个写法 */
export function 清零行id(请求号: string): string {
  return `透支清零-${请求号}`;
}
export const 清零备注 = "只记账期间透支不收费（E-771）";
/** 入账行备注：固定说明 + 原值 + 清零时刻 + 操作来源（撤回 / 对账时一眼看到清零前是多少）。scripts/credit-zero-out.mjs 是同一个写法 */
export function 清零备注全(原值: number, 现在: Date, 来源: string): string {
  return `${清零备注}；原值 ${原值}；清零时刻 ${现在.toISOString()}；来源 ${来源}`;
}
export const 清零审计动作 = "credit_zero_out";
export const 撤回清零审计动作 = "credit_zero_out_undo";

/**
 * 透支清零：余额为负就入账一笔「透支清零」补到 0；余额 ≥ 0 不动；同一请求号只清一次；库里已有未撤回的清零行时换请求号也拒绝（「已清过」+ 那次请求号），传 再清 才放行。
 * 授权传了且仍是只记账 → 拒绝（切换前不许清）。预演（只看）不写任何东西，只报会补多少点。
 * 事务里读余额和冻结中：有冻结中不清；传了 预期点数 且和事务里读到的不一样不清。
 * 入账、余额、审计在同一个事务里：要么三样都在、要么都没有，写到一半失败自动回滚。
 * 对账：入账多了这一笔，余额同步回到 0，等式照样成立。
 */
export async function 透支清零(参数: { 请求号: string; 授权?: Pick<授权, "点数只记账"> | null; 操作人?: string; 预演?: boolean; 预期点数?: number; 操作来源?: string; 现在?: Date; 再清?: boolean }): Promise<清零结果> {
  if (!参数.请求号 || /\s/.test(参数.请求号)) throw new Error("请求号不能为空、不能带空白");
  if (参数.预期点数 !== undefined && (!Number.isSafeInteger(参数.预期点数) || 参数.预期点数 <= 0)) throw new Error("预期点数要正整数");
  if (参数.授权?.点数只记账 === true) return { 状态: "仍是只记账" };
  const 现在 = 参数.现在 ?? new Date();
  const 来源 = 参数.操作来源 ?? "库内函数";
  return 查完再写(async (tx) => {
    if (await tx.entCreditGrant.findUnique({ where: { id: 清零行id(参数.请求号) } })) return { 状态: "已清过" as const, 请求号: 参数.请求号 };
    if (!参数.再清) {
      // 已有未撤回的清零行（撤回会删行）：换请求号也不再清，免得把正常扣点阶段的负余额也补成 0
      const 他 = await tx.entCreditGrant.findFirst({ where: { source: "透支清零" }, orderBy: { createdAt: "desc" } });
      if (他) return { 状态: "已清过" as const, 请求号: 他.id.slice(清零行id("").length) };
    }
    const a = await tx.entCreditAccount.findUnique({ where: { id: 池 } });
    const 余 = a?.balance ?? 0;
    if (余 >= 0) return { 状态: "不用清零" as const, 余额: 余 };
    const 补 = -余;
    if (参数.预演) return { 状态: "预演" as const, 点数: 补 };
    const 冻 = await tx.entCreditHold.aggregate({ where: { status: "冻结中" }, _count: { _all: true }, _sum: { points: true } });
    if (冻._count._all > 0) return { 状态: "有冻结中" as const, 笔数: 冻._count._all, 点数: 冻._sum.points ?? 0 };
    if (参数.预期点数 !== undefined && 参数.预期点数 !== 补) return { 状态: "与预期不符" as const, 预期: 参数.预期点数, 实际: 补 };
    await tx.entCreditGrant.create({ data: { id: 清零行id(参数.请求号), accountId: 池, points: 补, source: "透支清零", note: 清零备注全(余, 现在, 来源), operatorId: 参数.操作人 ?? null, createdAt: 现在 } });
    await tx.entCreditAccount.update({ where: { id: 池 }, data: { balance: { increment: 补 } } });
    await tx.auditLog.create({
      data: { at: 现在, userId: 参数.操作人 ?? "system", userName: "透支清零", action: 清零审计动作, entity: "EntCreditAccount", entityId: 池, summary: `只记账切回正常扣点：透支 ${补} 点清零`, detail: JSON.stringify({ 请求号: 参数.请求号, 原值: 余, 补, 来源 }) },
    });
    return { 状态: "已清零" as const, 点数: 补, 余额: 0 as const };
  });
}

/** 撤回一次清零（按请求号）：同一事务里删入账行、余额减回、写审计；没有这条 / 已撤回返回「没有这条」。清零后又有新消耗时余额 = 现余额 − 补的点数，不会丢新账 */
export async function 撤回清零(参数: { 请求号: string; 操作人?: string; 操作来源?: string; 现在?: Date }): Promise<{ 状态: "已撤回"; 点数: number; 余额: number } | { 状态: "没有这条" }> {
  if (!参数.请求号 || /\s/.test(参数.请求号)) throw new Error("请求号不能为空、不能带空白");
  const 现在 = 参数.现在 ?? new Date();
  return 查完再写(async (tx) => {
    const g = await tx.entCreditGrant.findUnique({ where: { id: 清零行id(参数.请求号) } });
    if (!g || g.source !== "透支清零") return { 状态: "没有这条" as const };
    const d = await tx.entCreditGrant.deleteMany({ where: { id: g.id, source: "透支清零" } });
    if (d.count === 0) return { 状态: "没有这条" as const };
    const a = await tx.entCreditAccount.update({ where: { id: g.accountId }, data: { balance: { decrement: g.points } } });
    await tx.auditLog.create({
      data: { at: 现在, userId: 参数.操作人 ?? "system", userName: "透支清零", action: 撤回清零审计动作, entity: "EntCreditAccount", entityId: g.accountId, summary: `撤回透支清零，减回 ${g.points} 点`, detail: JSON.stringify({ 请求号: 参数.请求号, 点数: g.points, 撤回后余额: a.balance, 来源: 参数.操作来源 ?? "库内函数", 原备注: g.note }) },
    });
    return { 状态: "已撤回" as const, 点数: g.points, 余额: a.balance };
  });
}

/** 北京日界的当天零点（瞬间）：北京固定 UTC+8，不看宿主 TZ */
export function 北京今日零点(现在: Date = new Date()): Date {
  const 日 = 86_400_000;
  const 八时 = 8 * 3_600_000;
  return new Date(Math.floor((现在.getTime() + 八时) / 日) * 日 - 八时);
}

/** 某用户北京今天已用点数 = 今天创建的「冻结中」冻结额 + 今天结算的实耗（已退回的不算；走 userId+createdAt 索引） */
export async function 今日已用点数(用户: string, 现在: Date = new Date()): Promise<number> {
  const 起 = 北京今日零点(现在);
  const [冻, 结] = await Promise.all([
    prisma.entCreditHold.aggregate({ where: { userId: 用户, status: "冻结中", createdAt: { gte: 起 } }, _sum: { points: true } }),
    prisma.entCreditSettle.aggregate({ where: { userId: 用户, createdAt: { gte: 起 } }, _sum: { points: true } }),
  ]);
  return (冻._sum.points ?? 0) + (结._sum.points ?? 0);
}

/** 北京自然月的月初零点（瞬间）：北京固定 UTC+8，不看宿主 TZ；不写死日期，期望值跟着输入算（二阶段 8.2） */
export function 北京本月零点(现在: Date = new Date()): Date {
  const 北京 = new Date(现在.getTime() + 8 * 3_600_000);
  return new Date(Date.UTC(北京.getUTCFullYear(), 北京.getUTCMonth(), 1) - 8 * 3_600_000);
}

/**
 * 某用户北京本月已用点数 = 本月创建的「冻结中」冻结额 + 本月结算的实耗（已退回的不算）。
 * 口径和 今日已用点数 一样，从账本现算、不另存计数（两份账会不一致）；走 userId+createdAt 索引，不全表扫。
 */
export async function 本月已用点数(用户: string, 现在: Date = new Date()): Promise<number> {
  const 起 = 北京本月零点(现在);
  const [冻, 结] = await Promise.all([
    prisma.entCreditHold.aggregate({ where: { userId: 用户, status: "冻结中", createdAt: { gte: 起 } }, _sum: { points: true } }),
    prisma.entCreditSettle.aggregate({ where: { userId: 用户, createdAt: { gte: 起 } }, _sum: { points: true } }),
  ]);
  return (冻._sum.points ?? 0) + (结._sum.points ?? 0);
}

export type 对账结果 = { 入账: number; 结算: number; 冻结中: number; 余额: number; 成立: boolean };

/** 对账：余额 == 入账总和 − 结算（实耗）总和 − 冻结中总和。在一个事务里取数，几个数是同一时刻的 */
export async function 对账(): Promise<对账结果> {
  return 查完再写(async (tx) => {
    const g = await tx.entCreditGrant.aggregate({ _sum: { points: true } });
    const s = await tx.entCreditSettle.aggregate({ _sum: { points: true } });
    const h = await tx.entCreditHold.aggregate({ where: { status: "冻结中" }, _sum: { points: true } });
    const a = await tx.entCreditAccount.findUnique({ where: { id: 池 } });
    const 入 = g._sum.points ?? 0;
    const 结 = s._sum.points ?? 0;
    const 冻 = h._sum.points ?? 0;
    const 余 = a?.balance ?? 0;
    return { 入账: 入, 结算: 结, 冻结中: 冻, 余额: 余, 成立: 余 === 入 - 结 - 冻 };
  });
}
