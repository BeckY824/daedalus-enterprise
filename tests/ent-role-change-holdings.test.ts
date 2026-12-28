/**
 * T-1503：改业务角色后不再有销售角色、名下还有在手客户 / 没结束的项目 / 没完成的待办 → 先回 要确认，确认了才存。
 * 公海客户、公海和已结束的项目、做完的待办不算；仍有销售角色的（销售管理、兼任）不提示。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null }, 项目模式: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.项目模式 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 设成员 } from "@/app/(app)/settings/org-actions";

let 老板: string, 销售: string, 上级: string, 号 = 0;
const 建人 = async (email: string, name: string) => (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } })).id;
const 建客户 = async (salesOwnerId: string) => (await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } })).id;
const 建项目 = (customerId: string, 改: object = {}) => prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId: 销售, creatorId: 销售, phase: "线索", ...改 } });
const 建待办 = (customerId: string, done = false) => prisma.task.create({ data: { title: "回电", customerId, ownerId: 销售, done } });
const 角色 = async (id = 销售) => (await prisma.entMember.findUnique({ where: { userId: id } }))?.bizRole;

beforeEach(async () => {
  await resetDb();
  mocks.项目模式 = true;
  老板 = await 建人("boss", "老板");
  销售 = await 建人("s1", "小王");
  上级 = await 建人("m1", "老李");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 销售, bizRole: "sales" }, { userId: 上级, bizRole: "sales_mgr" }] });
  mocks.user = { ...mocks.user, id: 老板, role: "ADMIN" };
});

/** 在手 2 位客户、1 个项目、1 条待办，外加一圈不该算的 */
const 备好 = async () => {
  const a = await 建客户(销售);
  await 建客户(销售);
  const 公海 = await 建客户(销售);
  await prisma.customerPool.create({ data: { customerId: 公海, reason: "手动" } });
  const 删了 = await 建客户(销售);
  await prisma.customer.update({ where: { id: 删了 }, data: { deletedAt: new Date(0) } });
  await 建客户(上级);
  await 建项目(a);
  await 建项目(a, { result: "丢单" });
  await 建项目(a, { pooledAt: new Date(0) });
  await 建待办(a);
  await 建待办(a, true);
};

describe("改角色先报名下还有什么", () => {
  it("销售→渠道运营 / 市场管理 / 教练：不保存，三样都报，带去处；公海、删掉、丢单、做完的不算", async () => {
    await 备好();
    for (const bizRole of ["channel_ops", "marketing_mgr", "coach"]) {
      const r = await 设成员(销售, { bizRole });
      const 话 = `小王名下还有 2 位客户、1 个项目、1 条待办。${bizRole === "coach" ? "改了角色后，TA 自己办不了这些，" : "改了角色后，再转客户时这些待办不会跟着走，"}建议先转走再改。`;
      expect(r).toMatchObject({ ok: false, 要确认: 话, 名下: { 话, 去处: { 链接: `/customers?ownerId=${销售}` } } });
      expect(await 角色()).toBe("sales");
    }
    expect(await prisma.auditLog.count()).toBe(0);
  });
  it("确认后存成；存成后再来一次不再问", async () => {
    await 备好();
    expect(await 设成员(销售, { bizRole: "channel_ops" }, true)).toEqual({ ok: true });
    expect(await 角色()).toBe("channel_ops");
    expect(await 设成员(销售, { bizRole: "channel_ops" })).toEqual({ ok: true });
  });
  it("同时改角色和上级：没确认两样都不写，确认了两样都写", async () => {
    await 备好();
    expect(await 设成员(销售, { bizRole: "channel_ops", managerId: 上级 })).toMatchObject({ ok: false });
    expect((await prisma.entMember.findUnique({ where: { userId: 销售 } }))?.managerId).toBeNull();
    expect(await 设成员(销售, { bizRole: "channel_ops", managerId: 上级 }, true)).toEqual({ ok: true });
    expect(await prisma.entMember.findUnique({ where: { userId: 销售 } })).toMatchObject({ bizRole: "channel_ops", managerId: 上级 });
  });
  it("名下没东西直接存；为 0 的不写，没待办就不提待办", async () => {
    expect(await 设成员(销售, { bizRole: "channel_ops" })).toEqual({ ok: true });
    await 设成员(销售, { bizRole: "sales" });
    await 建客户(销售);
    expect(await 设成员(销售, { bizRole: "channel_ops" })).toMatchObject({ 要确认: "小王名下还有 1 位客户。建议先转走再改。" });
  });
  it("仍有销售角色（销售管理、兼市场）不提示；只改别的也不提示", async () => {
    await 备好();
    expect(await 设成员(销售, { line: "内贸" })).toEqual({ ok: true });
    expect(await 设成员(销售, { bizRole: ["sales", "channel_ops"] as never })).toEqual({ ok: true });
    expect(await 设成员(销售, { bizRole: "sales_mgr" })).toEqual({ ok: true });
  });
  it("改成总管理：照样能办，不提示", async () => {
    await 备好();
    expect(await 设成员(销售, { bizRole: "director" })).toMatchObject({ ok: true });
    expect(await 角色()).toBe("director");
  });
  it("没开项目模式：不数项目", async () => {
    mocks.项目模式 = false;
    await 备好();
    expect(await 设成员(销售, { bizRole: "channel_ops" })).toMatchObject({ 要确认: expect.stringContaining("2 位客户、1 条待办。") });
  });
  it("只读管理员仍被拦，带确认也不行", async () => {
    await 备好();
    await prisma.entMember.update({ where: { userId: 上级 }, data: { bizRole: "admin" } });
    mocks.user = { ...mocks.user, id: 上级 };
    expect(await 设成员(销售, { bizRole: "channel_ops" }, true)).toMatchObject({ ok: false, error: "只有总管理能改组织架构" });
    expect(await 角色()).toBe("sales");
  });
});
