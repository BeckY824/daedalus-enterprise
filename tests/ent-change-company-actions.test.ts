/**
 * 换公司带联系人（T-1335）的只读动作 查能换公司：能带时只回几样，带不了回一句话。号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));

import { 查能换公司 } from "@/app/(app)/projects/change-company-actions";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";

const 此刻 = new Date(1_700_020_000_000);
const 号 = "13800000001";
const 另号 = "13800000002";
let 我: string, 别人: string, A: string, 人id: string;

const 查 = (id = A, 值 = 号) => 查能换公司(id, { 类型: "手机号", 值 });
const 客户 = async (salesOwnerId: string, name: string, phone = "") => (await prisma.customer.create({ data: { name, phone, salesOwnerId } })).id;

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
  我 = await 造("cca-a");
  别人 = await 造("cca-b");
  mocks.user = { ...mocks.user, id: 我, name: 我 };
  A = await 客户(我, "示例老客户");
  人id = (await prisma.contact.create({ data: { customerId: A, name: "张三", position: "总监", phone: 号, wechat: "old_wx_001", email: "zs@example.com" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

const 拒 = (error: RegExp) => ({ ok: false, error: expect.stringMatching(error) });

describe("查能换公司", () => {
  it("能带：只回能不能、联系人 id / 姓名 / 职位、老客户名，电话微信邮箱不带出来；只读", async () => {
    expect(await 查()).toStrictEqual({ ok: true, 联系人: { id: 人id, name: "张三", position: "总监" }, 原客户名: "示例老客户" });
    expect(await prisma.contact.findUnique({ where: { id: 人id } })).toMatchObject({ customerId: A });
    expect(await prisma.customer.count()).toBe(1);
  });

  it("不归我、在公海、原客户id 空：同一句话", async () => {
    const 话 = 拒(/自己名下、不在公海/);
    expect(await 查("")).toStrictEqual(话);
    await prisma.customer.update({ where: { id: A }, data: { salesOwnerId: 别人 } });
    expect(await 查()).toStrictEqual(话);
    await prisma.customer.update({ where: { id: A }, data: { salesOwnerId: 我 } });
    await prisma.customerPool.create({ data: { customerId: A, reason: "测试" } });
    expect(await 查()).toStrictEqual(话);
  });

  it("号只记在客户本身、没有对应联系人", async () => {
    await prisma.contact.update({ where: { id: 人id }, data: { phone: "" } });
    await prisma.customer.update({ where: { id: A }, data: { phone: 号 } });
    expect(await 查()).toStrictEqual(拒(/只记在客户本身/));
  });

  it("联系人已经不在这家名下", async () => {
    await prisma.contact.update({ where: { id: 人id }, data: { customerId: await 客户(我, "示例新东家") } });
    expect(await 查()).toStrictEqual(拒(/已不在这家名下/));
  });

  it("号码还撞到别人的客户：回撞号那句，不带联系人", async () => {
    const 他的 = await 客户(别人, "示例别家");
    await prisma.contact.create({ data: { customerId: 他的, name: "王五", phone: 号 } });
    const r = await 查();
    expect(r).toStrictEqual({ ok: false, error: expect.any(String) });
    expect(r.ok ? "" : r.error).not.toMatch(/客户本身|名下、不在公海|已不在这家/);
    expect(r.ok ? "" : r.error).not.toBe("");
  });

  it("本人业务角色没了（改不了这位客户）、号码格式不对、不是企业版：都拒", async () => {
    expect(await 查(A, "123")).toMatchObject({ ok: false });
    await prisma.entMember.deleteMany({ where: { userId: 我 } });
    invalidateSettingsCache();
    expect(await 查()).toMatchObject({ ok: false });
    await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
    invalidateSettingsCache();
    expect(await 查(A, 另号)).toStrictEqual(拒(/已不在这家名下/));
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect(await 查()).toStrictEqual(拒(/这个版本没有/));
  });
});
