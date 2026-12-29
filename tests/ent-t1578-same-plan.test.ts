/** T-1578：同一句话出两张计划卡，两张都确认也只排一条。时钟固定注入。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { savePlan } from "@/app/(app)/customers/[id]/actions";
import { 确认过的卡, 凭据对应卡 } from "@/lib/enterprise/ai-card-seen";
import { 北京日 } from "./helpers/beijing-date";

afterAll(() => prisma.$disconnect());
const T0 = 1_700_000_000_000;
const 刻 = (n: number, 钟 = "10:00") => new Date(`${北京日(new Date(T0 + n * 86_400_000))}T${钟}:00+08:00`).toISOString();
let 我: string, 他: string, 客户: string, 序 = 0;
const 卡 = (补: Record<string, unknown> = {}) => ({ id: `p${++序}`, kind: "add_plan" as const, customerId: 客户, customerName: "编造公司", reason: "测试", subject: "打电话", plannedAt: 刻(3), method: "电话沟通", ...补 });
const 点 = (c: { id: string }, 选: Record<string, unknown> = { 卡号: `home:t:${c.id}` }) => applyProposal(c as never, 选 as never);
const 项目 = (name: string, 补: Record<string, unknown> = {}) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "需求确认", ...补 } as never });
const 计划 = (补: Record<string, unknown> = {}) => prisma.followPlan.create({ data: { subject: "原来那条", customerId: 客户, ownerId: 我, plannedAt: new Date(刻(3)), plannedHasTime: true, method: "电话沟通", ...补 } as never });
const 数 = () => prisma.followPlan.count({ where: { customerId: 客户 } });
const 拦话 = (标题: string) => ({ ok: false, error: `这个时间已经排过一条：${标题}。要再排一条，请改个时间，或到客户页里排` });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  确认过的卡.clear(); 凭据对应卡.clear();
  const 人 = async (email: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "内贸" } });
    return id;
  };
  我 = await 人("yi"); 他 = await 人("bing");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  客户 = (await prisma.customer.create({ data: { name: "编造公司", phone: "13800000001", salesOwnerId: 我 } })).id;
  mocks.user = { ...mocks.user, id: 我, name: 我 };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("T-1578 没有进行中项目：写客户跟进计划", () => {
  it("标题不同也只排一条；改了时间再确认就写", async () => {
    expect((await 点(卡())).ok).toBe(true);
    const 二 = 卡({ subject: "给编造公司打电话" });
    expect(await 点(二)).toEqual(拦话("打电话"));
    expect(await 数()).toBe(1);
    expect((await 点({ ...二, plannedAt: 刻(3, "11:00") } as never)).ok).toBe(true);
    expect(await 数()).toBe(2);
  });
  it.each([["方式不同", { method: "上门拜访" }], ["差一分钟", { plannedAt: 刻(3, "10:01") }]])("%s：照旧写", async (_, 补) => {
    await 点(卡());
    expect((await 点(卡(补))).ok).toBe(true);
    expect(await 数()).toBe(2);
  });
  it.each([
    ["只有日期、没方式", { plannedAt: 刻(3).slice(0, 10), method: "其他方式" }],
    ["只有日期", { plannedAt: 刻(3).slice(0, 10) }],
    ["代填的钟点", { 默认钟点: "10:00" }],
    ["代填的方式", { method: "其他方式" }],
  ])("%s：标题不同是两件事，都写；标题一样只留一条", async (_, 补) => {
    expect((await 点(卡({ ...补, subject: "发报价" }), {})).ok).toBe(true);
    expect((await 点(卡({ ...补, subject: "寄样品" }), {})).ok).toBe(true);
    expect(await 点(卡({ ...补, subject: "寄样品" }), {})).toEqual(拦话("寄样品"));
    expect(await 数()).toBe(2);
  });
  it("代填的钟点被人改过：就是真时间，标题不同也拦", async () => {
    expect((await 点(卡({ plannedAt: 刻(3, "11:00") }))).ok).toBe(true);
    expect(await 点(卡({ plannedAt: 刻(3, "11:00"), 默认钟点: "10:00", subject: "寄样品" }))).toEqual(拦话("打电话"));
  });
  it("前一条已完成、已删：照旧写", async () => {
    const p = await 计划({ done: true });
    expect((await 点(卡())).ok).toBe(true);
    await prisma.followPlan.deleteMany({ where: { id: { not: p.id } } });
    expect((await 点(卡())).ok).toBe(true);
    expect(await 数()).toBe(2);
  });
  it("前一条是同事排的：照旧写", async () => {
    await 计划({ ownerId: 他, subject: "同事的事" });
    const r = await 点(卡());
    expect(r.ok).toBe(true);
    expect(JSON.stringify(r)).not.toContain("同事的事");
    expect(await 数()).toBe(2);
  });
  it("两张几乎同时点：只进一条", async () => {
    const r = await Promise.all([点(卡()), 点(卡({ subject: "给编造公司打电话" }))]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await 数()).toBe(1);
  });
  it("同一张卡重复点：照旧认成已写入", async () => {
    const c = 卡();
    await 点(c); 确认过的卡.clear();
    expect((await 点(c)).ok).toBe(true);
    expect(await 数()).toBe(1);
  });
  it("一句话里两件不同的事（同批多张）同一时刻：照旧都写", async () => {
    await 点(卡(), { 同批多张: true });
    expect((await 点(卡({ subject: "确认交期" }), { 同批多张: true })).ok).toBe(true);
    expect(await 数()).toBe(2);
  });
  it("飞书卡（没有卡号）一样拦；页面上手工排不拦", async () => {
    await 点(卡(), {});
    expect(await 点(卡({ subject: "给编造公司打电话" }), {})).toEqual(拦话("打电话"));
    expect((await savePlan({ customerId: 客户, subject: "手工", plannedAt: 刻(3), method: "电话沟通" })).ok).toBe(true);
    expect(await 数()).toBe(2);
  });
});

describe("T-1578 有进行中项目：项目下一步和客户计划两边都核", () => {
  const 下一步 = async (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, select: { nextStepAt: true, nextStepText: true } });
  it.each([["首页卡", true], ["飞书卡", false]])("第一条写成了下一步，第二张也拦，下一步不变（%s）", async (_, 有号) => {
    const p = await 项目("甲");
    const 选 = 有号 ? undefined : {};
    expect((await 点(卡(), 选)).ok).toBe(true);
    expect(await 点(卡({ subject: "给编造公司打电话" }), 选)).toEqual(拦话("打电话"));
    expect((await 下一步(p.id)).nextStepText).toBe("打电话");
    expect(await 数()).toBe(0);
  });
  it("没说几点、没说方式的两件：后一件不会被当成重复", async () => {
    await 项目("甲");
    const 天 = { plannedAt: 刻(3).slice(0, 10), method: "其他方式" };
    expect((await 点(卡({ ...天, subject: "发报价" }), {})).ok).toBe(true);
    expect((await 点(卡({ ...天, subject: "寄样品" }), {})).ok).toBe(true);
    expect(await 点(卡({ ...天, subject: "寄样品" }), {})).toMatchObject({ ok: false });
  });
  it("两张几乎同时点：只进一条", async () => {
    await 项目("甲");
    const r = await Promise.all([点(卡()), 点(卡({ subject: "给编造公司打电话" }))]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await 数()).toBe(0);
  });
  it("第一条写成了客户计划，第二张要写下一步：拦", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(刻(1)), nextStepText: "更近的事" });
    expect((await 点(卡({ projectId: p.id }))).ok).toBe(true);
    expect(await 数()).toBe(1);
    await prisma.project.update({ where: { id: p.id }, data: { nextStepAt: null, nextStepText: null } });
    expect(await 点(卡({ projectId: p.id, subject: "给编造公司打电话" }))).toEqual(拦话("打电话"));
    expect((await 下一步(p.id)).nextStepAt).toBeNull();
  });
  it("前一条挂在同客户另一个项目：照旧写", async () => {
    const [甲, 乙] = [await 项目("甲"), await 项目("乙")];
    await 计划({ tagProjectId: 甲.id });
    expect((await 点(卡({ projectId: 乙.id }))).ok).toBe(true);
    expect((await 下一步(乙.id)).nextStepText).toBe("打电话");
  });
  it("下一步方式不同：照旧写，被顶下的那条留着自己的方式", async () => {
    const p = await 项目("甲");
    await 点(卡());
    expect((await 点(卡({ subject: "上门", method: "上门拜访" }))).ok).toBe(true);
    expect((await 下一步(p.id)).nextStepText).toBe("上门");
    expect(await prisma.followPlan.findMany({ select: { subject: true, method: true } })).toEqual([{ subject: "打电话", method: "电话沟通" }]);
  });
  it("售后回访（存的主题带前缀）、没说方式：标题一样只留一条，不同的都在", async () => {
    const p = await 项目("甲", { phase: "订单", node: "成功交付", result: "交付结清" });
    const 回 = (subject: string) => 点(卡({ subject, method: "其他方式" }), { 回访项目: p.id });
    expect(await 回("问用得怎样")).toMatchObject({ ok: true });
    expect(await 回("问用得怎样")).toMatchObject({ ok: false, error: expect.stringContaining("这个时间已经排过一条") });
    expect(await 回("寄配件")).toMatchObject({ ok: true });
    expect(await prisma.followPlan.count({ where: { afterSaleProjectId: p.id } })).toBe(2);
  });
  it("改期卡不受影响：改到已有计划的那个时刻照样改", async () => {
    const p = await 项目("甲", { nextStepAt: new Date(刻(1)), nextStepText: "打电话" });
    await 计划({ tagProjectId: p.id });
    expect((await 点(卡({ 改下一步: { 项目: p.id, 事: "打电话", 时: 刻(1) } }))).ok).toBe(true);
    expect((await 下一步(p.id)).nextStepAt?.toISOString()).toBe(刻(3));
  });
  it("同一批里同一时刻的两件：照旧都留", async () => {
    await 项目("甲");
    await 点(卡());
    const c = 卡({ subject: "确认交期" });
    expect((await 点(c, { 卡号: `home:t:${c.id}`, 同批多张: true, 同批已占客户: [客户] })).ok).toBe(true);
    expect(await 数()).toBe(1);
  });
});
