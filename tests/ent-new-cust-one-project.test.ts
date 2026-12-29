/**
 * T-1675：销售管理新建客户、指给不归自己管的销售：客户一建好就转走，后面补项目时只在自己看得到的范围里数，
 * 数出 0 个又建一个，同一位客户多出一个同名项目。名字、号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档只建客户 } from "@/app/(app)/projects/actions";

const 起 = new Date(1_700_013_600_000);
let 管理: string, 市场: string, 别组: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 起 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  管理 = await 人("mgr", "sales_mgr", "内贸");
  市场 = await 人("mkt", "channel_ops");
  别组 = await 人("other", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(() => prisma.$disconnect());

const 客户格 = (分配: boolean) => ({
  name: "编造公司甲", phone: "13900001675", school: null, grade: null, major: null,
  followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: 别组, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
  ...(分配 ? { 项目分配: { 分配方式: 0 } } : {}),
});
const 弹窗 = (分配: boolean) => 建档只建客户({
  客户: 客户格(分配), 联系人: { name: "编造联系人", position: "采购", phone: "" },
  跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: "2023-11-15 10:00" },
} as never);
const 以 = <T,>(id: string, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, id, name: id }; return 以谁的身份(id, fn); };

describe("新建客户指给自己看不到的销售，只带一个项目", () => {
  it.each([["销售管理", () => 管理, false], ["市场成员", () => 市场, true]] as const)("弹窗：%s", async (_, 谁, 分配) => {
    const r = await 以(谁(), () => 弹窗(分配));
    expect(r).toMatchObject({ ok: true });
    const 项目 = await prisma.project.findMany({ select: { ownerId: true, contactId: true } });
    expect(项目).toEqual([{ ownerId: 别组, contactId: expect.any(String) }]);
    expect(await prisma.followUp.count({ where: { projectNode: { isNot: null } } })).toBe(1);
  });
  it.each([["销售管理", () => 管理, false], ["市场成员", () => 市场, true]] as const)("新建客户页：%s", async (_, 谁, 分配) => {
    const r = await 以(谁(), () => saveCustomer(客户格(分配) as Parameters<typeof saveCustomer>[0]));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.project.findMany({ select: { ownerId: true } })).toEqual([{ ownerId: 别组 }]);
  });
});
