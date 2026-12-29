/**
 * T-1577：客户刚从我手里转走（两个窗口 / 别人先办了），再点转让要说清已经转走了，不再回「只能转出自己的」。
 * 从来不是我的照旧回原话；又换过人、我看不到的不写名字。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 已经转走话 } from "@/lib/enterprise/already-moved";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 补内贸线 } from "./helpers/seed-line";

const 拦话 = "只能转出自己的或直属下属的客户；别的找系统管理员转";
type 人 = { id: string; role: string };
let 老板: 人, 组长: 人, 小王: 人, 小李: 人, 小张: 人;
let 号 = 0;

async function 建(name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role, password: "x" } });
  return { id: u.id, role };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.id }; };
const 客户 = (salesOwnerId: string) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1380000${String(号).padStart(4, "0")}`, salesOwnerId } });
const 转 = (ids: string[], to: 人) => assignSalesOwner(ids, to.id, null, undefined, { 说明: "测试原因" });
/** 组长（直属上级）把小王的客户转走：直接生效，记录里是从小王手里出去的 */
async function 从小王转走(to: 人) {
  const c = await 客户(小王.id);
  当(组长);
  expect(await 转([c.id], to)).toMatchObject({ ok: true, updated: 1 });
  return c.id;
}

beforeEach(async () => {
  await resetDb();
  号 = 0;
  老板 = await 建("老板", "ADMIN");
  组长 = await 建("组长", "MANAGER");
  小王 = await 建("小王", "SALES");
  小李 = await 建("小李", "SALES");
  小张 = await 建("小张", "SALES");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 组长.id, bizRole: "sales_mgr" },
      ...[小王, 小李, 小张].map((p) => ({ userId: p.id, bizRole: "sales", managerId: 组长.id })),
    ],
  });
  当(老板);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
  await 补内贸线();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("刚从我手里转走", () => {
  it("说清转给了谁；就地改负责人同一句", async () => {
    const id = await 从小王转走(小李);
    当(小王);
    const 话 = "这位客户已经转给 小李 了，没再转一次";
    expect(await 转([id], 小张)).toEqual({ ok: false, error: 话 });
    expect(await 转([id], 小李)).toEqual({ ok: false, error: 话 });
    expect(await patchCustomer(id, "salesOwnerId", 小张.id)).toMatchObject({ ok: false, error: 话 });
  });
  it("超过 24 小时、只读角色回原话", async () => {
    const id = await 从小王转走(小李);
    const { at } = await prisma.customerOwnerLog.findFirstOrThrow({ where: { customerId: id } });
    expect(await 已经转走话(小王, [id], at.getTime() + 23 * 3600_000)).toContain("转给 小李");
    expect(await 已经转走话(小王, [id], at.getTime() + 25 * 3600_000)).toBeNull();
    await prisma.entMember.update({ where: { userId: 小王.id }, data: { bizRole: "coach" } });
    expect(await 已经转走话(小王, [id])).toBeNull();
  });
  it("又被转给第三位、我看不到的：不写名字", async () => {
    const id = await 从小王转走(小李);
    当(老板);
    expect(await 转([id], 小张)).toMatchObject({ ok: true, updated: 1 });
    当(小王);
    // 带上限定身份，看不看得到按真实可见范围判
    expect(await 以谁的身份(小王.id, () => 转([id], 小李))).toEqual({ ok: false, error: "这位客户已经转走了，没再转一次" });
  });
  it("现负责人停用、客户进了公海", async () => {
    const id = await 从小王转走(小李);
    await prisma.user.update({ where: { id: 小李.id }, data: { active: false } });
    当(小王);
    expect(await 转([id], 小张)).toEqual({ ok: false, error: "这位客户已经转走了，没再转一次" });
    await prisma.customerPool.create({ data: { customerId: id } });
    expect(await 转([id], 小张)).toEqual({ ok: false, error: "这位客户已经退回公海了，没再转一次" });
  });
  it("从来不是我的、一次选多位：原话；又回到我名下：照常能转", async () => {
    const 别人的 = await 客户(小李.id);
    const id = await 从小王转走(小李);
    当(小王);
    expect(await 转([别人的.id], 小张)).toEqual({ ok: false, error: 拦话 });
    expect(await 转([id, 别人的.id], 小张)).toEqual({ ok: false, error: 拦话 });
    当(组长);
    expect(await 转([id], 小王)).toMatchObject({ ok: true, updated: 1 });
    当(小王);
    expect(await 转([id], 小张)).toMatchObject({ ok: true, 申请移交: true });
  });
});
