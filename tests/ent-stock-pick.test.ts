/**
 * T-1414：备货状态下拉里「已备货」的灰项和去哪办，服务端下发值按情况表逐格
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/project/finance-board/write", async (orig) => {
  const m = await orig<typeof import("@/lib/project/finance-board/write")>();
  const 插队 = async () => { const f = 写前.fn; 写前.fn = null; await f?.(); };
  return {
    ...m,
    按身份写: async (...a: Parameters<typeof m.按身份写>) => { await 插队(); return m.按身份写(...a); },
    按单办: async (...a: Parameters<typeof m.按单办>) => { await 插队(); return m.按单办(...a); },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 改项目 } from "@/lib/project/db";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 内容版本 } from "@/lib/project/finance-board/content-version";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 改字典项, 加字典项 } from "@/lib/enterprise/dict";
import * as 货 from "@/lib/project/finance-board/shipment-db";
import { 备货只能点话, 备货归生产话, 备货找管理员话 } from "@/lib/project/finance-board/shipment-gate";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 主管: 人, 财务: 人, 生产: 人, 发运: 人, 项目id: string, 客户id: string;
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
const 备好 = async (id: string, u: 人 = 生产) => { const x = await 看全部(() => prisma.entShipment.findUnique({ where: { id } })); const version = x ? 内容版本(x) : ""; return 以(u, () => 货.货已备好(u, id, version, T0)); };
/** 默认带上页面看到的那一版、判不了时的确认（T-1056 修审：没付款阶段的单张同意要带确认） */

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  主管 = await 造人("m1", "测试主管", "SALES", "sales_mgr");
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
  // 启用之后才进订单阶段 = 新单
  await 记启用时间(new Date(1_000_000_000_000));
  await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, fromPhase: "商机", fromNode: "签订合同", toPhase: "订单", toNode: "生产备货", at: new Date(1_100_000_000_000) } });
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 页 = async (u: 人 = 销售) => {
  const r = await 以(u, () => 读项目详情(u as never, 项目id));
  const { p, 能改 } = (r as unknown as { props: { p: { 备货物流: { 备货状态: string | null; 备货选项: { value: string; label: string; disabled?: boolean }[]; 备货去哪?: string } }; 能改: boolean } }).props;
  return { 能改, 货: p.备货物流, 灰: p.备货物流.备货选项.filter((o) => o.disabled).map((o) => o.value), 去哪: p.备货物流.备货去哪 };
};
/** 页面灰不灰要和服务端存的那一下一致 */
const 手改 = () => 以(销售, () => 改项目(销售, 项目id, { stockStatus: "已备货" }));
const 能选 = async () => {
  const x = await 页();
  expect([x.灰, x.去哪]).toEqual([[], undefined]);
  expect(await 手改()).toMatchObject({ ok: true });
};
/** T-1756：发过货空着的，改不了备货状态的人只能补「已备货」，另两项灰、服务端也不放 */
const 只能补已备货 = async () => {
  const x = await 页();
  expect([x.灰, x.去哪]).toEqual([["未生产", "生产中"], undefined]);
  for (const stockStatus of x.灰) expect(await 以(销售, () => 改项目(销售, 项目id, { stockStatus }))).toEqual({ ok: false, error: 备货找管理员话 });
  expect(await 手改()).toMatchObject({ ok: true });
};
/** 能改备货状态的人手改「已备货」照样拦：要在发货申请里点 */
const 能改的人手改也拦 = async () => expect(await 以(管, () => 改项目(管, 项目id, { stockStatus: "已备货" }))).toEqual({ ok: false, error: 备货只能点话 });

describe("「已备货」下发：和服务端拦的一致（T-1414）", () => {
  /** 自造一张停在这一步的单 */
  const 造单 = (status: string, 提了 = true) => prisma.entShipment.create({ data: { projectId: 项目id, seq: 1, status, createdById: 销售.id, ...(提了 ? { requestedById: 销售.id, requestedAt: T0 } : {}) } });
  const 等生产 = "等生产管理在「发货待办」点「货已备好」", 先需要 = "要负责人先点「需要发货」", 再提 = "要负责人在「财务办理」的发货里点「再提」", 先撤 = "要负责人先点「撤回」，再点「再提」";

  it("没有在走的发货单：先要负责人点「需要发货」；上一张取消了也一样；服务端同样拦", async () => {
    await 开(true);
    for (const u of [销售, 管]) {
      const x = await 页(u);
      expect([x.能改, x.灰, x.去哪]).toEqual([true, ["已备货"], 先需要]);
      expect(x.货.备货选项.length).toBeGreaterThan(1);
    }
    await 造单("已取消");
    expect((await 页()).去哪).toBe(先需要);
    expect(await 手改()).toEqual({ ok: false, error: 备货找管理员话 });
    await 能改的人手改也拦();
  });

  it.each([
    ["待备货", false, 等生产], ["待备货", true, 等生产], ["已备好", false, 先需要], ["已备好", true, 再提],
    ["不同意", true, 再提], ["待放行", true, 先撤], ["已放行", true, 先撤], ["已安排", true, 先撤],
  ] as const)("发货单在「%s」（提了申请：%s）：写「%s」，服务端也拦", async (状态, 提了, 话) => {
    await 开(true);
    await 造单(状态, 提了);
    for (const u of [销售, 管]) expect([(await 页(u)).灰, (await 页(u)).去哪]).toEqual([["已备货"], 话]);
    expect(await 手改()).toEqual({ ok: false, error: 状态 === "待备货" ? 备货归生产话 : 备货找管理员话 });
    await 能改的人手改也拦();
  });

  it("订单停了（丢单）：仍灰着，不写去哪办", async () => {
    await 开(true);
    await raw.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    const y = await 页();
    expect([y.灰, y.去哪]).toEqual([["已备货"], undefined]);
  });

  it("只读的人：仍然不能改，存着的值不变", async () => {
    await 开(true);
    await 页(); // 空库头一次打开要建字典，只读的人建不了
    const x = await 页(财务); // 业务角色「管理员」= 只看
    expect([x.能改, x.货.备货状态, x.去哪]).toEqual([false, null, undefined]);
  });

  it("提了申请、生产没点备好：写等生产管理点；备好后是已备货，选项不灰", async () => {
    await 开(true);
    const id = await 申请好();
    expect((await 页()).去哪).toBe("等生产管理在「发货待办」点「货已备好」");
    expect(await 备好(id)).toEqual({ ok: true });
    const x = await 页();
    expect([x.货.备货状态, x.灰, x.去哪]).toEqual(["已备货", [], undefined]);
  });

  it("真发过货、这一格空着：能选，服务端也放", async () => {
    await 开(true);
    const id = await 申请好();
    await prisma.entShipment.update({ where: { id }, data: { status: "已发货" } });
    await 只能补已备货();
  });

  it("标过「开通前已发货」、这一格空着：能选，服务端也放", async () => {
    await 开(true);
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true } });
    await 只能补已备货();
  });

  it("财务板块关着：和以前一样能选", async () => {
    await 开(false);
    await 能选();
  });

  it("字典里改了名、加了别的状态：按键认，只灰「已备货」那一项", async () => {
    await 开(true);
    await 页();
    const 行 = await prisma.entDictItem.findFirstOrThrow({ where: { name: "已备货" } });
    expect(await 改字典项(管, 行.id, { name: "货齐了" })).toMatchObject({ ok: true });
    expect(await 加字典项(管, 行.kind, "等料中")).toMatchObject({ ok: true });
    刷(); await 载入能力开关();
    const x = await 页();
    expect(x.货.备货选项.filter((o) => o.disabled).map((o) => [o.value, o.label])).toEqual([["已备货", "货齐了"]]);
    expect(x.货.备货选项.find((o) => o.label === "等料中")).toMatchObject({ value: "等料中" });
  });

  it("交付结清、没发货单：灰着，不指去点没有的钮", async () => {
    await 开(true);
    await raw.project.update({ where: { id: 项目id }, data: { result: "交付结清" } });
    const x = await 页();
    expect([x.灰, x.去哪]).toEqual([["已备货"], undefined]);
  });

  it("交付结清、发货单还在走：也只灰着、不写话", async () => {
    await 开(true);
    await 造单("待备货");
    expect((await 页()).去哪).toBeTruthy();
    await raw.project.update({ where: { id: 项目id }, data: { result: "交付结清" } });
    const x = await 页();
    expect([x.灰, x.去哪]).toEqual([["已备货"], undefined]);
  });

  it("开通前的老单、没发货单：备货和物流两步写两条路，再往后不写话；新单照旧", async () => {
    await 开(true);
    expect((await 页()).去哪).toBe("要负责人先点「需要发货」");
    // 启用之前就签过的合同 = 老单
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY", createdAt: new Date(900_000_000_000) } as never });
    for (const node of ["生产备货", "物流运输"]) {
      await raw.project.update({ where: { id: 项目id }, data: { node } });
      expect((await 页()).去哪).toBe("要负责人在「财务办理」的发货里点：开通前发过货的点「开通前已发货」，没发过的点「需要发货」");
    }
    await raw.project.update({ where: { id: 项目id }, data: { node: "安装实施" } });
    const x = await 页();
    expect([x.灰, x.去哪]).toEqual([["已备货"], undefined]);
  });
});

// T-1756：备货状态归生产管理
describe("备货状态谁能改（T-1756）", () => {
  beforeEach(() => 开(true));
  const 存的 = async () => (await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { stockStatus: true } }))).stockStatus;

  it("销售负责人改项目改备货状态被拒，说清由谁改；系统管理员改得成", async () => {
    const r = await 以(销售, () => 改项目(销售, 项目id, { stockStatus: "生产中" }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("生产管理");
    expect(await 存的()).toBeNull();
    expect((await 以(管, () => 改项目(管, 项目id, { stockStatus: "生产中" }))).ok).toBe(true);
    expect(await 存的()).toBe("生产中");
  });

  it("生产名单里的人在发货待办改待备货的单：成、留痕；销售走同一个入口被拒；不收「已备货」", async () => {
    const id = await 申请好();
    expect((await 以(销售, () => 货.改备货状态(销售, id, "生产中"))).ok).toBe(false);
    expect((await 以(生产, () => 货.改备货状态(生产, id, "已备货"))).ok).toBe(false);
    expect((await 以(生产, () => 货.改备货状态(生产, id, "生产中"))).ok).toBe(true);
    expect(await 存的()).toBe("生产中");
    expect(await 看全部(() => prisma.auditLog.count({ where: { summary: { contains: "备货状态改成「生产中」" } } }))).toBe(1);
  });
});

describe("T-1756 改不了备货状态的人只显示，发过货空着的仍能补", () => {
  const 看 = async (u: 人) => {
    const r = await 以(u, () => 读项目详情(u as never, 项目id));
    const { p } = (r as unknown as { props: { p: { 备货物流: { 备货选项: { value: string; disabled?: boolean }[]; 备货只看?: { 话?: string }; 备货只能补?: boolean } } } }).props;
    return { 只能补: p.备货物流.备货只能补, 只看: p.备货物流.备货只看, 灰: p.备货物流.备货选项.filter((o) => o.disabled).map((o) => o.value) };
  };
  const 发过 = () => prisma.entShipment.create({ data: { projectId: 项目id, status: "已发货", method: "叫车", content: "设备一套", requestedById: 销售.id, requestedAt: T0 } });

  it("销售只显示、主管整页只看；系统管理员（含没设业务线的总管理）和名单里的人能改", async () => {
    await 开(true);
    const 总管理 = await 造人("d2", "测试总管理", "SALES", "director");
    // 主管得是负责人的直属上级，才打得开这个项目
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 主管.id } });
    刷(); 忘掉企业版范围();
    expect((await 看(销售)).只看?.话).toBeTruthy();
    // 没设业务线的总管理就是系统管理员（org-core 是系统管理员of），能改
    expect((await 看(总管理)).只看).toBeUndefined();
    // 主管对下属的项目整页只能看（能改 = false）：本来就没有下拉，不另写找谁改；服务端照样拒
    expect((await 页(主管)).能改).toBe(false);
    expect((await 以(主管, () => 改项目(主管, 项目id, { stockStatus: "生产中" }))).ok).toBe(false);
    expect((await 看(生产)).只看).toBeUndefined();
    expect((await 看(管)).只看).toBeUndefined();
  });

  it("老单没进清单：话指到「开通前已发货」", async () => {
    await 开(true);
    await raw.projectNodeLog.updateMany({ where: { projectId: 项目id }, data: { at: new Date(900_000_000_000) } });
    expect((await 看(销售)).只看?.话).toContain("开通前已发货");
  });

  it("老单过了「物流运输」：发货待办里没有，话和拒绝话都不指过去", async () => {
    await 开(true);
    await raw.projectNodeLog.updateMany({ where: { projectId: 项目id }, data: { at: new Date(900_000_000_000) } });
    await raw.project.update({ where: { id: 项目id }, data: { node: "安装实施" } });
    const 话 = (await 看(销售)).只看?.话;
    expect(话).toContain("系统管理员");
    expect(话).not.toContain("发货待办");
    const r = await 以(销售, () => 改项目(销售, 项目id, { stockStatus: "生产中" }));
    expect(!r.ok && r.error).toBe(话);
  });

  it("生产名单是空的：说清去设置的哪一页加人", async () => {
    await 开(true);
    await setSetting(指定人键, { 生产: [], 发运: [发运.id] });
    刷();
    expect((await 看(销售)).只看?.话).toContain("设置 · 特殊职责");
  });

  it("发过货、状态空着：销售能补，下拉只留「已备货」", async () => {
    await 开(true);
    await 发过();
    const r = await 看(销售);
    expect(r.只看).toBeUndefined();
    expect(r.灰).not.toContain("已备货");
    expect(r.灰.length).toBe(2);
    expect(r.只能补).toBe(true);
    expect((await 看(生产)).只能补).toBeUndefined();
    await raw.project.update({ where: { id: 项目id }, data: { stockStatus: "生产中" } });
    const 中 = await 看(销售);
    expect([中.只看, 中.灰]).toEqual([undefined, r.灰]);
  });

  it("没提的待备货单不在发货待办里（离开了「生产备货」）：页面话和拒绝话都不指过去", async () => {
    await 开(true);
    await prisma.entShipment.create({ data: { projectId: 项目id, status: "待备货", createdById: 销售.id } });
    expect((await 看(销售)).只看?.话).toContain("发货待办");
    await raw.project.update({ where: { id: 项目id }, data: { node: "物流运输" } });
    expect((await 看(销售)).只看?.话).toBe(备货找管理员话);
    for (const 位 of [{ node: "物流运输" }, { phase: "商机", node: "签订合同" }]) {
      await raw.project.update({ where: { id: 项目id }, data: 位 });
      expect(await 以(销售, () => 改项目(销售, 项目id, { stockStatus: "生产中" }))).toEqual({ ok: false, error: 备货找管理员话 });
    }
  });

  it("财务板块开关关着：和原来一样，不摆只看、不灰", async () => {
    await 开(false);
    expect(await 看(销售)).toEqual({ 只能补: undefined, 只看: undefined, 灰: [] });
  });
});
