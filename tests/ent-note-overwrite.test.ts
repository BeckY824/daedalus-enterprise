/**
 * T-1740：两个人先后改同一句客户备注，后存的不许盖掉先存的。就地改要带「打开时看到的」。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { patchCustomer } from "@/app/(app)/customers/actions";

let 甲: string, 乙: string, 客: string;
const 当 = (id: string, name: string) => { mocks.user = { ...mocks.user, id, name }; 忘掉企业版范围(); };
const 库里 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: 客 } })).remark;
const 存 = (v: string | null, 看到的?: string | null) => patchCustomer(客, "remark", v, undefined, 看到的);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 建 = async (name: string) => (await prisma.user.create({ data: { email: `${name}@t`, name, role: "ADMIN", password: "x" } })).id;
  甲 = await 建("测试甲");
  乙 = await 建("测试乙");
  await prisma.entMember.createMany({ data: [甲, 乙].map((userId) => ({ userId, bizRole: "sales" })) });
  客 = (await prisma.customer.create({ data: { name: "测试客户", remark: "原来的", salesOwnerId: 甲 } })).id;
  当(甲, "测试甲");
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("客户备注就地改：带打开时看到的", () => {
  it("两人先后改：后一位存不进去，说清谁改过，把新的那份带回来", async () => {
    expect(await 存("甲写的", "原来的")).toMatchObject({ ok: true });
    当(乙, "测试乙");
    const r = await 存("乙写的", "原来的");
    expect(r).toMatchObject({ ok: false, error: "这段刚被 测试甲 改过，先看看新的再存", 现: "甲写的" });
    expect(await 库里()).toBe("甲写的");
    // 看过新的再存：照常
    expect(await 存("乙合过的", "甲写的")).toMatchObject({ ok: true });
    expect(await 库里()).toBe("乙合过的");
  });

  it("原来是空的也拦", async () => {
    await prisma.customer.update({ where: { id: 客 }, data: { remark: null } });
    expect(await 存("甲写的", null)).toMatchObject({ ok: true });
    expect(await 存("乙写的", null)).toMatchObject({ ok: false, 现: "甲写的" });
  });

  it("同一人连着改两次、内容其实一样、换行写法不同：照常存", async () => {
    expect(await 存("第一行\n第二行", "原来的")).toMatchObject({ ok: true });
    expect(await 存("再改", "第一行\r\n第二行")).toMatchObject({ ok: true });
    expect(await 存("再改", "早就过时的")).toMatchObject({ ok: true });
  });

  it("别人改的是别的格：照常存", async () => {
    await prisma.customer.update({ where: { id: 客 }, data: { school: "别的格" } });
    expect(await 存("乙写的", "原来的")).toMatchObject({ ok: true });
  });

  it("没带打开时看到的：照旧直接存（同版本闸门的做法）", async () => {
    expect(await 存("直接写")).toMatchObject({ ok: true });
    expect(await 库里()).toBe("直接写");
  });
});
