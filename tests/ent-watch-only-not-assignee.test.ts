/**
 * T-0817：设了「只看某人」的销售不当负责人：自动分配轮不到他、手动指不了他、超时不转给他，选人名单里也没有他。
 *   - 只是列配额 / 改参与状态的地方照旧有他；合并申请判「负责人是不是销售」照旧算他是
 *   - 兼教练、兼管理员的销售照旧能接
 * 数据全是编的，时钟固定。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key, 接手问题 } from "@/lib/enterprise/lead-assign";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 读组织 } from "@/lib/enterprise/org";
import { 规则 } from "@/lib/enterprise/rules";
import { 放弃线索 } from "@/lib/enterprise/lead-giveup";
import { 月份 } from "@/lib/enterprise/lead-assign";
import { 可指定的人, 指定问题 } from "@/lib/enterprise/assign-eta";
import { 暂停可指定的人 } from "@/lib/enterprise/leave-manual-assign";
import { 发起人问题 } from "@/lib/enterprise/merge-request";
import { 超时转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 分配线索, 自动分配线索, 超时转出, 设自动分配参与, 本月分配情况, 分配候选人 } from "@/app/(app)/leads/assign-actions";

const 现在 = new Date(1_700_013_600_000);
type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 甲: 人, 乙: 人, 丙: 人, 渠道: string, 序 = 0;
async function 造人(key: string, bizRole: string, line?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x", createdAt: new Date(现在.getTime() - (1000 - ++序) * 86_400_000) } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; 忘掉企业版范围(); };
const 设 = async (k: string, v: unknown) => { await setSetting(k, v); invalidateSettingsCache(); 忘掉企业版范围(); };
async function 线索(谁: 人 = 市场) {
  const c = await prisma.customer.create({ data: { name: `编的客户${++序}`, phone: "", salesOwnerId: 谁.id, bizLine: "内贸", channelId: 渠道 } });
  return prisma.project.create({ data: { name: `编的线索${序}`, customerId: c.id, ownerId: 谁.id, creatorId: 市场.id, phase: "线索", node: "潜客培育", bizLine: "内贸", flowLine: "内贸", assignMode: "暂不分配", channelId: 渠道 } });
}
const 主 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;
const 只看话 = /只看某人/;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  await resetDb();
  清能力缓存();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  总管 = await 造人("zong", "director");
  市场 = await 造人("shi", "marketing_mgr");
  甲 = await 造人("jia", "sales", "内贸"); // 最早进池：没设只看时先轮到他
  乙 = await 造人("yi", "sales", "内贸");
  丙 = await 造人("bing", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  渠道 = (await prisma.channel.create({ data: { name: "展会", channelOwnerId: 总管.id } })).id;
  await 设(只看某人键, { [甲.id]: 乙.id });
  当(市场);
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("不当负责人", () => {
  it("自动分配：没设时先轮到他；设了跳过他给下一位", async () => {
    const x = await 线索();
    expect(await 自动分配线索(x.id, { 项目: true })).toMatchObject({ ok: true });
    expect(await 主(x.id)).toBe(乙.id);
    await 设(只看某人键, {});
    const y = await 线索();
    expect(await 自动分配线索(y.id, { 项目: true })).toMatchObject({ ok: true });
    expect(await 主(y.id)).toBe(甲.id);
  });
  it("手动指给他：拒，说清原因，线索没动", async () => {
    const x = await 线索();
    expect(await 分配线索({ projectId: x.id, toUserId: 甲.id, line: null, kind: "营销" } as never)).toMatchObject({ ok: false, error: expect.stringMatching(只看话) });
    expect(await 主(x.id)).toBe(市场.id);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });
  it("超时转：不转给他，给别的人", async () => {
    const x = await 线索(乙);
    const r = await 超时转出(超时转令牌, mocks.user as never, x.id, 乙.id, [乙.id], "", 现在);
    expect(r).toMatchObject({ ok: true, 接手人Id: 丙.id });
    expect(await 主(x.id)).toBe(丙.id);
  });
  it("选人名单（分配弹窗、指定下拉、灰着露出的）都没有他，指定问题说原因", async () => {
    const org = await 读组织();
    expect((await 可指定的人(org)).sort()).toEqual([乙.id, 丙.id].sort());
    expect(await 指定问题(org, 甲.id)).toMatch(只看话);
    expect((await 分配候选人())!.map((r) => r.userId)).not.toContain(甲.id);
    await 设(自动分配不参与key, { [甲.id]: "暂停", [丙.id]: "暂停" });
    expect(await 暂停可指定的人(await 读组织())).toEqual([丙.id]);
  });
});

describe("T-0819：没开自动分配时豁免退回，占位不挑只看的人", () => {
  const 豁免 = async () => {
    await 写能力开关("auto-assign", false);
    await 设(规则.主动放弃.key, true);
    const x = await 线索(乙);
    await prisma.entLeadAssign.create({ data: { projectId: x.id, toUserId: 乙.id, fromUserId: 市场.id, byUserId: 市场.id, line: "内贸", month: 月份(现在), way: "指定分配", createdAt: 现在, counted: true } });
    当(乙);
    return { id: x.id, r: await 放弃线索(mocks.user as never, x.id, "外出", null, new Date(现在.getTime() + 60_000)) };
  };
  afterEach(async () => { await prisma.setting.deleteMany({ where: { key: "enterprise.cap.auto-assign" } }); });
  it("建的人没设：照旧回给他", async () => {
    const { id, r } = await 豁免();
    expect(r).toMatchObject({ ok: true });
    expect(await 主(id)).toBe(市场.id);
  });
  it("建的人设了：回给别的市场管理", async () => {
    const 市二 = await 造人("shier", "marketing_mgr");
    await 设(只看某人键, { [市场.id]: 甲.id });
    const { id, r } = await 豁免();
    expect(r).toMatchObject({ ok: true });
    expect(await 主(id)).toBe(市二.id);
  });
  it("能接的都设了：退不回去，线索和次数都不动", async () => {
    await 设(只看某人键, { [市场.id]: 甲.id, [总管.id]: 甲.id });
    const { id, r } = await 豁免();
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("这条退不回去") });
    expect(await 主(id)).toBe(乙.id);
    expect(await prisma.entLeadGiveUp.count()).toBe(0);
  });
});

describe("别处照旧", () => {
  it("线索分配那一屏还列着他，系统管理员还能改他的参与状态", async () => {
    当(总管);
    const 行们 = (await 本月分配情况())!;
    expect(行们.find((r) => r.userId === 甲.id)).toMatchObject({ 参与: false, 只看某人: true, 参与状态: "允许" });
    expect(行们.find((r) => r.userId === 乙.id)).toMatchObject({ 参与: true });
    expect(行们.find((r) => r.userId === 乙.id)).not.toHaveProperty("只看某人");
    expect(await 设自动分配参与(甲.id, "暂停")).toMatchObject({ ok: true });
  });
  it("合并申请：留下那家负责人是他，仍算销售，别人不能越过他发", async () => {
    const org = await 读组织();
    expect(发起人问题(org, { id: 甲.id }, 甲.id, "内贸")).toBeNull();
    expect(发起人问题(org, { id: 乙.id }, 甲.id, "内贸")).toBe("只有留下那家的客户负责人能发合并申请");
  });
  it("兼教练、兼管理员的销售照旧能接", async () => {
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { bizRole: "sales,coach" } });
    await prisma.entMember.update({ where: { userId: 丙.id }, data: { bizRole: "sales,admin" } });
    忘掉企业版范围();
    const org = await 读组织();
    expect(org.成员.get(乙.id)?.角色们).toHaveLength(2);
    expect([接手问题(org, 乙.id, null), 接手问题(org, 丙.id, null)]).toEqual([null, null]);
  });
});
