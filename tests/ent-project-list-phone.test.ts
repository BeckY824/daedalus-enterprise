/** T-1760 项目行的联系电话：打码同客户列表，客户看不到的不下发，看板卡片不带 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读项目列表, 读看板一列, 看板卡片版 } from "@/lib/project/list";

type 人 = { id: string; name: string; role: string };
const 人们: Record<string, 人> = {};
const 号 = "13800001111";

const 读 = async (谁: 人) => {
  mocks.user = { ...mocks.user, id: 谁.id, name: 谁.name, role: 谁.role };
  忘掉企业版范围();
  return 以谁的身份(谁.id, () => 读项目列表(谁, { pageSize: "100" }));
};
const 电话们 = async (谁: 人) => Object.fromEntries((await 读(谁)).行.map((r) => [r.name, r.phone]));

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
    const id = (await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
    人们[名] = { id, name: 名, role };
  };
  await 建人("销管", "SALES", "sales_mgr");
  await 建人("甲", "SALES", "sales", 人们.销管.id);
  await 建人("乙", "SALES", "sales");
  await 建人("教练", "SALES", "coach", 人们.销管.id);
  const 建 = async (名: string, 客户主: string | null, 项目主: string, 联系人号: string | null) => {
    const c = await prisma.customer.create({
      data: { name: `客${名}`, salesOwnerId: 客户主 ? 人们[客户主].id : null, ...(客户主 ? {} : { pool: { create: {} } }), ...(联系人号 ? { contacts: { create: { name: "联", phone: 联系人号, isPrimary: true } } } : {}) },
    });
    await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 人们[项目主].id } });
  };
  await 建("有号", "甲", "甲", 号);
  await 建("没号", "甲", "甲", null);
  await 建("公海客", null, "甲", 号);
  await 建("别人客", "乙", "甲", 号);
});
afterAll(() => vi.unstubAllEnvs());

describe("项目行联系电话", () => {
  it("销售看自己的：取主联系人号、全出；没号 = null；公海客户不出原号；看不到客户的不出", async () => {
    const t = await 电话们(人们.甲);
    expect(t.有号).toBe(号);
    expect(t.没号).toBeNull();
    expect(t.公海客).not.toBe(号);
    expect(t.别人客 ?? null).toBeNull();
  });
  it("主管看下属的：全出", async () => {
    expect((await 电话们(人们.销管)).有号).toBe(号);
  });
  it("教练：页面数据里没有原号码", async () => {
    const d = await 读(人们.教练);
    expect(d.行.length).toBeGreaterThan(0);
    expect(JSON.stringify(d.行)).not.toContain(号);
  });
  it("看板卡片不带电话", async () => {
    const d = await 读(人们.甲);
    expect("phone" in 看板卡片版(d.行[0])).toBe(false);
    const 列 = await 以谁的身份(人们.甲.id, () => 读看板一列(人们.甲, {}, "潜客培育", 0, 20));
    for (const r of 列?.行 ?? []) expect("phone" in r).toBe(false);
  });
});
