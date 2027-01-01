/** T-1617 取消的订单改回进行中：告诉生产、发运接着办。数据都是编的，时间用注入的固定毫秒数 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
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
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 财二: 人, 生产: 人, 发运: 人, 项目id = "", 客户id = "";
const T0 = new Date(1_900_000_000_000);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 新项目 = async (名: string, 补: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY", ...补 } })).id;

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 财二 = await 造人("fin2", "SALES", "admin");
  生产 = await 造人("p1", "SALES", "admin"); 发运 = await 造人("y1", "SALES", "sales");
  开票列表财务.add(财务.id); 开票列表财务.add(财二.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id, 财二.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = await 新项目("编造订单甲");
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  忘掉企业版范围();
  await 开(true);
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await 记启用时间(new Date(0));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); 开票列表财务.delete(财二.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await prisma.$disconnect(); });

const 节点 = { phase: "订单", node: "生产备货" } as const;
const 取消 = async (id = 项目id) => expect(await 以(销售, () => 改项目节点(id, { ...节点, result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "编造原因" }))).toMatchObject({ ok: true });
const 改回 = async () => expect(await 以(销售, () => 改项目节点(项目id, { ...节点, result: null }))).toMatchObject({ ok: true });
const 版 = async (id: string) => 内容版本(await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } })));
const 申请 = async () => {
  const r = await 以(销售, () => 货.需要发货(销售, 项目id, { expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13900000009", content: "设备一套" }, T0));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 到已放行 = async () => {
  const id = await 申请(); const v1 = await 版(id);
  expect(await 以(生产, () => 货.货已备好(生产, id, v1, T0))).toEqual({ ok: true });
  const version = await 版(id);
  expect(await 以(财务, () => 货.放行发货(财务, id, { version, confirmUnjudged: true, verdict: "同意" }, T0))).toEqual({ ok: true });
  return id;
};
const 停 = (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "ship-stop:" } } });

import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 我的停下通知, 知道停下了 } from "@/packs/finance/lib/board/stop-notice";

let 钟 = 0;
const 过 = () => vi.setSystemTime(new Date(T0.getTime() + (++钟) * 60_000));
const 续 = (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "ship-resume:" } } });
/** 这个人「要处理」里这批货的消息键 */
const 要办 = async (u: 人) => {
  const 行 = await prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "ship-" } }, select: { id: true, dedupeKey: true } });
  const 况 = await 以(u, () => 消息现况们(u, 行, new Date()));
  return 行.filter((x) => 况[x.id]?.态 === "要办").map((x) => x.dedupeKey.split(":")[0]);
};
const 取消改回 = async () => { 过(); await 取消(); 过(); await 改回(); };

describe("改回进行中告诉收过「先停下」的接着办（T-1617）", () => {
  beforeEach(() => { 钟 = 0; });

  it("待备货：生产收一条，要处理里只有原来那条请备货", async () => {
    await 申请(); await 取消改回();
    expect((await 续(生产)).map((x) => x.title)).toEqual(["项目「编造订单甲」又改回进行中，发货接着办"]);
    expect(await 续(发运)).toEqual([]);
    expect(await 要办(生产)).toEqual(["ship-ready-ask"]);
    expect((await 停(生产)).every((x) => x.readAt)).toBe(true);
  });

  it("已备好：生产收一条只看", async () => {
    const id = await 申请(); expect(await 以(生产, async () => 货.货已备好(生产, id, await 版(id), T0))).toEqual({ ok: true });
    await 取消改回();
    expect(await 续(生产)).toHaveLength(1);
    expect(await 要办(生产)).toEqual([]);
  });

  it("已放行没发：生产、发运各一条，叫车只在发运那里且只有原来那条", async () => {
    await 到已放行(); await 取消改回();
    expect(await 续(生产)).toHaveLength(1);
    expect(await 续(发运)).toHaveLength(1);
    expect(await 要办(发运)).toEqual(["ship-verdict"]);
    expect(await 要办(生产)).toEqual([]);
  });

  it("取消、改回、再取消、再改回：每次各一条，要处理里仍只一条", async () => {
    await 申请(); await 取消改回(); await 取消改回();
    expect(await 停(生产)).toHaveLength(2);
    expect(await 续(生产)).toHaveLength(2);
    expect(await 要办(生产)).toEqual(["ship-ready-ask"]);
  });

  it("收过停下的人移出名单、停用：发给现在名单上的人，新人那条算要办、备好就收掉", async () => {
    const id = await 申请(); 过(); await 取消();
    const 新人 = await 造人("p2", "SALES", "admin");
    await prisma.user.update({ where: { id: 生产.id }, data: { active: false } });
    await setSetting(指定人键, { 生产: [新人.id], 发运: [发运.id] }); invalidateSettingsCache(); 忘掉企业版范围();
    过(); await 改回();
    expect(await 续(生产)).toEqual([]);
    expect(await 续(新人)).toHaveLength(1);
    expect(await 要办(新人)).toEqual(["ship-resume"]);
    expect(await 以(新人, async () => 货.货已备好(新人, id, await 版(id), new Date()))).toEqual({ ok: true });
    expect(await 要办(新人)).toEqual([]);
  });

  it("没提过发货、已发货：不发", async () => {
    await 取消改回();
    const id = await 到已放行();
    await prisma.entShipment.update({ where: { id }, data: { status: "已发货" } });
    await 取消改回();
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "ship-resume:" } } })).toBe(0);
  });

  it("货已发出：改回就收起「货在路上」，再取消只剩新的一条没读", async () => {
    const id = await 到已放行();
    await prisma.entShipment.update({ where: { id }, data: { status: "已发货" } });
    const 没读 = async () => (await 停(发运)).filter((x) => !x.readAt).length;
    过(); await 取消(); expect(await 没读()).toBe(1);
    过(); await 改回(); expect(await 没读()).toBe(0);
    过(); await 取消(); expect(await 没读()).toBe(1);
  });
  it("货已发出：取消改到项目停滞、再取消，「货在路上」只剩新的一条没读", async () => {
    const id = await 到已放行();
    await prisma.entShipment.update({ where: { id }, data: { status: "已发货" } });
    过(); await 取消();
    过(); await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { exceptionCategoryId: null } }));
    过(); await 取消();
    expect((await 停(发运)).filter((x) => !x.readAt)).toHaveLength(1);
  });
  it("改到丢单、交付结清不发；之后改回进行中才发", async () => {
    await 申请(); 过(); await 取消();
    for (const result of ["丢单", "交付结清"]) { 过(); await 以(销售, () => 改项目节点(项目id, { ...节点, result }, { 备注: "编造原因" })); }
    expect(await 续(生产)).toEqual([]);
  });

  it("财务板块关着不发", async () => {
    await 申请(); 过(); await 取消(); await 开(false); 过(); await 改回();
    expect(await 续(生产)).toEqual([]);
  });

  it("岗位账号没有铃铛：发货待办页顶上先是「先停下」，改回后换成「接着办」，点知道了就没；再取消只剩先停下", async () => {
    const 顶 = () => 以(生产, async () => (await 我的停下通知(生产)).map((x) => ({ id: x.id, 接着: x.接着 })));
    await 申请(); 过(); await 取消();
    expect((await 顶()).map((x) => x.接着)).toEqual([false]);
    过(); await 改回();
    const 条 = await 顶();
    expect(条.map((x) => x.接着)).toEqual([true]);
    await 知道停下了(财务.id, 条[0].id);
    expect(await 顶(), "别人标不了").toHaveLength(1);
    await 知道停下了(生产.id, 条[0].id);
    expect(await 顶()).toEqual([]);
    await 取消改回();
    expect((await 顶()).map((x) => x.接着)).toEqual([true]);
    过(); await 取消();
    expect((await 顶()).map((x) => x.接着)).toEqual([false]);
  });

  it("改回后又发走了：没点知道了的「接着办」自己收起", async () => {
    const id = await 到已放行(); await 取消改回();
    const 顶 = () => 以(发运, async () => (await 我的停下通知(发运)).length);
    expect(await 顶()).toBe(1);
    await prisma.entShipment.update({ where: { id }, data: { status: "已发货" } });
    expect(await 顶()).toBe(0);
  });

  it("取消先改到项目停滞、再改回进行中：发一条", async () => {
    await 申请(); 过(); await 取消();
    过(); await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { exceptionCategoryId: null } }));
    过(); await 改回();
    expect(await 续(生产)).toHaveLength(1);
  });
});
