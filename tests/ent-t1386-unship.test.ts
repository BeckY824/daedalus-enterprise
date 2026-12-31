/**
 * T-1386 「已发货」点错，签收前撤回：情况表一格一条。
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
});
afterEach(() => { 看别人.on = false; 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 时 = 3_600_000, 天 = 86_400_000;
const 过 = (ms: number) => new Date(T0.getTime() + ms);
let 发运二: 人, 段id: string;
const 名单 = async (ids: string[]) => { await setSetting(指定人键, { 生产: [生产.id], 发运: ids }); 刷(); await 载入能力开关(); };
/** 一批走到已放行 */
const 到放行 = async () => {
  const id = await 申请好();
  expect((await 备好(id)).ok).toBe(true);
  expect((await 放行(id)).ok).toBe(true);
  return id;
};
const 发 = (id: string, ms = 0, u: 人 = 发运, 号 = "编造单号甲") => 以(u, () => 货.点已发货(u, id, { trackingNo: 号 }, 过(ms)));
const 撤 = (id: string, u: 人 = 发运, ms = 时) => 以(u, () => 撤销已发货(u, id, 过(ms)));
const 签 = (id: string, ms = 2 * 时) => 以(销售, () => 货.签收(销售, id, 过(ms)));
const 取消 = (id: string) => 以(销售, () => 货.取消发货(销售, id, "不发了", T0));
const 段 = () => 看全部(() => prisma.entPaymentStage.findUniqueOrThrow({ where: { id: 段id } }));
const 物流 = async () => { const p = await 项(); return { logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo }; };
const 通知 = (u: 人 = 销售) => prisma.entNotice.findMany({ where: { userId: u.id, title: { contains: "发货撤回了" } } });
const 发了通知 = () => prisma.entNotice.findMany({ where: { userId: 销售.id, dedupeKey: { startsWith: "ship-shipped:" } } });
const 日志 = async () => (await 看全部(() => prisma.auditLog.findMany({ where: { action: "shipment", entityId: 项目id }, select: { summary: true } }))).map((x) => x.summary);
/** 已发的一批；返回发之前项目上的物流 */
const 发好 = async () => { const id = await 到放行(); const 原 = await 物流(); expect((await 发(id)).ok).toBe(true); return { id, 原 }; };
/** 第一批 T0 发出，第二批 T0+1 天发出 */
const 两批 = async () => {
  const 一 = await 发好();
  const 中 = await 物流();
  const 二 = await 到放行();
  expect((await 发(二, 天, 发运, "编造单号乙")).ok).toBe(true);
  return { 一: 一.id, 二, 原: 一.原, 中 };
};
const 没撤动 = async (id: string) => {
  expect(await 单(id)).toMatchObject({ status: "已发货", shippedById: 发运.id, shippedAt: T0 });
  expect((await 段()).eventAt).toEqual(T0);
  expect(await 通知()).toHaveLength(0);
};

beforeEach(async () => {
  await 开(true);
  发运二 = await 造人("y2", "测试发运乙", "SALES", "sales");
  await 名单([发运.id, 发运二.id]);
  段id = (await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "尾款", amount: 100, currency: "CNY", triggerEvent: "发货", days: 10, dayKind: "自然日", source: "手填" } })).id;
});

describe("撤回已发货", () => {
  it("点的人撤：回已安排，单号还在，物流和应收日收回，负责人一条通知", async () => {
    const { id, 原 } = await 发好();
    expect((await 段()).eventAt).toEqual(T0);
    expect(await 撤(id)).toEqual({ ok: true });
    expect(await 单(id)).toMatchObject({ status: "已安排", shippedById: null, shippedAt: null, trackingNo: "编造单号甲" });
    expect(await 物流()).toEqual(原);
    expect(await 段()).toMatchObject({ eventAt: null, dueAt: null });
    expect(await 通知()).toHaveLength(1);
    expect((await 发了通知()).every((n) => n.readAt)).toBe(true);
  });

  it("隔了几天、没签收还能撤", async () => {
    const { id } = await 发好();
    expect(await 撤(id, 发运, 5 * 天)).toEqual({ ok: true });
  });

  it("系统管理员撤别人点的：日志写代办", async () => {
    const { id } = await 发好();
    expect(await 撤(id, 管)).toEqual({ ok: true });
    expect((await 日志()).some((s) => s.includes("撤回了已发货（系统管理员代办）"))).toBe(true);
  });

  it("发运名单里另一个人、负责人直接调接口：拒", async () => {
    const { id } = await 发好();
    expect(await 撤(id, 发运二)).toEqual({ ok: false, error: 撤发话.只本人 });
    expect((await 撤(id, 销售)).ok).toBe(false);
    await 没撤动(id);
  });

  it("点的人移出发运名单：本人不能撤，系统管理员能", async () => {
    const { id } = await 发好();
    await 名单([发运二.id]);
    expect((await 撤(id)).ok).toBe(false);
    await 没撤动(id);
    expect(await 撤(id, 管)).toEqual({ ok: true });
  });

  it("已签收：拒", async () => {
    const { id } = await 发好();
    expect((await 签(id)).ok).toBe(true);
    expect(await 撤(id, 发运, 3 * 时)).toEqual({ ok: false, error: 撤发话.签收了 });
    expect((await 单(id)).status).toBe("已签收");
  });

  it("撤回查完还没写时签收先到：撤回提示签收了，应收日和单子对得上", async () => {
    const { id } = await 发好();
    写前.fn = () => 签(id);
    expect(await 撤(id)).toEqual({ ok: false, error: 撤发话.签收了 });
    expect((await 单(id)).status).toBe("已签收");
    expect((await 段()).eventAt).toEqual(T0);
    expect(await 通知()).toHaveLength(0);
  });

  it("撤回先成、签收后到：签收被拒", async () => {
    const { id } = await 发好();
    expect((await 撤(id)).ok).toBe(true);
    expect((await 签(id)).ok).toBe(false);
    expect((await 单(id)).status).toBe("已安排");
    expect((await 段()).eventAt).toBeNull();
  });

  it("回包丢了再点一次（含同时重发）：算成，不发第二条通知", async () => {
    const { id } = await 发好();
    写前.fn = () => 撤(id);
    expect(await 撤(id)).toEqual({ ok: true });
    expect(await 撤(id, 发运, 2 * 时)).toEqual({ ok: true });
    expect(await 通知()).toHaveLength(1);
  });

  it("撤回后重新点已发货：应收日按新时刻，负责人又收到一条", async () => {
    const { id } = await 发好();
    expect((await 撤(id)).ok).toBe(true);
    expect((await 发(id, 天)).ok).toBe(true);
    expect((await 段()).eventAt).toEqual(过(天));
    expect(await 发了通知()).toHaveLength(2);
  });

  it("撤第二批、第一批在外：应收日不动，物流回到第一批的", async () => {
    const { 二, 中 } = await 两批();
    expect(await 撤(二, 发运, 天 + 时)).toEqual({ ok: true });
    expect((await 段()).eventAt).toEqual(T0);
    expect(await 物流()).toEqual(中);
  });

  it("先撤第一批再撤第二批：物流先不动、应收日按第二批重记；取消第一批后撤第二批，回到发货前", async () => {
    const { 一, 二, 原 } = await 两批();
    const 现 = await 物流();
    expect(await 撤(一, 发运, 天 + 时)).toEqual({ ok: true });
    expect(await 物流()).toEqual(现);
    expect((await 段()).eventAt).toEqual(过(天));
    const 挡 = await 撤(二, 发运, 天 + 2 * 时);
    expect(挡).toMatchObject({ ok: false });
    expect((挡 as { error: string }).error).toContain("批，再撤这一批");
    expect((await 取消(一)).ok).toBe(true);
    expect(await 撤(二, 发运, 天 + 3 * 时)).toEqual({ ok: true });
    expect(await 物流()).toEqual(原);
    expect((await 段()).eventAt).toBeNull();
  });

  it("第二批还没发出：撤第一批被拒，说先取消第 2 批", async () => {
    const { id } = await 发好();
    await 申请好();
    expect(await 撤(id)).toEqual({ ok: false, error: "先取消第 2 批，再撤这一批" });
    await 没撤动(id);
  });

  it("查完之后别人刚提了下一批：唯一索引拦下，回同一句", async () => {
    const { id } = await 发好();
    写前.fn = () => 申请好();
    expect(await 撤(id)).toEqual({ ok: false, error: "先取消第 2 批，再撤这一批" });
    await 没撤动(id);
  });

  it.each([["手改过应收日", "手改"], ["那段收过款", "收款"]])("%s：应收日不动，撤回照成，有提示", async (_, 哪) => {
    const { id } = await 发好();
    if (哪 === "手改") await prisma.entPaymentStage.update({ where: { id: 段id }, data: { dueManual: true } });
    else {
      const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, currency: "CNY", amount: 5 } });
      await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 段id, amount: 5 } });
    }
    expect(await 撤(id)).toEqual({ ok: true, 提示: 撤发话.应收没动 });
    expect((await 段()).eventAt).toEqual(T0);
    expect((await 单(id)).status).toBe("已安排");
  });

  it("发货后手改过物流状态：不还原，有提示", async () => {
    const { id } = await 发好();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { logisticsStatus: "编造状态" } }));
    expect(await 撤(id)).toEqual({ ok: true, 提示: 货.发货话.物流改过 });
    expect((await 项()).logisticsStatus).toBe("编造状态");
  });

  it("上线前点的（没有记号）：物流不动，有提示", async () => {
    const { id } = await 发好();
    const 现 = await 物流();
    await 看全部(() => prisma.auditLog.deleteMany({ where: { action: "shipment-shipped-before" } }));
    expect(await 撤(id)).toEqual({ ok: true, 提示: 货.发货话.物流改过 });
    expect(await 物流()).toEqual(现);
  });

  it("放行时推的节点，撤回不退掉", async () => {
    await setSetting("orgRules", { 节点推进: { 开: true, 必填: { 生产备货: ["已备货"], 物流运输: ["已签收"] }, 生效时刻: new Date(1).toISOString(), 范围: "全部" } }); 刷(); await 载入能力开关();
    const id = await 到放行();
    const 前 = (await 项()).node;
    expect(前).toBe("物流运输");
    expect((await 发(id)).ok).toBe(true);
    expect((await 撤(id)).ok).toBe(true);
    expect((await 项()).node).toBe(前);
  });

  it("换了负责人：通知给现在的", async () => {
    const { id } = await 发好();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 别的销售.id } }));
    expect((await 撤(id)).ok).toBe(true);
    expect(await 通知(别的销售)).toHaveLength(1);
    expect(await 通知()).toHaveLength(0);
  });

  it.each([["项目已取消", { result: "取消" }], ["项目退出订单阶段", { phase: "商机" }]])("%s：拒", async (_, data) => {
    const { id } = await 发好();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data }));
    expect((await 撤(id)).ok).toBe(false);
    expect((await 单(id)).status).toBe("已发货");
  });

  it("提示和报错里不出现金额", async () => {
    const { id } = await 发好();
    await prisma.entPaymentStage.update({ where: { id: 段id }, data: { dueManual: true } });
    const 返 = [await 撤(id, 发运二), await 撤(id), await 通知()];
    expect(去编号(返)).not.toMatch(/金额|欠|合同|10000|amount|contract/i);
  });

  it("切换视图时：拒", async () => {
    const { id } = await 发好();
    看别人.on = true;
    expect(await 撤(id)).toEqual({ ok: false, error: "切换视图时不能撤销" });
    看别人.on = false;
    await 没撤动(id);
  });

  it("随机顺序发、撤两批：不抛错，状态、应收日对得上；全撤回后物流回到发货前", async () => {
    let 种 = 7;
    const 掷 = (n: number) => (种 = (种 * 48271) % 2147483647) % n;
    const 一 = await 到放行();
    const 原 = await 物流();
    const 批 = [一];
    let ms = 0;
    for (let k = 0; k < 24; k++) {
      ms += 时;
      const i = 掷(批.length);
      if (批.length === 1 && 掷(3) === 0 && (await 单(一)).status === "已发货") { 批.push(await 到放行()); continue; }
      const s = (await 单(批[i])).status;
      if (s === "已发货") await 撤(批[i], 发运, ms);
      else if (s !== "已取消") await 发(批[i], ms, 发运, `编造单号${i}`);
      const 在发 = (await Promise.all(批.map(单))).filter((x) => x.status === "已发货");
      for (const x of await Promise.all(批.map(单))) expect(!!x.shippedAt).toBe(x.status === "已发货");
      const at = (await 段()).eventAt?.getTime();
      if (!在发.length) { expect(at, `第 ${k} 步`).toBeUndefined(); expect(await 物流(), `第 ${k} 步`).toEqual(原); }
      else expect(在发.map((x) => x.shippedAt!.getTime()), `第 ${k} 步`).toContain(at);
    }
  });
});

describe("按钮给谁（服务端算好带下来）", () => {
  it("发货待办：点的人、系统管理员可撤；发运里另一个人、生产不可撤；点的人的 id 不带出去", async () => {
    const { id } = await 发好();
    const org = await 读组织();
    const 看 = async (u: 人) => (await 以(u, () => 岗位发货单们("发运", u, org))).find((x) => x.id === id);
    for (const [u, 可] of [[发运, true], [管, true], [发运二, false]] as const) expect((await 看(u))?.可撤, u.name).toBe(可);
    expect(JSON.stringify(await 看(发运二))).not.toContain(发运.id);
    expect((await 以(生产, () => 岗位发货单们("生产", 生产, org))).find((x) => x.id === id)?.可撤).toBe(false);
  });
  it("项目页发货卡：系统管理员可撤，负责人不可撤；签收后都没有", async () => {
    const { id } = await 发好();
    const 卡 = async (u: 人) => (await 以(u, () => 读发货卡(u, 项目id)))?.单们.find((x) => x.id === id)?.可撤;
    expect(await 卡(管)).toBe(true);
    expect(await 卡(销售)).toBe(false);
    expect((await 签(id)).ok).toBe(true);
    expect(await 卡(管)).toBe(false);
  });
});
