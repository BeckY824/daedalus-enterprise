/**
 * 退款（T-1074）：撤销回款确认时待确认退款单怎么办；确认、作废、撤销确认退款。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 北京时刻 } from "./helpers/beijing-date";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款, 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 退回退款Action } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 存付款阶段 as 存阶段直接 } from "@/packs/finance/lib/board/stage-db";
import { 需要发货, 货已备好, 放行发货, 批量放行 } from "@/packs/finance/lib/board/shipment-db";
import { 规则 } from "@/lib/enterprise/rules";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 能力表 } from "@/lib/capability";
import { 存付款阶段, 调平付款阶段, type 阶段输入 } from "@/packs/finance/lib/board/stage-db";
import { 发起退款 } from "@/packs/finance/lib/board/refund-new";
import { 付款情况, 退多收 } from "@/packs/finance/lib/board/stage-view-db";
import { 退款话 } from "@/packs/finance/lib/board/refund-db";
import { 确认退款, 作废退款单, 撤销退款确认 } from "@/packs/finance/ui/projects/id/finance/refund-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 别人: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean | undefined) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 别人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天)); // 默认是开通后的新单
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 相对 T0 第 n 天（北京日历）；T0 当天是周一，日(4) 是周五 */
const 日 = (n: number) => 北京日(new Date(T0 + n * 天));
const 存 = (行: 阶段输入[], u: 人 = 销售, 原因?: string) => 以(u, () => 存付款阶段(u, 项目id, 行, { 原因, 现在: new Date(T0) }));
const 段们 = () => prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: { sort: "asc" } });
const 金额 = async () => (await 段们()).map((s) => s.amount);
const 到账 = async (amount: number, i = 0) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: "CNY", amount, userId: 销售.id } })).id;
const 确认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
const 冲 = async () => {
  const [们, 行] = [await 段们(), await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id } })];
  return 们.map((s) => 行.filter((a) => a.stageId === s.id).reduce((n, a) => n + a.amount, 0));
};

const 变老单 = () => prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
/** 开通后生效过一次补充协议 = 启用后有 200 */
const 加补充 = async () => {
  await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 200, newCurrency: "CNY", reason: "客户加量", byUserId: 销售.id } });
  await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1200 } });
};

const 记款 = async (amount: number, part: string | null, i = 0) => {
  const id = await 到账(amount, i);
  if (part) await prisma.entProjectPayment.update({ where: { id }, data: { part } });
  await 确认(id);
  return id;
};

const 单们 = () => prisma.entRefund.findMany({ where: { projectId: 项目id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const 单 = async () => (await 单们())[0];
const 撤回款 = (id: string) => 以(管, () => 撤销回款确认(管, id, "录错了", new Date(T0)));
const 确退 = async (id: string, u: 人 = 财务) => 以(u, () => 确认退款(id));
const 作废 = async (id: string, u: 人 = 财务) => 以(u, () => 作废退款单(id, "不退了"));
const 撤退 = async (id: string, u: 人 = 管) => 以(u, () => 撤销退款确认(id, "记错了"));
const 退 = () => 以(财务, () => 退多收(财务, 项目id, "CNY", new Date(T0)));
const 看 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0];
const 通知数 = () => prisma.entNotice.count({ where: { userId: 财务.id, dedupeKey: { startsWith: "refund-void:" } } });
const 日志数 = (action: string) => prisma.auditLog.count({ where: { entityId: 项目id, action } });

/** 老单启用后加了 200（应收 200），新加的钱按给的几笔到账 */
const 备 = async (...款们: number[]) => {
  await 变老单();
  expect(await 存([{ name: "原款", amount: 1000 }])).toEqual({ ok: true });
  await 加补充(); await 以(销售, () => 调平付款阶段(销售, 项目id));
  const ids: string[] = [];
  for (const [i, n] of 款们.entries()) ids.push(await 记款(n, "新加的", i));
  return ids;
};

describe("撤销回款确认时的退款单", () => {
  it("名下待确认退款单一起作废，写明原因", async () => {
    const [a] = await 备(300);
    expect(await 退()).toEqual({ ok: true });
    expect(await 撤回款(a)).toMatchObject({ ok: true });
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: 退款话.随回款 });
    expect(await 日志数("refund-void")).toBe(1);
  });
  it("名下有已确认退款：不许撤销，说清原因，什么都不动", async () => {
    const [a] = await 备(300);
    await 退();
    expect(await 确退((await 单()).id)).toEqual({ ok: true });
    expect(await 撤回款(a)).toEqual({ ok: false, error: 退款话.已退过 });
    expect((await prisma.entProjectPayment.findUniqueOrThrow({ where: { id: a } })).confirmedAt).not.toBeNull();
  });
  it("撤销的是别的回款、多收不够盖住：盖不住的作废并通知财务，不带客户名", async () => {
    const [a] = await 备(200, 100);
    await 退();
    const r = await 单();
    expect(r.amount).toBe(100);
    expect(await 撤回款(a)).toMatchObject({ ok: true });
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: 退款话.不够盖 });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 财务.id, dedupeKey: { startsWith: "refund-void:" } } });
    expect(n.body).toContain(r.id);
    expect(n.title + n.body).not.toMatch(/编造/);
  });
  it("还盖得住一张：只作废盖不住的那张", async () => {
    const [a] = await 备(100, 100, 100, 100);
    await 退();
    expect(await 单们()).toHaveLength(2);
    await 撤回款(a);
    expect((await 单们()).map((r) => r.status).sort()).toEqual(["已撤回", "待确认"]);
  });
  it("剩下的还盖得住：不动、不通知", async () => {
    const [, , c] = await 备(200, 100, 50);
    await 退();
    await 撤回款(c);
    expect((await 单们()).filter((r) => r.status === "待确认").map((r) => r.amount)).toEqual([100]);
    expect(await 通知数()).toBe(0);
  });
});

describe("退款待办消息", () => {
  it("登记的人自己不收，别的财务收到带编号的链接；确认后标已读", async () => {
    const 财二 = await 造人("fin2", "SALES", "admin");
    开票列表财务.add(财二.id);
    try {
      await setSetting(可标已开票键, [财务.id, 财二.id]); invalidateSettingsCache(); 忘掉企业版范围(); await 开(true);
      const [款] = await 备(300);
      expect(await 以(财务, () => 发起退款(财务, 项目id, { paymentId: 款, amount: 50, currency: "CNY", reason: "编造原因" }, new Date(T0)))).toMatchObject({ ok: true });
      const id = (await 单()).id;
      const 行 = () => prisma.entNotice.findMany({ where: { dedupeKey: `refund-new:${id}` } });
      expect((await 行()).map((n) => [n.userId, n.link, n.readAt])).toEqual([[财二.id, `/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`退款:${id}`)}`, null]]);
      expect(await 确退(id)).toEqual({ ok: true });
      expect((await 行())[0].readAt).not.toBeNull();
    } finally { 开票列表财务.delete(财二.id); }
  });
});

describe("确认退款", () => {
  let 款id = "", 单id = "";
  beforeEach(async () => { [款id] = await 备(300); await 退(); 单id = (await 单()).id; });

  it("只有财务和系统管理员；直接带编号调也拒", async () => {
    for (const u of [销售, 别人]) {
      expect(await 确退(单id, u)).toEqual({ ok: false, error: 退款话.只财务确认 });
      expect(await 作废(单id, u)).toEqual({ ok: false, error: 退款话.只财务作废 });
    }
    expect((await 单()).status).toBe("待确认");
    expect(await 确退(单id, 管)).toEqual({ ok: true });
  });
  it("确认后减实收、不动应收，段跟着退回，到账行不改；写日志、通知负责人不带金额", async () => {
    const 款前 = await prisma.entProjectPayment.findUniqueOrThrow({ where: { id: 款id } });
    const 段前 = await 段们();
    expect((await 看()).已收).toBe(300);
    expect(await 确退(单id)).toEqual({ ok: true });
    expect(await 单()).toMatchObject({ status: "已确认", confirmedById: 财务.id });
    expect((await 看()).已收).toBe(200);
    expect(await 段们()).toEqual(段前);
    expect(await 冲()).toEqual([0, 200]);
    expect(await prisma.entProjectPayment.findUniqueOrThrow({ where: { id: 款id } })).toEqual(款前);
    expect(await 日志数("refund-confirm")).toBe(1);
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 销售.id, dedupeKey: { startsWith: "refund-confirm:" } } });
    expect(n.title + n.body).not.toMatch(/100/);
  });
  it("确认那刻重算：多收不够就拒", async () => {
    await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 50, newCurrency: "CNY", reason: "又加", byUserId: 销售.id } });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1250 } });
    expect(await 确退(单id)).toEqual({ ok: false, error: 退款话.不够 });
    expect((await 单()).status).toBe("待确认");
  });
  it("两人同时点只成一次", async () => {
    const 果 = await Promise.all([确退(单id), 确退(单id, 管)]);
    expect(果.filter((r) => r.ok)).toHaveLength(1);
    expect(await 日志数("refund-confirm")).toBe(1);
  });
  it("作废待确认单：之后确认不了；已确认的作废不了", async () => {
    expect(await 作废(单id)).toEqual({ ok: true });
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: "不退了" });
    expect(await 确退(单id)).toEqual({ ok: false, error: 退款话.处理过 });
    expect(await 作废(单id)).toEqual({ ok: false, error: 退款话.处理过 });
  });
  it("撤销确认退款只给系统管理员，原因必填；撤完回到待确认、实收加回", async () => {
    const 键 = `refund-new:${单id}`;
    await 种消息(财务.id, 键);
    await 确退(单id);
    expect(await 读了(键)).toEqual([true]);
    for (const u of [财务, 销售]) expect(await 撤退(单id, u)).toEqual({ ok: false, error: 退款话.只管理员撤 });
    expect(await 读了(键)).toEqual([true]); // 没撤成：不动
    expect(await 以(管, () => 撤销退款确认(单id, " "))).toEqual({ ok: false, error: 退款话.要原因 });
    expect(await 撤退(单id)).toEqual({ ok: true });
    expect(await 单()).toMatchObject({ status: "待确认", confirmedById: null, confirmedAt: null });
    expect((await 看()).已收).toBe(300);
    expect(await 日志数("refund-revoke")).toBe(1);
    expect(await 读了(键)).toEqual([false]);
  });
  it("撤销确认：收到过「已确认」的人再收一条、带项目名和原因，旧的收掉；再确认、再撤各算各的（T-1545）", async () => {
    const 名 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).name;
    const 收 = (头: string) => prisma.entNotice.findMany({ where: { userId: 销售.id, dedupeKey: { startsWith: 头 } }, orderBy: { createdAt: "asc" } });
    await 确退(单id);
    expect((await 收("refund-confirm:"))[0].title).toContain(名);
    expect(await 收("refund-unconfirm:")).toHaveLength(0);
    expect(await 撤退(单id)).toEqual({ ok: true });
    const 改 = await 收("refund-unconfirm:");
    expect(改).toHaveLength(1);
    expect(改[0].title).toContain(名);
    expect(改[0].body).toContain("原因：");
    expect((await 收("refund-confirm:")).every((n) => n.readAt)).toBe(true);
    expect(await 确退(单id)).toEqual({ ok: true });
    expect((await 收("refund-confirm:")).filter((n) => !n.readAt)).toHaveLength(1);
    expect(await 撤退(单id)).toEqual({ ok: true });
    expect(await 收("refund-unconfirm:")).toHaveLength(2);
  });
  it("总开关关着：三个动作都拒；撤销回款确认照旧，不碰退款单", async () => {
    await 开(undefined);
    for (const r of [await 确退(单id), await 作废(单id), await 撤退(单id)]) expect(r).toEqual({ ok: false, error: 退款话.关着 });
    expect(await 撤回款(款id)).toMatchObject({ ok: true });
    expect((await 单()).status).toBe("待确认");
  });
});

describe("看不到项目的财务办已经交到手里的单", () => {
  /** 在财务名单里、业务角色是销售：打不开别人的项目 */
  let 外财: 人;
  beforeEach(async () => {
    外财 = await 造人("fin2", "SALES", "sales");
    开票列表财务.add(外财.id);
    await setSetting(可标已开票键, [财务.id, 外财.id]);
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    忘掉企业版范围();
    expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
  });
  afterEach(() => { 开票列表财务.delete(外财.id); });

  const 备单 = async () => { await 备(300); expect(await 退()).toEqual({ ok: true }); return (await 单()).id; };

  it("确认退款：成，状态已确认，付款阶段冲抵跟着减", async () => {
    const id = await 备单();
    const 前 = await 冲();
    await prisma.entPaymentAlloc.deleteMany({ where: { projectId: 项目id } }); // 清掉再看确认之后有没有重冲回来
    expect(await 确退(id, 外财)).toEqual({ ok: true });
    expect(await 单()).toMatchObject({ status: "已确认", confirmedById: 外财.id });
    expect(await 冲()).toEqual(前);
    expect(前.reduce((a, b) => a + b, 0)).toBe(200);
  });
  it("退回：成，登记人收到通知", async () => {
    const id = await 备单();
    expect(await 以(外财, () => 退回退款Action(id, "账号不对"))).toEqual({ ok: true });
    expect(await 单()).toMatchObject({ status: "已退回", returnReason: "账号不对" });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 财务.id, dedupeKey: `refund-return:${id}` } });
    expect(n.body).toContain("账号不对");
    expect(n.link).toBe(`/projects/${项目id}?card=project-refund#project-refund`);
  });
  it("财务作废：登记人收到通知，带原因、点了到退款卡（T-1626）", async () => {
    const 名 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).name;
    const id = await 备单();
    expect(await 作废(id, 外财)).toMatchObject({ ok: true });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 财务.id, dedupeKey: `refund-voided:${id}` } });
    expect(n.title).toContain(名); expect(n.body).toContain("不退了");
    expect(n.link).toBe(`/projects/${项目id}?card=project-refund#project-refund`);
  });
  it("财务作废自己登记的：不给自己发（T-1626）", async () => {
    const id = await 备单();
    expect(await 作废(id, 财务)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { dedupeKey: `refund-voided:${id}` } })).toBe(0);
  });
  it("财务作废时登记的人已停用：不给 TA 发（T-1626）", async () => {
    const id = await 备单();
    await prisma.entRefund.update({ where: { id }, data: { byUserId: 别人.id } });
    await prisma.user.update({ where: { id: 别人.id }, data: { active: false } });
    expect(await 作废(id, 外财)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { dedupeKey: `refund-voided:${id}` } })).toBe(0);
  });
  it("财务作废时登记的人已经不管这个项目：不带项目名、原因和链接（T-1626）", async () => {
    const id = await 备单();
    const 名 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).name;
    await prisma.entRefund.update({ where: { id }, data: { byUserId: 别人.id } });
    expect(await 作废(id, 外财)).toMatchObject({ ok: true });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 别人.id, dedupeKey: `refund-voided:${id}` } });
    expect(`${n.title}${n.body}`).not.toContain(名); expect(`${n.title}${n.body}`).not.toContain("不退了");
    expect(n.link).toBeNull();
  });
  it("退回时登记的人已经不管这个项目：照样告诉一声，不带项目名、原因和链接（T-1545）", async () => {
    const id = await 备单();
    const 名 = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).name;
    await prisma.entRefund.update({ where: { id }, data: { byUserId: 别人.id } });
    expect(await 以(外财, () => 退回退款Action(id, "账号不对"))).toEqual({ ok: true });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 别人.id, dedupeKey: `refund-return:${id}` } });
    expect(`${n.title}${n.body}`).not.toContain(名);
    expect(`${n.title}${n.body}`).not.toContain("账号不对");
    expect(n.link).toBeNull();
  });
  it("确认到账：冲抵表有这一笔", async () => {
    expect(await 存([{ name: "全款", amount: 1000 }])).toEqual({ ok: true });
    const a = await 到账(400);
    expect(await 以(外财, () => 确认回款(外财, a, new Date(T0), "cash"))).toMatchObject({ ok: true });
    expect(await prisma.entPaymentAlloc.findMany({ where: { paymentId: a } })).toMatchObject([{ projectId: 项目id, amount: 400 }]);
  });
  it("应收变了以后跟着调平：阶段合计跟到新应收", async () => {
    expect(await 存([{ name: "全款", amount: 1000 }])).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1200 } });
    await 以(外财, () => 调平付款阶段(外财, 项目id));
    expect((await 金额()).reduce((a, b) => a! + b!, 0)).toBe(1200);
  });
  it("放行发货、批量放行：成", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    expect(await 存([{ name: "全款", amount: 1000 }])).toEqual({ ok: true });
    await 记款(1000, null);
    expect(await 以(销售, () => 需要发货(销售, 项目id, { content: "编造的货", method: "自提", receiverName: "编造收货", receiverPhone: "13800000002", expectedDay: "" }, new Date(T0)))).toMatchObject({ ok: true });
    const 货 = () => prisma.entShipment.findFirstOrThrow({ where: { projectId: 项目id } });
    let h = await 货();
    if (h.status !== "待放行") { expect(await 以(管, () => 货已备好(管, h.id, 内容版本(h), new Date(T0)))).toMatchObject({ ok: true }); h = await 货(); }
    expect(await 以(别人, () => 放行发货(别人, h.id, { verdict: "同意", version: 内容版本(h) }, new Date(T0)))).toMatchObject({ ok: false });
    expect((await 货()).verdict).toBeNull();
    expect(await 以(外财, () => 批量放行(外财, [{ id: h.id, version: 内容版本(h) }], new Date(T0)))).toEqual([expect.objectContaining({ id: h.id, ok: true })]);
    expect(await 货()).toMatchObject({ status: "已放行", verdictById: 外财.id });
  });
  it("名单外的销售：照旧拒，库里不变", async () => {
    const id = await 备单();
    expect(await 确退(id, 别人)).toEqual({ ok: false, error: 退款话.只财务确认 });
    expect(await 以(别人, () => 退回退款Action(id, "不行"))).toMatchObject({ ok: false });
    expect(await 单()).toMatchObject({ status: "待确认" });
  });
  it("直接拿项目号登记退款、改付款阶段：照旧拒", async () => {
    await 备(300);
    expect(await 以(外财, () => 发起退款(外财, 项目id, {}, new Date(T0)))).toMatchObject({ ok: false });
    const r = await 以(外财, () => 存阶段直接(外财, 项目id, [{ name: "改过", amount: 1200 }], { 现在: new Date(T0) })).catch((e: Error) => ({ ok: false, error: e.message }));
    expect(r).toMatchObject({ ok: false });
    expect((await 单们()).length).toBe(0);
    expect((await 段们()).some((s) => s.name === "改过")).toBe(false);
  });
});
