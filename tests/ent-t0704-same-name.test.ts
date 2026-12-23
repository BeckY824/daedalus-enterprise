/**
 * T-0704（E-1513 第 3、4 条）：同名一律不能新建。
 *  ① 「不是同一个客户」放行路关了：点过「不是」、批准过的二次新建，同名照拦；确认卡的「不是」接口也拒；
 *  ② 公海里已有同名：同线 / 自有线——能领公海的提示去领，不能领的（渠运、市场）指路；别线（公海按业务线开着）只说「别线公海已有这个客户」、不泄露名字和 id；
 *  ③ 新建入口（saveCustomer 一处判，建档向导 / 只建客户 / 首页 AI 卡都经它）和事务里的并发复查。
 * 数据全是编的。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 同名客户们, 客户名查重, 名撞说法 } from "@/lib/enterprise/dupe-ledger";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";

const 名 = "编的同名客户甲";
const 造人 = async (id: string, bizRole: string, line: string | null) => {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return u.id;
};
const 以 = (id: string) => { mocks.user = { id, name: id, role: "SALES", email: `${id}@x.test` }; };
const 造客户 = (data: { name: string; owner: string; bizLine?: string | null; phone?: string }) =>
  prisma.customer.create({ data: { name: data.name, phone: "", salesOwnerId: data.owner, bizLine: data.bizLine ?? null, contacts: { create: { name: "", phone: data.phone ?? "13800000074", isPrimary: true } } } });
const 进公海 = async (id: string) => { await prisma.customerPool.create({ data: { customerId: id, reason: "手动" } }); };
const 设线开关 = async (on: boolean) => { await setSetting(公海按线开关key, on); invalidateSettingsCache(); };
const 存 = (name: string, phone: string, who: string) => saveCustomer({ name, phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: who, 企业号码: { 类型: "手机号", 值: phone }, 企业资料: { bizLine: "内贸" } } as never);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await 造人("ns1", "sales", "内贸");
  await 造人("ns2", "sales", "内贸");
  await 造人("wm1", "sales", "外贸");
  await 造人("mk1", "marketing_mgr", "内贸");
  以("ns1");
  // 固定注入时钟（不用真实今天）：批准时刻等都按它算
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(Date.now()));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("T-0704 ① 同事名下同名：「不是同一个客户」那条路关了", () => {
  it("同名在同事名下：拦；点过「不是」（台账 填理由新建）后同名照拦", async () => {
    await 造客户({ name: 名, owner: "ns2" });
    const 第一次 = await 客户名查重("ns1", null, 名);
    expect(第一次 && "撞" in 第一次).toBe(true);
    const id = 第一次 && "撞" in 第一次 ? 第一次.撞.撞号id : null;
    expect(id).toBeTruthy();
    await prisma.entDupeHit.update({ where: { id: id! }, data: { repeatChoice: "填理由新建", repeatReason: "编的理由" } });
    const 再查 = await 客户名查重("ns1", null, 名);
    expect(再查 && "撞" in 再查).toBe(true);
  });
  it("批准过的二次新建（同号）也不放行同名", async () => {
    await 造客户({ name: 名, owner: "ns2", phone: "13800000073" });
    await prisma.entRepeatCreateGate.create({ data: { numberValue: "13800000073", userId: "ns1", prevAt: new Date(), approverId: "ns2", status: "已批准", decidedAt: new Date(), decidedById: "ns2" } });
    expect(await 客户名查重("ns1", null, 名, null, undefined, ["13800000073"])).not.toBeNull();
  });
  it("确认卡接口：按客户名撞上的，选「不是」被拒、不记放行", async () => {
    await 造客户({ name: 名, owner: "ns2" });
    const r = await 客户名查重("ns1", null, 名);
    const id = r && "撞" in r ? r.撞.撞号id! : "";
    const 结果 = await 确认重复咨询(id, false, "编的理由");
    expect(结果.ok).toBe(false);
    expect((await prisma.entDupeHit.findUnique({ where: { id } }))?.repeatChoice ?? null).toBeNull();
  });
  it("saveCustomer：同事名下同名，新建被拦，库里还是一位", async () => {
    await 造客户({ name: 名, owner: "ns2" });
    const r = await 存(名, "13800000070", "ns1");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.撞号).toBeTruthy();
    expect(await prisma.customer.count({ where: { name: 名 } })).toBe(1);
  });
});

describe("T-0704 ② 公海里已有同名", () => {
  it("同线公海、我能领公海（销售）：拦，提示去公海领取，带客户名", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 造客户({ name: 名, owner: 占位, bizLine: "内贸" });
    await 进公海(c.id);
    const r = await 客户名查重("ns1", null, 名);
    expect(r).toMatchObject({ 公海同名: { 种: "可领", 客户id: c.id } });
    expect(名撞说法(r!)).toMatch(/公海.*领取/);
    const 存r = await 存(名, "13800000070", "ns1");
    expect(存r.ok).toBe(false);
    expect(!存r.ok && 存r.撞号).toMatchObject({ 公海同名: { 种: "可领" } });
    expect(await prisma.customer.count({ where: { name: 名 } })).toBe(1);
  });
  it("同线公海、我不能领公海但能走自动分配（市场管理）：拦，结论是「查重领取」、指向「按规则分配」（E-1514 第 4 条：照 E-850 第三条建项目）", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 造客户({ name: 名, owner: 占位, bizLine: "内贸" });
    await 进公海(c.id);
    以("mk1");
    const r = await 客户名查重("mk1", null, 名);
    expect(r).toMatchObject({ 公海同名: { 种: "查重领取", 客户id: c.id } });
    expect(名撞说法(r!)).toContain("按规则分配");
  });
  it("别线公海（公海按业务线开着）：只说别线公海已有这个客户，不带名字、id、编号", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 造客户({ name: 名, owner: 占位, bizLine: "外贸" });
    await 进公海(c.id);
    await 设线开关(true);
    const r = await 客户名查重("ns1", null, 名);
    expect(r).toMatchObject({ 公海同名: { 种: "别线", 客户名: null, 客户id: null } });
    expect(名撞说法(r!)).toBe("别线公海已有这个客户，不能新建：请找那条线的人领回再协同");
    expect(JSON.stringify(r)).not.toContain(c.id);
    expect(JSON.stringify(r)).not.toContain(名);
    const 存r = await 存(名, "13800000070", "ns1");
    expect(存r.ok).toBe(false);
    expect(!存r.ok && 存r.撞号).toMatchObject({ 公海同名: { 种: "别线" } });
    expect(!存r.ok && 存r.error).not.toContain(名);
    expect(await prisma.customer.count({ where: { name: 名 } })).toBe(1);
  });
  it("公海按业务线关着：别线公海按「谁都领得了」算，提示去领取（同 领取按线拦：关着不拦）", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 造客户({ name: 名, owner: 占位, bizLine: "外贸" });
    await 进公海(c.id);
    expect(await 客户名查重("ns1", null, 名)).toMatchObject({ 公海同名: { 种: "可领" } });
  });
  it("别线公海同名 + 同线公海同名都有：说同线那位（能去领）", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const 别 = await 造客户({ name: 名, owner: 占位, bizLine: "外贸" });
    const 本 = await 造客户({ name: 名, owner: 占位, bizLine: "内贸" });
    await 进公海(别.id);
    await 进公海(本.id);
    await 设线开关(true);
    expect(await 客户名查重("ns1", null, 名)).toMatchObject({ 公海同名: { 种: "可领", 客户id: 本.id } });
  });
  it("别线销售（外贸）撞内贸公海同名：同样是别线，不能新建", async () => {
    const 占位 = await 无负责人占位Id(prisma);
    const c = await 造客户({ name: 名, owner: 占位, bizLine: "内贸" });
    await 进公海(c.id);
    await 设线开关(true);
    以("wm1");
    expect(await 客户名查重("wm1", null, 名)).toMatchObject({ 公海同名: { 种: "别线" } });
  });
});

describe("T-0704 ③ 并发：两人同时建同名，只有一位建成", () => {
  it("两个窗口同时存同名（号码不同）：一个成、一个被拦，库里同名只有一位", async () => {
    const [a, b] = await Promise.all([存(名, "13800000071", "ns1"), 存(名, "13800000072", "ns1")]);
    expect([a.ok, b.ok].filter(Boolean).length).toBe(1);
    const 被拦 = [a, b].find((x) => !x.ok);
    expect(被拦 && !被拦.ok && 被拦.撞号).toBeTruthy();
    expect(await prisma.customer.count({ where: { name: 名 } })).toBe(1);
  });
});

describe("T-0963 名里没有汉字的：库里先筛，和整批取回比名键结果一样", () => {
  const 位 = (name: string, 多: { school?: string; deletedAt?: Date } = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: "ns1", ...多 } });
  it("空格、制表符、大小写、全角、é、开尔文号都认；多一个字、带汉字、已删的不认；公海标记照带", async () => {
    const 认 = [];
    for (const n of ["Acme Trading 9", "ACME\tTRADING9", "ＡＣＭＥ　Ｔrading９"]) 认.push((await 位(n)).id);
    for (const n of ["Acme Trading 99", "Acme Trading 9 编的"]) await 位(n);
    await 位("acme trading9", { deletedAt: new Date(0) });
    await 进公海(认[1]);
    const 们 = await 同名客户们(prisma, "acme trading 9");
    expect(们.map((c) => c.id).sort()).toEqual([...认].sort());
    expect(们.filter((c) => c.inPool).map((c) => c.id)).toEqual([认[1]]);
    const 开 = await 位("\u212Aova Été");
    expect((await 同名客户们(prisma, "kova été")).map((c) => c.id)).toEqual([开.id]);
  });
  it("公司名没汉字、客户名有汉字：两边各按各的筛", async () => {
    const 甲 = await 位("编的客户甲", { school: "Foo Ltd" }), 乙 = await 位("编的客户乙");
    expect((await 同名客户们(prisma, "编的客户乙", "foo LTD")).map((c) => [c.id, c.按]).sort()).toEqual([[甲.id, "公司名"], [乙.id, "客户名"]].sort());
  });
});
