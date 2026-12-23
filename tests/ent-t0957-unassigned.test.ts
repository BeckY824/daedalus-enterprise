/**
 * T-0957 审后修：设了「只看某人」的人（P-看-09）不能改、挂、删、撤销移出自己名下的「未归属」联系人，回同一句，库一行不变。
 * 撤销删除只认能恢复（P-删-02）：回收站副手兼「只看」也能。没设的人照旧能改、能挂、能删。动作全走真库。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "看", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键, 回收站副手键 } from "@/lib/enterprise/org-core";
import { 只看某人话 } from "@/lib/enterprise/permissions";
import { deleteUnassignedContact, restoreContact, saveUnassignedContact, undoDetachContact } from "@/app/(app)/customers/[id]/actions";

let 看: string, 目标: string, 我客: string, 他客: string;
const 重算 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 设只看 = async (开: boolean) => { await setSetting(只看某人键, 开 ? { [看]: 目标 } : {}); 重算(); };
const 以看 = <T,>(fn: () => Promise<T>) => { mocks.user.id = 看; 忘掉企业版范围(); return 以谁的身份(看, fn); };
const 库 = async () => ({ 散: await prisma.unassignedContact.findMany({ orderBy: { id: "asc" } }), 挂: await prisma.contact.findMany({ orderBy: { id: "asc" } }), 账: await prisma.auditLog.count() });
const 删掉的 = {
  哪种: "未归属" as const, id: "u2", name: "李经理", position: null, phone: null, email: null, wechat: null, remark: null, fromCustomerId: null, fromCustomerName: null,
  followUpIds: null, detachedAt: new Date(0).toISOString(), createdAt: new Date(0).toISOString(),
};
const 拒 = { ok: false, error: 只看某人话 };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  const 人 = async (名: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email: `t0957-${名}@x.com`, name: 名, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line: "内贸" } });
    return id;
  };
  看 = await 人("看", "sales"); 目标 = await 人("目标", "sales");
  const 客 = async (name: string, salesOwnerId: string) => (await prisma.customer.create({ data: { name, phone: "", salesOwnerId, bizLine: "内贸" } })).id;
  我客 = await 客("QA甲公司", 看); 他客 = await 客("QA乙公司", 目标);
  await prisma.unassignedContact.create({ data: { id: "u1", name: "王经理", position: "采购", ownerId: 看, fromCustomerId: 我客, fromCustomerName: "QA甲公司" } });
  await 设只看(true);
});
afterEach(() => { vi.unstubAllEnvs(); 重算(); });
afterAll(() => prisma.$disconnect());

describe("设了「只看某人」：未归属联系人一律不能动", () => {
  const 拒且不变 = async (fn: () => Promise<unknown>) => {
    const 前 = await 库();
    expect(await 以看(fn)).toEqual(拒);
    expect(await 库()).toEqual(前);
  };
  it("改资料", () => 拒且不变(() => saveUnassignedContact({ id: "u1", name: "改了名", phone: "13700000001" })));
  it("彻底删除", () => 拒且不变(() => deleteUnassignedContact("u1")));
  it("挂到自己的客户、挂到被看那个人的客户", async () => {
    await 拒且不变(() => saveUnassignedContact({ id: "u1", name: "王经理", customerId: 我客 }));
    await 拒且不变(() => saveUnassignedContact({ id: "u1", name: "王经理", customerId: 他客 }));
  });
  it("撤销移出", () => 拒且不变(() => undoDetachContact("u1", false)));
  it("撤销删除：不是回收站副手的不能，库不变", async () => {
    const 前 = await 库();
    expect(await 以看(() => restoreContact(删掉的))).toEqual({ ok: false, error: "只有系统管理员或回收站副手能恢复删掉的记录" });
    expect(await 库()).toEqual(前);
  });
  it("撤销删除：回收站副手照样能（P-删-02，和回收站「恢复」一致）", async () => {
    await setSetting(回收站副手键, [看]); 重算();
    expect(await 以看(() => restoreContact(删掉的))).toMatchObject({ ok: true });
    expect((await prisma.unassignedContact.findUniqueOrThrow({ where: { id: "u2" } })).name).toBe("李经理");
  });
});

describe("没设的人照旧", () => {
  beforeEach(() => 设只看(false));
  it("改资料、挂到自己的客户", async () => {
    expect(await 以看(() => saveUnassignedContact({ id: "u1", name: "改了名" }))).toMatchObject({ ok: true });
    expect((await prisma.unassignedContact.findUniqueOrThrow({ where: { id: "u1" } })).name).toBe("改了名");
    expect(await 以看(() => saveUnassignedContact({ id: "u1", name: "改了名", customerId: 我客 }))).toMatchObject({ ok: true });
    expect(await prisma.unassignedContact.count()).toBe(0);
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: "u1" } })).customerId).toBe(我客);
  });
  it("彻底删除", async () => {
    expect(await 以看(() => deleteUnassignedContact("u1"))).toMatchObject({ ok: true });
    expect(await prisma.unassignedContact.count()).toBe(0);
  });
  it("撤销移出", async () => {
    expect(await 以看(() => undoDetachContact("u1", false))).toMatchObject({ ok: true });
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: "u1" } })).customerId).toBe(我客);
  });
});
