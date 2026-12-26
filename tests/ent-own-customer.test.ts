/**
 * T-1214 自己的老客户（服务端）：同名项目拦一次、照建放行、两人同时建只成一个；首条沟通必填（照现状）；客户资料只给客户负责人。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "own_me", name: "own_me", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 给客户建项目, 新项目分配数据 } from "@/app/(app)/customers/[id]/project-actions";
import { 北京日期 } from "./helpers/beijing-date";

const 我 = "own_me", 别人 = "own_peer";
let 客: string;
const 建 = (名: string, 多: { 照建?: boolean; 内容?: string } = {}) => 以谁的身份(我, () => 给客户建项目({
  customerId: 客,
  项目: { name: 名, amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
  跟进: { type: "PHONE", content: 多.内容 ?? "聊了需求", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
  ...(多.照建 === undefined ? {} : { 照建: 多.照建 }),
}));
const 项数 = () => prisma.project.count({ where: { customerId: 客 } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const id of [我, 别人]) {
    await prisma.user.create({ data: { id, email: `${id}@x.com`, name: id === 我 ? "王示例" : "李样例", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
  }
  忘掉企业版范围();
  客 = (await prisma.customer.create({ data: { name: "示例科技公司", phone: "13800000004", salesOwnerId: 我, extra: { create: { level: "A" } }, contacts: { create: { name: "赵虚构", isPrimary: true } } } })).id;
  await prisma.project.create({ data: { name: "一期扩产", customerId: 客, ownerId: 我, creatorId: 我, phase: "线索", node: "潜客培育" } });
});

describe("同名项目", () => {
  it("照建=false 拦下并说谁负责、到哪一步；照建=true 建；换个名字不拦", async () => {
    const r = await 建(" 一期扩产 ", { 照建: false });
    expect(r).toMatchObject({ ok: false, 同名项目: true });
    expect(!r.ok && r.error).toMatch(/已有同名项目：一期扩产（王示例负责，线索 · .+）/);
    expect(await 项数()).toBe(1);
    expect(await 建("一期扩产", { 照建: true })).toMatchObject({ ok: true });
    expect(await 建("二期", { 照建: false })).toMatchObject({ ok: true });
    expect(await 项数()).toBe(3);
  });
  it("回包丢了再发：带回撞上的是哪个、是不是我建的、建了多久；库里不多一个", async () => {
    const 现在 = new Date("2000-03-07T02:00:00Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(现在);
    const 丢了 = await 建("回包丢了", { 照建: false });
    await prisma.project.updateMany({ where: { customerId: 客, name: "回包丢了" }, data: { createdAt: new Date(现在.getTime() - 5000) } });
    const 再 = await 建("回包丢了", { 照建: false });
    expect(再).toMatchObject({ ok: false, 同名: { id: 丢了.ok ? 丢了.projectId : "", 我建的: true } });
    expect(!再.ok && 再.同名!.建了毫秒).toBe(5000);
    vi.useRealTimers();
    expect(await 项数()).toBe(2);
    await prisma.project.updateMany({ where: { customerId: 客, name: "一期扩产" }, data: { ownerId: 别人, creatorId: 别人 } });
    expect(await 建("一期扩产", { 照建: false })).toMatchObject({ 同名: { 我建的: false } });
  });
  it("已经结束的同名项目不算；没带 照建 的老调用不查", async () => {
    expect(await 建("一期扩产")).toMatchObject({ ok: true });
    await prisma.project.updateMany({ where: { customerId: 客 }, data: { result: "终止" } });
    expect(await 建("一期扩产", { 照建: false })).toMatchObject({ ok: true });
  });
  it("两下同时建同一个新名字：只成一个，另一个拿到同名提示", async () => {
    const 果 = await Promise.all([建("三期", { 照建: false }), 建("三期", { 照建: false })]);
    expect(果.filter((r) => r.ok)).toHaveLength(1);
    expect(果.find((r) => !r.ok)).toMatchObject({ 同名项目: true });
    expect(await 项数()).toBe(2);
  });
});

describe("首条沟通必填", () => {
  it("内容空照旧拒，项目也不建；旧的 不记沟通 带来也不认", async () => {
    expect(await 建("甲", { 内容: "  " })).toMatchObject({ ok: false });
    const 带旧参 = await 以谁的身份(我, () => 给客户建项目({
      customerId: 客, 不记沟通: true,
      项目: { name: "乙", amount: 0, currency: "CNY", ownerId: 我, 业务线: "内贸" },
      跟进: { type: "PHONE", content: "", occurredAt: `${北京日期()} 00:00`, 节点: "潜客培育", 明确回复: false },
    } as Parameters<typeof 给客户建项目>[0]));
    expect(带旧参).toMatchObject({ ok: false });
    expect(await 项数()).toBe(1);
  });
});

describe("老客户资料", () => {
  it("客户负责人看到级别、主要联系人、最近一次沟通、可记的项目；别人不给", async () => {
    await 建("带沟通", { 内容: "约了下周看样" });
    const d = await 以谁的身份(我, () => 新项目分配数据(客));
    expect(d?.资料).toMatchObject({ 级别: "A", 联系人: "赵虚构", 最近沟通: { 内容: "约了下周看样" } });
    expect(d?.资料?.项目们.map((x) => x.name)).toEqual(expect.arrayContaining(["一期扩产", "带沟通"]));
    mocks.user = { ...mocks.user, id: 别人 };
    expect((await 以谁的身份(别人, () => 新项目分配数据(客)))?.资料).toBeUndefined();
    mocks.user = { ...mocks.user, id: 我 };
  });
});
