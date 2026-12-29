/**
 * T-1506 发货待办页列「取消了，先停下」；铃铛「要处理」跟着项目取消走。数据都是编的，时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string; 视图由?: { id: string; name: string } }, 岗: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user, 岗位登录人: async () => mocks.岗 }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 北京时刻 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import * as 货 from "@/lib/project/finance-board/shipment-db";
import { 内容版本 } from "@/lib/project/finance-board/content-version";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 读消息页 } from "@/app/(app)/notice-actions";
import { 我的停下通知 } from "@/lib/project/finance-board/stop-notice";
import { 知道停下了动作 } from "@/app/(app)/shipping/stop-actions";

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
  await resetDb(); 刷(); mocks.user = null; mocks.岗 = null;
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
const 列 = (u: 人) => 以(u, () => 我的停下通知(u));
const 要处理 = async (u: 人) => (await 以(u, () => 读消息页({ 看: "要处理" }))).要办.map((x) => x.title);
const 停字 = "项目「编造订单甲」取消了，先停下，不用再备货、叫车";
const 钟 = (n: number) => vi.setSystemTime(new Date(T0.getTime() + n * 1000));

describe("发货待办页上的「先停下」", () => {
  it("放行后取消：生产、发运各看各的；一个人点了知道了只少自己的，重复点也成", async () => {
    await 到已放行(); await 取消();
    const [产] = await 列(生产), [运] = await 列(发运);
    expect([产.title, 运.title]).toEqual([停字, 停字]);
    expect(await 列(销售)).toEqual([]);
    expect(await 以(生产, () => 知道停下了动作(产.id))).toEqual({ ok: true });
    expect(await 以(生产, () => 知道停下了动作(产.id))).toEqual({ ok: true });
    expect(await 列(生产)).toEqual([]);
    expect(await 列(发运)).toHaveLength(1);
  });
  it("别人的通知、自己别的通知，都标不了", async () => {
    await 到已放行(); await 取消();
    const [运] = await 列(发运);
    await 以(生产, () => 知道停下了动作(运.id));
    expect(await 列(发运)).toHaveLength(1);
    const 别 = await prisma.entNotice.create({ data: { userId: 生产.id, kind: "分配", title: "编造", dedupeKey: "other:1" } });
    await 以(生产, () => 知道停下了动作(别.id));
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: 别.id } })).readAt).toBeNull();
  });
  it("岗位账号（别处当没登录）也标得了自己的", async () => {
    await 申请(); await 取消();
    const [产] = await 列(生产);
    mocks.user = null; mocks.岗 = { ...生产 };
    expect(await 知道停下了动作(产.id)).toEqual({ ok: true });
    mocks.岗 = null;
    expect(await 列(生产)).toEqual([]);
  });
  it("看别人视角：看得到，标不了", async () => {
    await 申请(); await 取消();
    const [产] = await 列(生产);
    mocks.user = { ...生产, 视图由: { id: 管.id, name: 管.name } };
    expect(await 知道停下了动作(产.id)).toMatchObject({ ok: false });
    expect(await 列(生产)).toHaveLength(1);
  });
  it("还没放行就取消：只有收过请备货的生产有；已发货后取消：都没有", async () => {
    const id = await 申请(); await 取消();
    expect([(await 列(生产)).length, (await 列(发运)).length]).toEqual([1, 0]);
    await 改回();
    await prisma.entNotice.deleteMany({});
    await prisma.entShipment.update({ where: { id }, data: { status: "已发货" } });
    await 取消();
    expect(await 列(生产)).toEqual([]);
  });
  it("改回进程：先停下不再列，换成一条接着办（T-1617）；再取消只列新的一条先停下", async () => {
    await 申请(); await 取消();
    钟(1); await 改回();
    expect((await 列(生产)).map((x) => x.接着)).toEqual([true]);
    钟(2); await 取消();
    expect((await 列(生产)).map((x) => x.接着)).toEqual([false]);
  });
  it("同一项目两批（头一批已发货，第二批在走）：只为第二批列一条", async () => {
    const 头 = await 申请();
    await prisma.entShipment.update({ where: { id: 头 }, data: { status: "已发货" } });
    const { id: _旧, ...单 } = await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id: 头 } }));
    const 二 = await prisma.entShipment.create({ data: { ...单, seq: 2, status: "待备货" } });
    await prisma.entNotice.create({ data: { userId: 生产.id, kind: "发货待办", title: "编造请备货", link: "/shipping", dedupeKey: `ship-ready-ask:${二.id}` } });
    await 取消();
    const 产 = await 列(生产);
    expect(产.map((x) => x.title)).toEqual([停字]);
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: 产[0].id } })).dedupeKey).toContain(`ship-stop:${二.id}:`);
  });
});

describe("铃铛「要处理」", () => {
  it("取消前「请备货」算；取消后只剩「先停下」；读了就不算，「全部」里还在", async () => {
    await 申请();
    expect((await 要处理(生产)).join()).toContain("请备货");
    await 取消();
    expect(await 要处理(生产)).toEqual([停字]);
    await 以(生产, async () => 知道停下了动作((await 我的停下通知(生产))[0].id));
    expect(await 要处理(生产)).toEqual([]);
    expect((await 以(生产, () => 读消息页({ 看: "全部" }))).行们.map((x) => x.title)).toContain(停字);
  });
  it("丢单、放行后取消：「可以发货了」不算要处理", async () => {
    await 到已放行();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } }));
    expect(await 要处理(发运)).toEqual([]);
  });
  it("等财务放行、请系统管理员代办：取消后都不算，改回进程又算", async () => {
    const id = await 申请();
    await prisma.entNotice.deleteMany({});
    await prisma.entShipment.update({ where: { id }, data: { status: "待放行", adminAsked: true } });
    const 发 = (dedupeKey: string, title: string) => prisma.entNotice.create({ data: { userId: 管.id, kind: "发货待办", title, link: `/projects/${项目id}`, dedupeKey } });
    await 发(`ship-ask:${id}:1`, "编造等放行");
    await 发(`ship-admin:${id}:待放行:1`, "编造请代办");
    expect((await 要处理(管)).sort()).toEqual(["编造等放行", "编造请代办"].sort());
    await 取消();
    expect((await 要处理(管)).filter((x) => x.startsWith("编造"))).toEqual([]);
    await 改回();
    expect((await 要处理(管)).filter((x) => x.startsWith("编造"))).toHaveLength(2);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { deletedAt: 北京时刻("2000-03-06 10:00") } }));
    expect((await 要处理(管)).filter((x) => x.startsWith("编造")), "删进回收站").toEqual([]);
  });
  it("改回进程：没读的「先停下」不算，「请备货」又算", async () => {
    await 申请(); await 取消(); 钟(1); await 改回();
    const 题 = await 要处理(生产);
    expect(题).toHaveLength(1);
    expect(题[0]).toContain("请备货");
  });
});
