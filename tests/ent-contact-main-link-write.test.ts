/**
 * T-0445：新建联系人的入口在创建它的同一个事务里写主客户挂靠行（真写库）。
 * 这里实测：线索转客户（嵌套新建）、记主客户挂靠 的幂等 / 团队版不写。静态守卫在 contact-main-link-guard.test.ts
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "QA", email: "qa-link", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: false }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { convertLead } from "@/app/(app)/leads/actions";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  const u = await prisma.user.create({ data: { email: "qa-link", name: "QA", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales,director" } });
  mocks.user = { ...mocks.user, id: u.id };
});
afterEach(() => vi.unstubAllEnvs());

describe("线索转客户：新建的联系人当场有主客户挂靠行", () => {
  it("有联系人名：挂靠行 = 联系人 + 新客户", async () => {
    const l = await prisma.lead.create({ data: { name: "测试线索甲", contact: "测试联系人", phone: "13900001111", source: "官网注册", status: "待跟进" } });
    const r = await convertLead(l.id);
    if (!r.ok) throw Error(r.error);
    const 人 = await prisma.contact.findFirstOrThrow({ where: { customerId: r.customerId } });
    expect(await prisma.contactCustomer.count({ where: { contactId: 人.id, customerId: r.customerId } })).toBe(1);
  });
});

describe("记主客户挂靠", () => {
  it("幂等：调两次只有一行；团队版（开关关着）不写", async () => {
    const c = (await prisma.customer.create({ data: { name: "测试客户", phone: "", salesOwnerId: mocks.user.id } })).id;
    const p = (await prisma.contact.create({ data: { name: "测试人", customerId: c, isPrimary: true } })).id;
    await 记主客户挂靠(prisma, p, c);
    await 记主客户挂靠(prisma, p, c);
    expect(await prisma.contactCustomer.count({ where: { contactId: p } })).toBe(1);
    await prisma.contactCustomer.deleteMany();
    vi.stubEnv("CRM_ENTERPRISE", "");
    await 记主客户挂靠(prisma, p, c);
    expect(await prisma.contactCustomer.count()).toBe(0);
  });
});
