/**
 * T-1386 客户退回记一笔；已交付的能补发：情况表一格一条。
 */
import { 去编号 } from "./helpers/strip-ids";
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/packs/finance/lib/board/write", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/write")>();
  const 插队 = async () => { const f = 写前.fn; 写前.fn = null; await f?.(); };
  return {
    ...m,
    按身份写: async (...a: Parameters<typeof m.按身份写>) => { await 插队(); return m.按身份写(...a); },
    按单办: async (...a: Parameters<typeof m.按单办>) => { await 插队(); return m.按单办(...a); },
  };
});
/** 客户退回写库走这个口：同样能在写之前插一步 */
vi.mock("@/lib/team-scope", async (orig) => {
  const m = await orig<typeof import("@/lib/team-scope")>();
  return { ...m, 系统写: (async (fn: () => Promise<unknown>) => { const f = 写前.fn; 写前.fn = null; await f?.(); return m.系统写(fn); }) as typeof m.系统写 };
});
/** 「以他人视角看」 */
const 看别人 = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/enterprise/view-as", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图中跳过: async () => 看别人.on || m.视图中跳过() };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 撤销已发货, 撤发话 } from "@/packs/finance/lib/board/shipment-unship";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 读组织 } from "@/lib/enterprise/org";
import { 岗位发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 读发货卡 } from "@/packs/finance/lib/board/shipment-card";
/** 现取：在没改的源码上跑时，补发那几格照样能红在自己身上 */
const 客户退回 = async (...a: Parameters<typeof import("@/packs/finance/lib/board/shipment-return").客户退回>) => (await import("@/packs/finance/lib/board/shipment-return")).客户退回(...a);

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 主管: 人, 财务: 人, 生产: 人, 发运: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };

const 表单 = (补: Record<string, unknown> = {}) => ({ expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套", ...补 });
const 申请 = (u: 人 = 销售, 补: Record<string, unknown> = {}) => 以(u, () => 货.需要发货(u, 项目id, 表单(补), T0));
const 申请好 = async (补: Record<string, unknown> = {}) => { const r = await 申请(销售, 补); if (!r.ok) throw new Error(r.error); return r.id; };
const 单 = (id: string) => 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } }));
const 项 = () => 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }));
const 版 = async (id: string) => 内容版本(await 单(id));
const 备好 = async (id: string, u: 人 = 生产) => { const x = await 看全部(() => prisma.entShipment.findUnique({ where: { id } })); const version = x ? 内容版本(x) : ""; return 以(u, () => 货.货已备好(u, id, version, T0)); };
/** 默认带上页面看到的那一版、判不了时的确认（T-1056 修审：没付款阶段的单张同意要带确认） */
const 放行 = async (id: string, x: Record<string, unknown> = { verdict: "同意" }, u: 人 = 财务) => { const version = await 版(id); return 以(u, () => 货.放行发货(u, id, { version, confirmUnjudged: true, ...x }, T0)); };

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  主管 = await 造人("m1", "测试主管", "SALES", "manager");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
  await 开(true);
});

const 成 = (r: { ok: boolean; error?: string }) => { expect(r.error).toBeUndefined(); expect(r.ok).toBe(true); };
const 发 = async (id: string) => { 成(await 备好(id)); 成(await 放行(id)); 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号1" }, T0))); };
const 发一张 = async () => { const id = await 申请好(); await 发(id); return id; };
const 签 = (id: string, u: 人 = 销售) => 以(u, () => 货.签收(u, id, T0));
const 退 = (id: string, 因: string | null = "客户拒收", u: 人 = 销售) => 以(u, () => 客户退回(u, id, 因, T0));
/** 动钱和节点的那几项：退回、补发前后都不该变 */
const 账 = async () => { const p = await 项(); return { node: p.node, result: p.result, closedAt: p.closedAt, amount: p.amount, 应收: (await 看全部(() => prisma.entPaymentStage.findMany({ orderBy: { id: "asc" } }))).map((x) => ({ ...x, updatedAt: null })), 到账: await 看全部(() => prisma.entProjectPayment.findMany()), 冲账: await 看全部(() => prisma.entPaymentAlloc.findMany()), 提成: await 看全部(() => prisma.entCommissionSplit.findMany()) }; };
const 建段 = (补: Record<string, unknown> = {}) => 看全部(() => 系统写(() => prisma.entPaymentStage.create({ data: { projectId: 项目id, currency: "CNY", name: "发货款", percent: 50, triggerEvent: "发货", ...补 } })));
/** 应收段、一笔已确认到账（冲在另一段上，发货段留给撤发货去动）、一行提成 */
const 造账 = async () => {
  await 建段();
  const 预 = await 建段({ name: "预付款", triggerEvent: "签约" });
  await 看全部(() => 系统写(async () => {
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, amount: 5000, currency: "CNY", confirmedAt: T0 } });
    await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 预.id, amount: 5000 } });
    await prisma.entCommissionSplit.create({ data: { projectId: 项目id, userId: 销售.id, percent: 100, setById: 管.id } });
  }));
};
const 应收日 = async () => (await 看全部(() => prisma.entPaymentStage.findFirstOrThrow({ where: { name: "发货款" } }))).eventAt?.getTime() ?? null;
const 后 = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const 发于 = async (t: Date) => { const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id)); 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号" + t.getTime() }, t))); return id; };
const 撤 = async (id: string) => 成(await 以(发运, () => 撤销已发货(发运, id, T0)));
const 待办号 = async () => (await 以(发运, async () => 岗位发货单们("发运", 发运, await 读组织()))).map((x) => x.id);
const 已签 = async () => (await 项()).logisticsStatus === "已签收";
const 交付 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { node: "已交付", result: "成功交付", closedAt: T0 } }));
const 退志 = () => 看全部(() => prisma.auditLog.count({ where: { action: "shipment", entityId: 项目id, summary: { contains: "客户退回" } } }));
const 卡 = (u: 人 = 销售) => 以(u, () => 读发货卡(u as never, 项目id));

describe("客户退回", () => {
  it("已发货没签收：记得上，原因显示，单子状态和应收不动", async () => {
    await 造账();
    const id = await 发一张(); const 前 = await 账();
    成(await 退(id));
    expect(await 单(id)).toMatchObject({ status: "已发货", returnReason: "客户拒收", returnedById: 销售.id });
    expect(JSON.stringify(await 卡())).toContain("客户拒收");
    expect(await 账()).toEqual(前);
    expect((await 签(id)).ok).toBe(false);
    expect((await 以(销售, () => 撤销已发货(销售, id, T0))).ok).toBe(false);
  });
  it("已签收后退货：状态仍是已签收", async () => {
    await 造账();
    const id = await 发一张(); 成(await 签(id)); const 前 = await 账();
    成(await 退(id));
    expect((await 单(id)).status).toBe("已签收");
    expect(await 账()).toEqual(前);
  });
  it("还没发出的单拒，卡片也不给按钮", async () => {
    const id = await 申请好();
    expect((await 退(id)).ok).toBe(false);
    expect(JSON.stringify(await 卡())).not.toContain('"可记退回":true');
  });
  it("原因空着拒", async () => {
    const id = await 发一张();
    expect((await 退(id, "  ")).ok).toBe(false);
    expect((await 单(id)).returnedAt).toBeNull();
  });
  it("记错了去掉，这批又能签收", async () => {
    const id = await 发一张(); 成(await 退(id)); 成(await 退(id, null));
    expect(await 单(id)).toMatchObject({ returnedAt: null, returnedById: null, returnReason: null });
    成(await 签(id));
    expect(await 已签()).toBe(true);
  });
  it("第一批退回再提一张：能提、单数加一；退回那批不占签收，补发签了项目写已签收", async () => {
    const 一 = await 发一张(); 成(await 退(一));
    const 二 = await 发一张();
    expect(await 看全部(() => prisma.entShipment.count())).toBe(2);
    成(await 签(二));
    expect(await 已签()).toBe(true);
  });
  it("补发先签收、后记第一批退回：记那一刻就补记已签收", async () => {
    const 一 = await 发一张(); const 二 = await 发一张(); 成(await 签(二));
    expect(await 已签()).toBe(false);
    成(await 退(一));
    expect(await 已签()).toBe(true);
  });
  it("只有一批、退回了，项目不因此已签收", async () => {
    成(await 退(await 发一张()));
    expect(await 已签()).toBe(false);
  });
  it("退回和签收同时点：只成一个", async () => {
    const id = await 发一张();
    写前.fn = () => 签(id);
    expect((await 退(id)).ok).toBe(false);
    expect(await 单(id)).toMatchObject({ status: "已签收", returnReason: null });
  });
  it("回包丢了再点一次：算成，只有一条日志", async () => {
    const id = await 发一张(); 成(await 退(id)); 成(await 退(id));
    expect(await 退志()).toBe(1);
  });
  it("换了负责人：新负责人能记、能补发，原负责人不能", async () => {
    const id = await 发一张();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 别的销售.id } }));
    await 看全部(() => prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 别的销售.id } }));
    忘掉企业版范围();
    expect((await 退(id)).ok).toBe(false);
    expect((await 申请(销售)).ok).toBe(false);
    成(await 退(id, "客户拒收", 别的销售));
    成(await 申请(别的销售));
  });
  it("负责人停用：系统管理员能记退回", async () => {
    const id = await 发一张();
    expect((await 退(id, "客户拒收", 管)).ok).toBe(false);
    await prisma.user.update({ where: { id: 销售.id }, data: { active: false } });
    忘掉企业版范围();
    成(await 退(id, "客户拒收", 管));
  });
  it("项目进了公海：负责人两样都办不了", async () => {
    const id = await 发一张();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { pooledAt: T0 } }));
    忘掉企业版范围();
    expect((await 退(id)).ok).toBe(false);
    expect((await 申请(销售)).ok).toBe(false);
  });
  it("发运、生产：记不了，单子读法里没有金额和按钮", async () => {
    const id = await 发一张();
    for (const u of [发运, 生产]) {
      expect((await 退(id, "客户拒收", u)).ok).toBe(false);
      const 看到 = 去编号(await 以(u, async () => 岗位发货单们(u === 生产 ? "生产" : "发运", u, await 读组织())));
      expect(看到).not.toContain("10000");
      expect(看到).not.toContain("可记退回");
    }
  });
  it("切换视图时拒", async () => {
    const id = await 发一张(); 看别人.on = true;
    expect((await 退(id)).ok).toBe(false);
    看别人.on = false;
    expect((await 单(id)).returnedAt).toBeNull();
  });
});

describe("已交付的补发", () => {
  it("能提，到财务待放行，发运单据读法里照常出现", async () => {
    await 发一张(); await 交付();
    const r = await 申请(); 成(r);
    const 新 = (r as { id: string }).id;
    expect((await 单(新)).status).toBe("待备货");
    expect(JSON.stringify(await 以(生产, async () => 岗位发货单们("生产", 生产, await 读组织())))).toContain(新);
    成(await 备好(新));
    expect((await 单(新)).status).toBe("待放行");
  });
  it("撤回放行、取消：节点、结局、应收日不变", async () => {
    await 造账();
    await 发一张(); await 交付(); const 前 = await 账();
    const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id));
    成(await 以(销售, () => 货.撤回发货(销售, id, "编造原因", T0)));
    expect(await 账()).toEqual(前);
    const 二 = await 申请好();
    成(await 以(销售, () => 货.取消发货(销售, 二, "编造原因", T0)));
    expect(await 账()).toEqual(前);
  });
  it("发货并签收、撤发货：节点、结局、应收日、提成不变", async () => {
    await 造账();
    await 发一张(); await 交付(); const 前 = await 账();
    const id = await 发一张();
    成(await 以(发运, () => 撤销已发货(发运, id, T0)));
    expect(await 账()).toEqual(前);
    成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号1" }, T0)));
    成(await 签(id));
    expect(await 账()).toEqual(前);
  });
  it("交付前两批：应收日按最后一批（E-1703），撤第二批退回第一批", async () => {
    await 建段(); const 一 = await 发于(T0); const 二 = await 发于(后(1)); await 交付(); expect(await 应收日()).toBe(后(1).getTime());
    await 撤(二); expect(await 应收日()).toBe(T0.getTime());
  });
  it("交付后补发一批，撤第一批：应收日改到补发那批", async () => {
    await 建段(); const 一 = await 发于(T0); await 交付(); await 发于(后(2));
    await 撤(一); expect(await 应收日()).toBe(后(2).getTime());
  });
  it("只有一批，撤掉：应收日清空", async () => {
    await 建段(); const 一 = await 发于(T0); await 交付();
    await 撤(一); expect(await 应收日()).toBeNull();
  });
  it("应收日财务手改过：撤第一批不覆盖", async () => {
    await 建段(); const 一 = await 发于(T0); await 发于(后(1)); await 交付();
    await 看全部(() => 系统写(() => prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { dueManual: true, dueAt: 后(9) } })));
    await 撤(一);
    expect(await 看全部(() => prisma.entPaymentStage.findFirstOrThrow())).toMatchObject({ eventAt: 后(1), dueAt: 后(9) });
  });
  it("第一批退回、没撤：应收日不动", async () => {
    await 建段(); const 一 = await 发于(T0); await 交付(); 成(await 退(一)); await 发于(后(2));
    expect(await 应收日()).toBe(T0.getTime());
  });
  it("退回的已发货单不挂发运待办，去掉退回又回来", async () => {
    const id = await 发一张(); expect(await 待办号()).toContain(id);
    成(await 退(id)); expect(await 待办号()).not.toContain(id);
    成(await 退(id, null)); expect(await 待办号()).toContain(id);
  });
  it("丢单、取消的照旧拒", async () => {
    for (const result of ["丢单", "取消"]) {
      await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { result, closedAt: T0 } }));
      expect((await 申请()).ok).toBe(false);
    }
  });
});

const 段 = (name: string) => 看全部(() => prisma.entPaymentStage.findFirstOrThrow({ where: { name } }));
const 冲 = async (name: string, amount: number) => { const s = await 段(name); await 看全部(() => 系统写(async () => { const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, amount, currency: "CNY", confirmedAt: T0 } }); await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: s.id, amount } }); })); };
describe("已交付的单撤了再发记应收日，进度条跳过退回批次（T-1386-五四）", () => {
  const 进度 = async () => { const { 读发货进度 } = await import("@/packs/finance/lib/board/ship-steps"); return 以(销售, () => 读发货进度(销售 as never, 项目id, 后(5))); };
  const 重发 = (id: string, t: Date) => 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号9" }, t));

  it("唯一一批撤回后同一张重发：应收日＝重发那天，签收后不变", async () => {
    await 建段(); const 一 = await 发于(T0); await 交付(); await 撤(一);
    expect(await 应收日()).toBeNull();
    成(await 重发(一, 后(3))); expect(await 应收日()).toBe(后(3).getTime());
    成(await 签(一)); expect(await 应收日()).toBe(后(3).getTime());
  });
  it("取消后另提一张再发：应收日＝那张的发货日", async () => {
    await 建段(); const 一 = await 发于(T0); await 交付(); await 撤(一);
    成(await 以(销售, () => 货.取消发货(销售, 一, "编造原因", T0)));
    const 新 = await 申请好(); if ((await 单(新)).status === "待备货") 成(await 备好(新));
    成(await 放行(新)); 成(await 重发(新, 后(4)));
    expect(await 应收日()).toBe(后(4).getTime());
  });
  it("段上日子财务手改过、那段已收齐：重发都不覆盖", async () => {
    await 建段({ name: "手改段" }); await 建段({ name: "收齐段", amount: 1000 }); await 建段();
    const 一 = await 发于(T0); await 交付(); await 冲("收齐段", 1000);
    await 看全部(() => 系统写(() => prisma.entPaymentStage.updateMany({ where: { name: "手改段" }, data: { dueManual: true, dueAt: 后(9) } })));
    const 读 = async () => (await Promise.all(["手改段", "收齐段"].map(段))).map((x) => ({ ...x, updatedAt: null, ...(x.dueManual ? { eventAt: null } : {}) })); // 手填的守住应收日，起算那天照跟发货走
    const 前 = await 读();
    await 撤(一); 成(await 重发(一, 后(3)));
    expect(await 读()).toEqual(前);
    expect(await 应收日()).toBe(后(3).getTime());
  });
  it("没撤过、补发一批：应收日不动", async () => {
    await 建段(); await 发于(T0); await 交付(); const 二 = await 发于(后(2)); 成(await 签(二));
    expect(await 应收日()).toBe(T0.getTime());
  });
  it("第一批退回、补发在路上和签收后：进度条写补发那批", async () => {
    const 一 = await 发一张(); 成(await 退(一)); const 二 = await 发一张();
    expect(await 进度()).toMatchObject({ 批: 2, 当前: 4, 话: expect.stringContaining("等签收") });
    成(await 签(二));
    expect(await 进度()).toMatchObject({ 批: 2, 当前: null });
  });
  it("只有一批且退回：写「客户已退回」；去掉退回恢复等签收", async () => {
    const 一 = await 发一张(); 成(await 退(一));
    expect(await 进度()).toMatchObject({ 话: "客户已退回" });
    成(await 退(一, null));
    expect(await 进度()).toMatchObject({ 话: expect.stringContaining("等签收") });
  });
  it("已交付、没有结案日：撤回交付前放行的单拒「先把进程改回去」", async () => {
    const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id));
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { node: "已交付", result: "成功交付", closedAt: null } }));
    expect(await 以(销售, () => 货.撤回发货(销售, id, "编造原因", T0))).toEqual({ ok: false, error: "先把进程改回去" });
    expect((await 单(id)).status).toBe("已放行");
  });
});
