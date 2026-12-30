/**
 * 赢单日汇率的服务端（1217A-191）：进订单那一刻登记（同事务、不连网），事务提交后补取（取数在事务外，取不到不拦推进）；财务 / 系统管理员录并锁定；撤销结算确认时解锁。
 * 全部挂在回款汇率开关（随「财务管理」）后：关着不登记、不读、不写。取汇率一律经 payment-fx-db 的 取回款汇率（现有那一处），测试里注入假汇率源和时钟。
 * 退回再进订单：没确认的重置重取（日期换成再进那天），已确认的不动。
 */
import type { Prisma } from "@/generated/prisma";
import { 包库, 整库 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import type { FxDeps } from "@/lib/fx";
import { 默认币种 } from "@/lib/currency";
import { 权限组织 } from "@/lib/enterprise/org";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能填结算, 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";
import { 回款汇率写 } from "@/lib/team-scope";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 汇率补上补固定 } from "@/packs/finance/lib/commission-fx-autofix";
import { 取回款汇率, 日字 } from "@/packs/finance/lib/payment-fx-db";
import { 差得多话, 原因上限话, 手录要原因话, 手录原因上限, 汇率变了话, 没取到话, 不知哪天话 } from "@/packs/finance/lib/order-fx";
import { 能看合同 } from "@/lib/project/contracts-db";
import { 调平付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 规整赢单汇率, 汇率已锁话, 差得多吗, type 赢单汇率块, type 赢单汇率行 } from "@/packs/finance/lib/order-fx";

const prisma = 包库("财务");

const 不能录话 = "只有财务或系统管理员能录赢单日汇率";
const 没开话 = "回款汇率没开，汇率功能用不了";
const 项目不在话 = "这个项目已经不在了，刷新看看";
type 错 = { ok: false; error: string; /** 差得多：界面问一句，再次提交带 确认差大 才收 */ 需确认差大?: true };
const 拒 = (error: string): 错 => ({ ok: false, error });
type 写人 = 谁 & { name?: string | null };
type 读库 = Pick<Prisma.TransactionClient, "entProjectFx" | "project" | "entProjectContract" | "projectNodeLog" | "entCommission">;
type 币库 = Pick<Prisma.TransactionClient, "project" | "entProjectContract">;

/** 写操作日志（动作名作参数传，和回款汇率那几条同写法；操作日志统计登记表不需要加行） */
async function 记日志(tx: Pick<Prisma.TransactionClient, "auditLog">, me: 写人, action: string, projectId: string, summary: string, detail: unknown, at: Date) {
  await tx.auditLog.create({ data: { userId: me.id, userName: me.name ?? "", action, entity: "Project", entityId: projectId, at, summary, detail: JSON.stringify(detail) } });
}

/**
 * 这个项目现在合同 / 结算里该有汇率的外币：合同币种（没标退到项目币种，同 proof-db 的发票口径）、结算币种、有效合同行的币种（行上没标也退到项目币种）。
 * 读的时候现算，不看进订单那一刻的快照；不再用的币种不在里面（不显示、不催）
 */
export async function 外币们(tx: 币库, projectId: string): Promise<string[]> {
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { currency: true, contractCurrency: true, settleCurrency: true } });
  if (!p) return [];
  const 行 = await tx.entProjectContract.findMany({ where: { projectId, status: "生效", amount: { not: 0 } }, select: { currency: true } });
  return [...new Set([p.contractCurrency || p.currency, p.settleCurrency, ...行.map((x) => x.currency || p.currency)].filter((c): c is string => !!c && c !== 默认币种))].sort();
}

/** 最近一次「进订单」的节点记录那天（北京日）；查不到 = null（老单 / 导入直接建成订单）。绝不拿今天顶 */
export async function 赢单日(db: Pick<Prisma.TransactionClient, "projectNodeLog">, projectId: string): Promise<string | null> {
  const 记录 = await db.projectNodeLog.findFirst({ where: { projectId, toPhase: "订单", OR: [{ fromPhase: null }, { fromPhase: { not: "订单" } }] }, orderBy: { at: "desc" }, select: { at: true } });
  return 记录 ? 日字(记录.at) : null;
}

/**
 * 进订单那一刻（节点写入收口调，同事务）：每个外币一行，没确认的重置成「没取」+ 新日期，已确认的不动。不连网。
 * 开关关着 / 不是进订单 / 没有外币 = 什么都不做。返回有没有要补取的行
 */
export async function 登记赢单汇率(tx: Prisma.TransactionClient, projectId: string, 从: { phase: string }, 到: { phase: string }, 现在: Date): Promise<boolean> {
  if (!回款汇率开着() || 到.phase !== "订单" || 从.phase === "订单") return false;
  const 币们 = await 外币们(tx, projectId);
  const 日 = 日字(现在);
  for (const currency of 币们) {
    const 有 = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId, currency } } });
    if (有?.confirmedAt) continue;
    if (有) await tx.entProjectFx.update({ where: { id: 有.id }, data: { rate: null, day: 日, rateDay: null, source: "auto", manualReason: null } });
    else await tx.entProjectFx.create({ data: { projectId, currency, day: 日 } });
  }
  return 币们.length > 0;
}

/** 补建没有行的外币（老单、导入直接建成订单、合并进来的外币合同、改了币种）：日期取最近一次进订单的节点记录，查不到的日期留空（只许手录）。返回新建的币种 */
async function 补建赢单汇率行(projectId: string): Promise<string[]> {
  const 币们 = await 外币们(prisma, projectId);
  if (!币们.length) return [];
  const 有 = new Set((await prisma.entProjectFx.findMany({ where: { projectId }, select: { currency: true } })).map((r) => r.currency));
  const 缺 = 币们.filter((c) => !有.has(c));
  if (!缺.length) return [];
  const 日 = (await 赢单日(整库("财务"), projectId)) ?? "";
  const 建 = await 回款汇率写(() => prisma.entProjectFx.createMany({ data: 缺.map((currency) => ({ projectId, currency, day: 日 })) }));
  return 建.count ? 缺 : [];
}

/** 补取：没率、没确认、有日期的行按各自的日期取（行不全先补建）；取不到留着「汇率没录」；写库带上日期和没确认的条件，不盖财务刚录的。返回取到几行 */
export async function 补取赢单汇率(projectId: string, deps?: Partial<FxDeps>): Promise<number> {
  return (await 补取赢单汇率明细(projectId, deps)).取到;
}

/** 补取，并带回头一个没取到的原因（FxFailReason 或 no_rate = 取到了但没有率）：「重取」按它给页面说清楚；全取到 / 没有要取的 = 原因空 */
export async function 补取赢单汇率明细(projectId: string, deps?: Partial<FxDeps>, 谁?: 写人): Promise<{ 取到: number; 原因?: string }> {
  if (!回款汇率开着()) return { 取到: 0 };
  await 补建赢单汇率行(projectId);
  const 币们 = await 外币们(prisma, projectId);
  const 行们 = (await prisma.entProjectFx.findMany({ where: { projectId, rate: null, confirmedAt: null } })).filter((r) => r.day && 币们.includes(r.currency));
  let 取到 = 0;
  let 原因: string | undefined;
  for (const r of 行们) {
    const 取 = await 取回款汇率(r.currency, r.day, deps);
    if (!取.ok || 取.列.fxRate === null) { 原因 ??= 取.ok ? "no_rate" : 取.reason; continue; }
    const 列 = 取.列;
    const 赢 = await 回款汇率写(() => prisma.entProjectFx.updateMany({ where: { id: r.id, day: r.day, rate: null, confirmedAt: null }, data: { rate: 列.fxRate, rateDay: 列.fxRateDay, source: "auto" } }));
    取到 += 赢.count;
  }
  // 已确认、因为缺汇率没固定的提成当场固定（T-0698）；重取时汇率早就在、只是没固定的也补上
  if (取到 || 谁) await 查完再写((tx) => 汇率补上补固定(tx, 谁 ?? null, projectId, deps?.now?.() ?? new Date()));
  return { 取到, ...(原因 ? { 原因 } : {}) };
}

/** 刚进订单那一次的收尾（db.ts 的 改节点 调，不等结果）：补取；任何错误都吞掉，不拦推进，行里写着「汇率没录」 */
export async function 进订单补取(projectId: string): Promise<void> {
  try { await 补取赢单汇率(projectId); } catch { /* 取不到不拦推进 */ }
}

type 录选项 = { 原因?: string; 看到?: { rate: number | null; day: string }; 确认差大?: boolean };

/** 锁定了还能直接改的：结算不是「已确认」，或结算已确认但提成在确认之前就固定了（撤销走不通）；只有系统管理员，原因必填 */
export const 锁定可直改 = (p: { settleStatus: string | null; settleConfirmedAt: Date | null }, c: { fixedAt: Date | null } | null): boolean =>
  p.settleStatus !== "已确认" || (!!c?.fixedAt && (!p.settleConfirmedAt || c.fixedAt.getTime() < p.settleConfirmedAt.getTime()));

/**
 * 财务 / 系统管理员录（或确认自动取到的）汇率并锁定；已锁定拒改（撤销结算确认后才能再录），例外：系统管理员 + 锁定可直改 + 原因。写操作日志。
 * 行不存在先补建（日期取最近一次进订单的记录，查不到只许手录）。手录 / 覆盖必填原因；只是确认自动取到的值不用填。手录和自动取到的差 20% 以上先问一句。
 * 第 6 个参数 看到 = 页面上看到的率和日期，对不上就请刷新
 */
export async function 录赢单汇率(me: 写人, projectId: string, currency: string, rate: unknown, 现在: Date = new Date(), 选项: 录选项 = {}): Promise<{ ok: true; projectId: string; rate: number } | 错> {
  if (!回款汇率开着()) return 拒(没开话);
  const 好 = 规整赢单汇率(rate);
  if ("error" in 好) return 拒(好.error);
  await 视图写拦("EntProjectFx.update");
  const org = await 权限组织();
  if (!(能填结算(me, org) || 是系统管理员(me, org))) return 拒(不能录话);
  const 说 = typeof 选项.原因 === "string" ? 选项.原因.trim() : "";
  const 结 = await 回款汇率写(() => 查完再写(async (tx): Promise<{ ok: true; projectId: string; rate: number } | 错> => {
    const p = await tx.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, settleStatus: true, settleConfirmedAt: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } } });
    if (!p || p.deletedAt) return 拒(项目不在话);
    if (!能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能录话);
    const 币 = String(currency ?? "");
    let r = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId: p.id, currency: 币 } } });
    if (!r) {
      if (!(await 外币们(tx, p.id)).includes(币)) return 拒("这个币种没有要录的汇率，刷新看看");
      r = await tx.entProjectFx.create({ data: { projectId: p.id, currency: 币, day: (await 赢单日(tx, p.id)) ?? "" } });
    }
    if (选项.看到 && (选项.看到.rate !== r.rate || 选项.看到.day !== r.day)) return 拒(汇率变了话);
    const 直改 = !!r.confirmedAt;
    if (直改) {
      const c = await tx.entCommission.findUnique({ where: { projectId: p.id }, select: { fixedAt: true } });
      if (!(是系统管理员(me, org) && 锁定可直改(p, c))) return 拒(汇率已锁话);
    }
    const 只确认 = r.rate != null && r.source === "auto" && r.rate === 好.rate && !直改;
    if (!只确认) {
      if (!说) return 拒(手录要原因话);
      if ([...说].length > 手录原因上限) return 拒(原因上限话);
    }
    if (!只确认 && r.rate != null && r.source === "auto" && 差得多吗(好.rate, r.rate) && !选项.确认差大) return { ok: false, error: 差得多话, 需确认差大: true };
    const 赢 = await tx.entProjectFx.updateMany({ where: { id: r.id, confirmedAt: r.confirmedAt }, data: { rate: 好.rate, source: 只确认 ? "auto" : "manual", manualReason: 只确认 ? null : 说, confirmedById: me.id, confirmedAt: 现在 } });
    if (!赢.count) return 拒(汇率已锁话);
    await 记日志(tx, me, 直改 ? "order-fx-override" : "order-fx-confirm", p.id, `${直改 ? "改了已锁定的" : "录了"}赢单日汇率${直改 ? "" : "并锁定"}：1 ${r.currency} = ${好.rate} 元（${p.name}）`, { 币种: r.currency, 改前: { rate: r.rate, source: r.source, 已锁: 直改 }, 改后: { rate: 好.rate, source: 只确认 ? "auto" : "manual" }, 原因: 说 || null, 日: r.day, 差大仍确认: !只确认 && r.rate != null && r.source === "auto" && 差得多吗(好.rate, r.rate) }, 现在);
    await 汇率补上补固定(tx, me, p.id, 现在); // 已确认、因为缺汇率没固定的提成当场固定（T-0698）
    return { ok: true as const, projectId: p.id, rate: 好.rate };
  }));
  if (结.ok) await 调平付款阶段(me, 结.projectId); // 缺汇率时各段没动过，录上了要跟着调
  return 结;
}

/** 财务 / 系统管理员点「重取」：身份和录一样判，缺行先补建，再补取没率没确认的行；取不到回 取到: false；不知道哪天进的订单的回话让手录 */
export async function 重取赢单汇率(me: 写人, projectId: string, deps?: Partial<FxDeps>): Promise<{ ok: true; 取到: boolean; 没取到原因?: string } | 错> {
  if (!回款汇率开着()) return 拒(没开话);
  await 视图写拦("EntProjectFx.update");
  const org = await 权限组织();
  if (!(能填结算(me, org) || 是系统管理员(me, org))) return 拒(不能录话);
  const p = await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { id: true, ownerId: true, creatorId: true, pooledAt: true, deletedAt: true, members: { where: { inviteStatus: "JOINED" as const }, select: { userId: true } } } });
  if (!p || p.deletedAt) return 拒(项目不在话);
  if (!能看合同(me, org, { ...p, 已加入: p.members.map((m) => m.userId) })) return 拒(不能录话);
  const { 取到: 新取, 原因 } = await 补取赢单汇率明细(p.id, deps, me);
  await 调平付款阶段(me, p.id);
  // 按「还有没有没录的」给话：补取这一下没取到、但后台刚取到的也算取到
  const 币们 = await 外币们(prisma, p.id);
  const 有率 = new Set((await prisma.entProjectFx.findMany({ where: { projectId: p.id, rate: { not: null } }, select: { currency: true } })).map((x) => x.currency));
  const 取到 = 新取 > 0 || 币们.every((c) => 有率.has(c));
  if (!取到 && !(await 赢单日(整库("财务"), p.id))) return 拒(不知哪天话);
  return { ok: true, 取到, ...(!取到 && 原因 ? { 没取到原因: 原因 } : {}) };
}

/** 撤销结算确认时顺手解锁（同事务）：确认人 / 时刻清掉，汇率值留着，财务可重新确认。回款汇率没开（含财务管理关着）= 不动 */
export async function 解锁赢单汇率(tx: Pick<Prisma.TransactionClient, "entProjectFx">, projectId: string): Promise<number> {
  if (!回款汇率开着()) return 0;
  const r = await 回款汇率写(() => tx.entProjectFx.updateMany({ where: { projectId, confirmedAt: { not: null } }, data: { confirmedAt: null, confirmedById: null } }));
  return r.count;
}

export type 预取 = { 取到: { rate: number; rateDay: string | null } | null; day: string | null };
/** 填结算前（事务外）先自动取：外币、没率才取；人民币 / 开关关着 / 已有率 = null（不用管） */
export async function 结算汇率预取(projectId: string, 币种: string, deps?: Partial<FxDeps>): Promise<预取 | null> {
  if (!回款汇率开着() || 币种 === 默认币种) return null;
  const 有 = await prisma.entProjectFx.findUnique({ where: { projectId_currency: { projectId, currency: 币种 } } });
  if (有?.rate != null) return null;
  const day = 有?.day || (await 赢单日(整库("财务"), projectId));
  if (!day) return { 取到: null, day: null };
  const 取 = await 取回款汇率(币种, day, deps);
  return { 取到: 取.ok && 取.列.fxRate !== null ? { rate: 取.列.fxRate, rateDay: 取.列.fxRateDay } : null, day };
}

/**
 * 填结算在事务里的门（回款汇率开着才管、外币才管）：已有率放行；预取到了就落一行（自动）；没取到但同一张表里带了汇率 + 原因就落手录（不锁，确认结算时再锁）；都没有就拒。
 * 调用方在 结算写 里调，写库自己包 回款汇率写
 */
export async function 结算汇率门(tx: Prisma.TransactionClient, me: 写人, p: { id: string; name: string }, 币种: string, 取: 预取 | null, 手录: { rate?: unknown; reason?: unknown } | undefined, 现在: Date, 提示?: { 话?: string }): Promise<string | null> {
  if (!回款汇率开着() || 币种 === 默认币种) return null;
  const 有 = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId: p.id, currency: 币种 } } });
  if (有?.rate != null) return null;
  const 现日 = 有?.day || (await 赢单日(tx, p.id)), day = 现日 || 取?.day || "";
  const 手录了 = !!手录 && 手录.rate != null && 手录.rate !== "";
  if (取?.取到 && !手录了) {
    if (现日 && 取.day !== 现日) return 没取到话; // 取的那几秒里订单退回又重进、换了日子：旧日子的率不落，重试会按新日子取
    const 列 = { rate: 取.取到.rate, rateDay: 取.取到.rateDay, source: "auto", manualReason: null, day };
    await 回款汇率写(() => (有 ? tx.entProjectFx.update({ where: { id: 有.id }, data: 列 }) : tx.entProjectFx.create({ data: { projectId: p.id, currency: 币种, ...列 } })));
    return null;
  }
  if (手录 && 手录了) {
    const 好 = 规整赢单汇率(手录.rate);
    if ("error" in 好) return 好.error;
    const 说 = typeof 手录.reason === "string" ? 手录.reason.trim() : "";
    if (!说) return 手录要原因话;
    if ([...说].length > 手录原因上限) return 原因上限话;
    const 列 = { rate: 好.rate, rateDay: null, source: "manual", manualReason: 说, day };
    await 回款汇率写(() => (有 ? tx.entProjectFx.update({ where: { id: 有.id }, data: 列 }) : tx.entProjectFx.create({ data: { projectId: p.id, currency: 币种, ...列 } })));
    await 记日志(tx, me, "order-fx-manual", p.id, `填结算时手录了赢单日汇率：1 ${币种} = ${好.rate} 元（${p.name}）`, { 币种, 改前: { rate: null }, 改后: { rate: 好.rate, source: "manual" }, 原因: 说, 日: day }, 现在);
    if (取?.取到 && 提示) 提示.话 = `已按你手录的汇率 ${好.rate} 保存；当天中间价是 ${取.取到.rate}`;
    return null;
  }
  return 取 && !取.day ? 不知哪天话 : 没取到话;
}

/** 确认结算的门：外币结算、两个开关都开着，没有率照拒（老数据）；不连网 */
/** 确认结算同事务锁住结算币种那行汇率（确认人、时刻照写）；两个开关都开才锁，人民币 / 没行不动 */
export async function 锁结算汇率(tx: Pick<Prisma.TransactionClient, "entProjectFx">, projectId: string, 币种: string | null, 人: string, 现在: Date): Promise<number> {
  if (!回款汇率开着() || !币种 || 币种 === 默认币种) return 0;
  const r = await 回款汇率写(() => tx.entProjectFx.updateMany({ where: { projectId, currency: 币种, rate: { not: null }, confirmedAt: null }, data: { confirmedById: 人, confirmedAt: 现在 } }));
  return r.count;
}

export async function 确认汇率门(tx: Pick<Prisma.TransactionClient, "entProjectFx">, projectId: string, 币种: string | null): Promise<string | null> {
  if (!回款汇率开着() || !币种 || 币种 === 默认币种) return null;
  const 有 = await tx.entProjectFx.findUnique({ where: { projectId_currency: { projectId, currency: 币种 } } });
  return 有?.rate != null ? null : 没取到话;
}

/**
 * 项目详情给界面的块：调用方已确认「能看金额」（钱不给的不调）；开关关着 / 现在没有外币 = undefined。能录 = 财务名单 + 系统管理员。
 * 读的时候按项目现在的外币算应有的行，库里没有的当「没录」给出来（读不写库）；不再用的币种不给。看不到金额的人调用方不调，所以他们的返回里没有这一块
 */
export async function 读赢单汇率(db: 读库, me: 谁, org: 组织 | null, projectId: string, 叫: (id: string | null) => string | null): Promise<赢单汇率块 | undefined> {
  if (!回款汇率开着()) return undefined;
  const 币们 = await 外币们(db, projectId);
  if (!币们.length) return undefined;
  const 有 = new Map((await db.entProjectFx.findMany({ where: { projectId } })).map((r) => [r.currency, r]));
  const 日 = (await 赢单日(db, projectId)) ?? "";
  const 出: 赢单汇率行[] = 币们.map((c) => {
    const r = 有.get(c);
    if (!r) return { currency: c, rate: null, day: 日, rateDay: null, source: "auto" as const, 确认人: null, 确认于: null };
    return { currency: r.currency, rate: r.rate, day: r.day, rateDay: r.rateDay, source: r.source === "manual" ? "manual" as const : "auto" as const, 确认人: r.confirmedAt ? 叫(r.confirmedById) : null, 确认于: r.confirmedAt ? r.confirmedAt.toISOString() : null };
  });
  const 管 = 是系统管理员(me, org);
  let 能改锁定 = false;
  if (管 && 出.some((r) => r.确认于)) {
    const p = await db.project.findUnique({ where: { id: projectId }, select: { settleStatus: true, settleConfirmedAt: true } });
    const c = await db.entCommission.findUnique({ where: { projectId }, select: { fixedAt: true } });
    能改锁定 = !!p && 锁定可直改(p, c);
  }
  return { 行: 出, 能录: 能填结算(me, org) || 管, 能改锁定 };
}
