/**
 * 换公司带联系人（T-1335 第一段）：核换公司 —— 老客户归我、不在公海、我能改，联系人还在它名下且带这个号。号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 核换公司 } from "@/lib/enterprise/change-company";
import { 补内贸线 } from "./helpers/seed-line";

const 此刻 = new Date(1_700_020_000_000);
const 号 = "13800000001";
const 另号 = "13800000002";
let 我: string, 别人: string, A: string;

const 核 = (交的: Parameters<typeof 核换公司>[2] = { phone: 号 }, id = A) => 核换公司(mocks.user, id, 交的);
const 客户 = async (salesOwnerId: string, phone = "") => (await prisma.customer.create({ data: { name: `客户${phone}${salesOwnerId.slice(-4)}`, phone, salesOwnerId } })).id;
const 人 = async (customerId: string, name: string, 补: { phone?: string; isPrimary?: boolean } = {}) =>
  (await prisma.contact.create({ data: { customerId, name, ...补 } })).id;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 造 = async (email: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    return id;
  };
  我 = await 造("cc-a");
  别人 = await 造("cc-b");
  await 补内贸线();
  mocks.user = { ...mocks.user, id: 我, name: 我 };
  A = await 客户(我);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("核换公司", () => {
  it("过：回老客户和带这个号的联系人，主要联系人优先", async () => {
    await 人(A, "先建的", { phone: 号 });
    const 主 = await 人(A, "主要的", { phone: 号, isPrimary: true });
    expect(await 核()).toMatchObject({ ok: true, 原: { id: A }, 号: { 类型: "手机号", 值: 号 }, 联系人: { id: 主, name: "主要的" } });
  });

  it("号只记在号码几行里的联系人也认；企业号码优先于联系人电话", async () => {
    const id = await 人(A, "张三", { phone: 另号 });
    const 第二位 = await 人(A, "李四");
    await prisma.contactMethod.create({ data: { customerId: A, contactId: 第二位, kind: "phone", value: 号, numberKey: 号, formatStatus: "ok" } });
    expect(await 核({ 企业号码: { 类型: "手机号", 值: 号 }, phone: 另号 })).toMatchObject({ ok: true, 联系人: { id: 第二位 } });
    expect(await 核({ phone: 另号 })).toMatchObject({ ok: true, 联系人: { id } });
  });

  it("不是企业版、号码格式不对：拒", async () => {
    await 人(A, "张三", { phone: 号 });
    expect(await 核({ phone: "123" })).toMatchObject({ ok: false });
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect(await 核()).toMatchObject({ ok: false });
  });

  it("老客户不归我、在公海、我不能改：拒", async () => {
    const 他的 = await 客户(别人);
    await 人(他的, "张三", { phone: 号 });
    expect(await 核({ phone: 号 }, 他的)).toMatchObject({ ok: false, error: expect.stringMatching(/自己名下/) });
    await 人(A, "李四", { phone: 另号 });
    await prisma.customerPool.create({ data: { customerId: A, reason: "测试" } });
    expect(await 核({ phone: 另号 })).toMatchObject({ ok: false, error: expect.stringMatching(/自己名下/) });
    await prisma.customerPool.deleteMany({});
    await prisma.entMember.deleteMany({ where: { userId: 我 } });
    invalidateSettingsCache();
    const r = await 核({ phone: 另号 });
    expect(r).toMatchObject({ ok: false });
    expect(r).not.toMatchObject({ error: expect.stringMatching(/自己名下|联系人/) });
  });

  it("号码只记在客户本身、没有对应联系人", async () => {
    await prisma.customer.update({ where: { id: A }, data: { phone: 号 } });
    await 人(A, "张三");
    expect(await 核()).toMatchObject({ ok: false, error: expect.stringMatching(/只记在客户本身/) });
  });

  it("联系人已不在这家名下（含删掉的）", async () => {
    const id = await 人(A, "张三", { phone: 号 });
    await prisma.contact.update({ where: { id }, data: { customerId: await 客户(我, 另号) } });
    const 话 = { ok: false, error: expect.stringMatching(/已不在这家名下/) };
    expect(await 核()).toMatchObject(话);
    await prisma.contact.update({ where: { id }, data: { customerId: A, deletedAt: 此刻 } });
    expect(await 核()).toMatchObject(话);
  });

  it("号码还撞到别人的客户：拒", async () => {
    await 人(A, "张三", { phone: 号 });
    await 人(await 客户(别人), "王五", { phone: 号 });
    const r = await 核();
    expect(r).toMatchObject({ ok: false });
    expect(r).not.toMatchObject({ error: expect.stringMatching(/客户本身|名下/) });
  });

  it("撞到的别人客户本人点过「不是」：不再拦", async () => {
    await 人(A, "张三", { phone: 号 });
    const 他的 = await 客户(别人);
    await 人(他的, "王五", { phone: 号 });
    await prisma.entDupeHit.create({ data: { userId: 我, customerId: 他的, keyType: "手机号", keyValue: 号, entry: "手工建档", action: "拦截", repeatChoice: "填理由新建", createdAt: 此刻 } });
    expect(await 核()).toMatchObject({ ok: true });
  });
});
