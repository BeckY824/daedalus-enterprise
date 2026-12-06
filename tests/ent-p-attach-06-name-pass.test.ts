/**
 * P-挂靠-06：已批准的二次新建，客户名查重按 A——撞上的就是这个号码对应的那位客户放行，撞上别人名下另一位同名的仍拦；未批准 / 驳回 / 过期不变。数据全是编造的；时钟用 vi.setSystemTime 注入。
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
import { 客户名查重, 名撞放行 } from "@/lib/enterprise/dupe-ledger";

const 号码 = "13800138000";
let 负责人 = "";
let 录入人 = "";
let 客户id = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  负责人 = (await prisma.user.create({ data: { id: "own1", email: "own1@x.test", name: "小甲", title: "", role: "SALES", password: "x" } })).id;
  录入人 = (await prisma.user.create({ data: { id: "rec1", email: "rec1@x.test", name: "小乙", title: "", role: "SALES", password: "x" } })).id;
  // 录入人有直属上级（审批人）；没审批人时二次新建自动放行，另见 ent-repeat-inquiry-v1.test.ts
  const 上级 = (await prisma.user.create({ data: { id: "mgr1", email: "mgr1@x.test", name: "小管", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 上级, bizRole: "sales_mgr", line: "内贸" }, { userId: 负责人, bizRole: "sales", line: "内贸" }, { userId: 录入人, bizRole: "sales", line: "内贸", managerId: 上级 }] });
  const 客户 = await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人, createdAt: new Date(Date.now() - 400 * 864e5), contacts: { create: { name: "", phone: 号码, isPrimary: true } } } });
  客户id = 客户.id;
  await prisma.project.create({ data: { name: "编的项目甲", customerId: 客户id, ownerId: 负责人, creatorId: 负责人, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: new Date(Date.now() - 400 * 864e5), updatedAt: new Date(Date.now() - 400 * 864e5) } });
  mocks.user = { id: 录入人, name: "小乙", role: "SALES", email: "rec1@x.test" };
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

const 批 = (status: string, decidedAt: Date | null) => prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: 录入人, prevAt: new Date(), approverId: "mgr1", status, decidedAt, decidedById: "mgr1" } });
const 同名别人 = async () => {
  const u = await prisma.user.create({ data: { id: "own2", email: "own2@x.test", name: "小丙", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  return prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: u.id, createdAt: new Date(Date.now() - 300 * 864e5), contacts: { create: { name: "", phone: "13900139000", isPrimary: true } } } });
};

describe("P-挂靠-06 批准后名字查重", () => {
  it("未批准：撞上这位照旧拦（行为不变）", async () => {
    const r = await 客户名查重(录入人, null, "编的客户甲");
    expect(r && "撞" in r).toBe(true);
    expect(await 名撞放行(录入人, "编的客户甲")).toBe(false);
  });
  it("批准后：名字撞上的就是这个号码的那位客户 -> 放行", async () => {
    await 批("已批准", new Date());
    expect(await 客户名查重(录入人, null, "编的客户甲")).toBeNull();
  });
  it("批准后：这位是本人名下（自己上次新建的）-> 也放行，不再「名下已有」", async () => {
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 录入人 } });
    expect(await 客户名查重(录入人, null, "编的客户甲")).toMatchObject({ 我名下: expect.anything() });
    await 批("已批准", new Date());
    expect(await 客户名查重(录入人, null, "编的客户甲")).toBeNull();
  });
  it("批准后：别人名下另一位同名客户（不是这个号码的）仍拦确认", async () => {
    await 批("已批准", new Date());
    const 别 = await 同名别人();
    const r = await 客户名查重(录入人, null, "编的客户甲");
    expect(r && "撞" in r && r.撞.客户id).toBe(别.id);
    expect(await 名撞放行(录入人, "编的客户甲")).toBe(false);
  });
  it("批准是本人的：别人（同事）的批准不让我放行", async () => {
    await prisma.entRepeatCreateGate.create({ data: { numberValue: 号码, userId: "own1", prevAt: new Date(), status: "已批准", decidedAt: new Date() } });
    expect(await 客户名查重(录入人, null, "编的客户甲")).not.toBeNull();
  });
  it("驳回 / 待审批：不放行", async () => {
    await 批("已拒绝", new Date());
    await 批("待审批", null);
    expect(await 客户名查重(录入人, null, "编的客户甲")).not.toBeNull();
  });
  it("批准超过 30 天（过期）：不放行；期内放行", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const 批时 = new Date(Date.now());
      vi.setSystemTime(批时);
      await 批("已批准", 批时);
      vi.setSystemTime(new Date(批时.getTime() + 29 * 864e5));
      expect(await 客户名查重(录入人, null, "编的客户甲")).toBeNull();
      vi.setSystemTime(new Date(批时.getTime() + 31 * 864e5));
      expect(await 客户名查重(录入人, null, "编的客户甲")).not.toBeNull();
    } finally { vi.useRealTimers(); }
  });
});
