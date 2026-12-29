/** T-1604：别人删了客户，告诉客户负责人；一起进回收站的同事项目，告诉项目负责人。自己删的、停用的不发 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { deleteCustomers } from "@/app/(app)/customers/actions";

const 当 = (id: string, role: string) => { mocks.user = { ...mocks.user, id, name: id, role }; };
let 序 = 0;
const 客户 = async (ownerId: string) => (await prisma.customer.create({ data: { name: `编造客户${++序}`, phone: "", salesOwnerId: ownerId } })).id;
const 项目 = (ownerId: string, customerId: string, name: string) => prisma.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } });
const 收到 = async (userId: string) => (await prisma.entNotice.findMany({ where: { userId, kind: "回收" } })).map((n) => n.title);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [id, role, bizRole] of [["老板", "ADMIN", "director"], ["乙", "SALES", "sales"], ["丙", "SALES", "sales"]]) {
    await prisma.user.create({ data: { id, email: id, name: id, title: "", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  await setSetting("business", { projectMode: true });
  当("老板", "ADMIN");
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("客户被删告诉负责人", () => {
  it("一批删几位：每位负责人一条，写客户名；同事负责的项目告诉项目负责人", async () => {
    const a = await 客户("乙"), b = await 客户("乙");
    await 项目("乙", a, "乙自己的项目");
    await 项目("丙", a, "丙的项目");
    expect(await deleteCustomers([a, b])).toMatchObject({ ok: true, deleted: 2 });
    const 乙的 = await 收到("乙");
    expect(乙的).toHaveLength(1);
    expect(乙的[0]).toContain("老板 删除了你负责的客户");
    expect(乙的[0]).toContain("编造客户");
    expect(乙的[0]).not.toContain("乙自己的项目");
    expect(await 收到("丙")).toEqual(["老板 删除了你负责的项目「丙的项目」"]);
    expect(await 收到("老板")).toEqual([]);
  });

  it("自己删自己的、负责人已停用：不发", async () => {
    const a = await 客户("乙"), b = await 客户("丙");
    await prisma.user.update({ where: { id: "丙" }, data: { active: false } });
    expect(await deleteCustomers([b])).toMatchObject({ ok: true });
    当("乙", "SALES");
    expect(await deleteCustomers([a])).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { kind: "回收" } })).toBe(0);
  });
});
