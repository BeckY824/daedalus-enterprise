/**
 * T-1358 / E-1666：联系人「移出」再挂回要全部还原（性别、生日、爱好、地址、号码种类、项目角色、关联客户）。
 * 名字、号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import {
  detachContact, undoDetachContact, saveUnassignedContact, deleteContact, restoreContact, deleteUnassignedContact,
} from "@/app/(app)/customers/[id]/actions";
import ContactsPage from "@/app/(app)/contacts/page";

let A: string, B: string, C: string, 王: string, 项1: string, 项2: string, 别项: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await raw.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
  mocks.user.id = u.id;
  await raw.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  await setSetting("business", { projectMode: true });
  const 客 = async (name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: u.id } })).id;
  [A, B, C] = [await 客("甲公司"), await 客("乙公司"), await 客("丙公司")];
  王 = (await raw.contact.create({
    data: { customerId: A, name: "王经理", phone: "13900000001", remark: "爱喝茶", isPrimary: true, gender: "女", birthday: "1990-01-02", hobby: "钓鱼", address: "某路 1 号" },
  })).id;
  await raw.contactCustomer.createMany({ data: [{ contactId: 王, customerId: A }, { contactId: 王, customerId: C, note: "顾问" }] });
  const 号 = (kind: string, value: string, numberKey = value) => raw.contactMethod.create({ data: { customerId: A, contactId: 王, kind, value, numberKey } });
  await 号("phone", "13900000001");
  await 号("phone", "13900000002");
  await 号("whatsapp", "+6591234567", "6591234567");
  const 项 = async (name: string, customerId: string, 补 = {}) => (await raw.project.create({ data: { name, customerId, ownerId: u.id, creatorId: u.id, ...补 } })).id;
  项1 = await 项("项目一", A, { contactId: 王, brokerContactId: 王 });
  项2 = await 项("项目二", A);
  别项 = await 项("丙的项目", C);
  await raw.projectContact.createMany({
    data: [{ projectId: 项1, contactId: 王, roles: '["决策人"]', stance: "支持" }, { projectId: 项2, contactId: 王, roles: '["使用人"]' }, { projectId: 别项, contactId: 王, stance: "中立" }],
  });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => prisma.$disconnect());

const 现状 = async () => {
  const c = await raw.contact.findUniqueOrThrow({ where: { id: 王 } });
  return {
    性别: c.gender, 生日: c.birthday, 爱好: c.hobby, 地址: c.address, 备注: c.remark, 关键: c.isPrimary, 客户: c.customerId,
    号: (await raw.contactMethod.findMany({ where: { contactId: 王 } })).map((m) => `${m.kind} ${m.value}`).sort(),
    关联: (await raw.contactCustomer.findMany({ where: { contactId: 王 } })).map((l) => `${l.customerId} ${l.note ?? ""}`).sort(),
    项目: (await raw.projectContact.findMany({ where: { contactId: 王 } })).map((p) => `${p.projectId} ${p.roles ?? ""} ${p.stance ?? ""}`).sort(),
    主联系: (await raw.project.findMany({ where: { contactId: 王 } })).map((p) => p.id),
    承接: (await raw.project.findMany({ where: { brokerContactId: 王 } })).map((p) => p.id),
  };
};
const 移出 = async () => { expect(await detachContact(王)).toMatchObject({ ok: true }); };
/** 联系人页表单那样：原样带上未归属那行的几格 */
const 挂回 = async (customerId: string, 改: Record<string, unknown> = {}) => {
  const u = await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } });
  return saveUnassignedContact({ id: 王, name: u.name, phone: u.phone ?? "", remark: u.remark ?? "", customerId, ...改 });
};

describe("T-1358 移出再挂回", () => {
  it("1 马上撤销：全部还原，号码种类也还原，备注不留重复的号码行", async () => {
    const 前 = await 现状();
    await 移出();
    expect(await undoDetachContact(王, true)).toMatchObject({ ok: true });
    expect(await 现状()).toEqual(前);
  });

  it("2 过几天从联系人页挂回原客户：同上", async () => {
    const 前 = await 现状();
    await 移出();
    expect(await 挂回(A, { isPrimary: true })).toMatchObject({ ok: true });
    expect(await 现状()).toEqual(前);
  });

  it("3 挂到另一位客户：资料和号码跟人走，原客户的项目角色和关联不带过去", async () => {
    const 前 = await 现状();
    await 移出();
    expect(await 挂回(B)).toMatchObject({ ok: true });
    const 后 = await 现状();
    expect(后).toMatchObject({ 性别: 前.性别, 生日: 前.生日, 爱好: 前.爱好, 地址: 前.地址, 备注: "爱喝茶", 客户: B, 号: 前.号, 主联系: [], 承接: [] });
    expect(后.项目).toEqual([`${别项}  中立`]);
    expect(后.关联).toEqual([`${B} `, `${C} 顾问`].sort());
  });

  it("4 项目删了跳过那一行；只是结束、换了负责人照还", async () => {
    await 移出();
    await raw.project.delete({ where: { id: 项2 } });
    const 别人 = await raw.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
    await raw.project.update({ where: { id: 项1 }, data: { ownerId: 别人.id, phase: "已结束" } });
    expect(await undoDetachContact(王, true)).toMatchObject({ ok: true });
    expect((await 现状()).项目).toEqual([`${项1} ["决策人"] 支持`, `${别项}  中立`].sort());
  });

  it("5 号码被别人用了：说清撞哪个号，人和快照不丢，改好能再挂", async () => {
    await 移出();
    const 李 = await raw.contact.create({ data: { customerId: B, name: "李助理" } });
    await raw.contactMethod.create({ data: { customerId: B, contactId: 李.id, kind: "whatsapp", value: "+6591234567", numberKey: "6591234567" } });
    const 原行 = await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } });
    for (const r of [await undoDetachContact(王, true), await 挂回(A)]) {
      expect(r.ok).toBe(false);
      expect((r as { error: string }).error).toContain("+6591234567");
    }
    expect(await raw.contact.count({ where: { id: 王 } })).toBe(0);
    expect(await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } })).toEqual(原行);
    expect(await 挂回(A, { remark: 原行.remark!.split("\n").filter((l) => !l.includes("+6591234567")).join("\n") })).toMatchObject({ ok: true });
    expect((await 现状()).号).toEqual(["phone 13900000001", "phone 13900000002"]);
  });

  it("5 手机格被别人用了：在页面上换个号就能挂，换下来的旧号不带回来", async () => {
    await 移出();
    await raw.contact.create({ data: { customerId: B, name: "李助理", phone: "13900000001" } });
    expect((await 挂回(A)).ok).toBe(false);
    expect(await 挂回(A, { phone: "13900000009" })).toMatchObject({ ok: true });
    expect((await 现状()).号).toEqual(["phone 13900000002", "phone 13900000009", "whatsapp +6591234567"]);
  });

  it("5 移出那刻就和别人重着的号、和客户主号相同的号：挂回不拦", async () => {
    await raw.customer.update({ where: { id: A }, data: { phone: "13900000001" } });
    const 李 = await raw.contact.create({ data: { customerId: B, name: "李助理" } });
    await raw.contactMethod.create({ data: { customerId: B, contactId: 李.id, kind: "phone", value: "13900000002", numberKey: "13900000002" } });
    const 前 = await 现状();
    await 移出();
    expect(await undoDetachContact(王, true)).toMatchObject({ ok: true });
    expect(await 现状()).toEqual(前);
    expect(await raw.contactMethod.count({ where: { customerId: A, numberKey: "13900000001" } })).toBe(1);
  });

  it("6 移出期间另设了关键：马上撤销还原成关键；过几天按页面选的来", async () => {
    await 移出();
    const 李 = await raw.contact.create({ data: { customerId: A, name: "李助理", isPrimary: true } });
    expect(await undoDetachContact(王, true)).toMatchObject({ ok: true });
    expect((await 现状()).关键).toBe(true);
    await raw.contact.update({ where: { id: 李.id }, data: { isPrimary: true } });
    await raw.contact.update({ where: { id: 王 }, data: { isPrimary: true } });
    await 移出();
    await raw.contact.update({ where: { id: 李.id }, data: { isPrimary: true } });
    expect(await 挂回(A)).toMatchObject({ ok: true });
    expect((await 现状()).关键).toBe(false);
    expect((await raw.contact.findUniqueOrThrow({ where: { id: 李.id } })).isPrimary).toBe(true);
  });

  it("7 没有快照的老行照原来挂回", async () => {
    await 移出();
    await raw.unassignedContact.update({ where: { id: 王 }, data: { snapshot: null } });
    expect(await 挂回(A)).toMatchObject({ ok: true });
    expect(await 现状()).toMatchObject({ 性别: null, 项目: [], 客户: A });
  });

  it("8 彻底删未归属再撤销：快照跟着回来，交给浏览器的不带明文", async () => {
    const 前 = await 现状();
    await 移出();
    const r = await deleteUnassignedContact(王);
    if (!r.ok) throw new Error(r.error);
    const 交出 = JSON.stringify({ ...r.快照, remark: null, phone: null });
    for (const 明 of ["钓鱼", "1990-01-02", "13900000002", "决策人"]) expect(交出).not.toContain(明);
    expect(await restoreContact(r.快照)).toMatchObject({ ok: true });
    expect(await 挂回(A, { isPrimary: true })).toMatchObject({ ok: true });
    expect(await 现状()).toEqual(前);
  });

  it("移出的人名下的名片、相册不当孤儿清掉", async () => {
    const { 清孤儿 } = await import("@/lib/attachments");
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const 目录 = mkdtempSync(`${tmpdir()}/t1358-`);
    await raw.attachment.create({ data: { contactId: 王, name: "名片.jpg", mime: "image/jpeg", size: 1, sha256: "x" } });
    await 移出();
    const 起 = Date.UTC(2000, 0, 1);
    await 清孤儿(raw, 目录, 起, true);
    await 清孤儿(raw, 目录, 起 + 2 * 24 * 3600 * 1000, true);
    expect(await raw.attachment.count({ where: { contactId: 王 } })).toBe(1);
    rmSync(目录, { recursive: true, force: true });
  });

  it("9 回收站恢复联系人：资料、项目角色、关联客户都在", async () => {
    const 前 = await 现状();
    const r = await deleteContact(王);
    if (!r.ok) throw new Error(r.error);
    expect(await restoreContact(r.快照)).toMatchObject({ ok: true });
    expect(await 现状()).toEqual(前);
  });

  it("9 客户合并后撤回：资料、项目角色、关联客户都在", async () => {
    const 前 = await 现状();
    const me = { id: mocks.user.id, name: "老板", role: "ADMIN" };
    const r = await 执行合并(prisma, B, A, me, { 已核对: true });
    if (!r.ok) throw new Error(r.error);
    expect((await 撤回合并(prisma, r.mergeId, me)).ok).toBe(true);
    expect(await 现状()).toEqual(前);
  });
});

describe("T-1358 审后修", () => {
  const 我 = () => ({ id: mocks.user.id, name: "老板", role: "ADMIN" });
  it("移出期间原客户并进别家：撤销后项目角色还在，不挂到已并掉的客户", async () => {
    const 前 = await 现状();
    await 移出();
    const r = await 执行合并(prisma, B, A, 我(), { 已核对: true });
    if (!r.ok) throw new Error(r.error);
    expect(await undoDetachContact(王, true)).toMatchObject({ ok: true });
    const 后 = await 现状();
    expect(后.项目).toEqual(前.项目);
    expect(后.主联系).toEqual([项1]);
    expect(后.承接).toEqual([项1]);
    expect(后.关联.some((l) => l.startsWith(A))).toBe(false);
  });
  it("移出前就和回收站里的人同号：马上撤销能成", async () => {
    const 赵 = await raw.contact.create({ data: { customerId: B, name: "赵重复", phone: "13900000002" } });
    await raw.contactMethod.create({ data: { customerId: B, contactId: 赵.id, kind: "phone", value: "13900000002", numberKey: "13900000002" } });
    expect(await deleteContact(赵.id)).toMatchObject({ ok: true });
    await 移出();
    expect(await undoDetachContact(王, true)).toMatchObject({ ok: true });
  });
  it("手机和 WhatsApp 同号、移出期间被占：点名备注那一行，删掉它、换手机号能挂回", async () => {
    await raw.contactMethod.create({ data: { customerId: A, contactId: 王, kind: "whatsapp", value: "13900000001", numberKey: "13900000001" } });
    await 移出();
    await raw.contact.create({ data: { customerId: B, name: "李助理", phone: "13900000001" } });
    const 挡 = await 挂回(A, { phone: "13900000009" });
    expect(挡).toMatchObject({ ok: false });
    expect((挡 as { error: string }).error).toContain("备注里的「");
    const u = await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } });
    const 备注 = u.remark!.split("\n").filter((l) => !l.endsWith("13900000001")).join("\n");
    expect(await 挂回(A, { phone: "13900000009", remark: 备注 })).toMatchObject({ ok: true });
  });
  it("移出期间项目换了客户：挂回时报有几个项目角色没带回", async () => {
    await 移出();
    await raw.project.update({ where: { id: 项2 }, data: { customerId: B } });
    expect(await 挂回(A)).toMatchObject({ ok: true, 没带回: 1 });
  });

  const 页上备注 = async () => {
    忘掉企业版范围();
    const 页 = await ContactsPage({ searchParams: Promise.resolve({}) });
    return { 备注: (页.props.rows as { id: string; remark: string | null }[]).find((r) => r.id === 王)!.remark!, 全部: JSON.stringify(页.props) };
  };
  const 一句话 = "周末打 +65 9123 4567 或 021-5555 1234 找他，生日 1990-01-02，预算 5000000 元";

  it("教练看移出的联系人：备注里的号打码再发，别的字不动", async () => {
    await raw.contact.update({ where: { id: 王 }, data: { remark: 一句话 } });
    await 移出();
    const 教练 = await raw.user.create({ data: { email: "coach", name: "教练", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 教练.id, bizRole: "coach" } });
    const 原 = mocks.user.id;
    mocks.user.id = 教练.id;
    const { 备注, 全部 } = await 页上备注();
    mocks.user.id = 原;
    for (const 号 of ["13900000001", "13900000002", "91234567", "9123 4567", "5555 1234"]) expect(全部).not.toContain(号);
    for (const 字 of ["周末打 ", " 找他，生日 1990-01-02，预算 5000000 元", "WhatsApp：", "*"]) expect(备注).toContain(字);
  });

  it("能保存的人看到备注原文，改职位再存号不变", async () => {
    await raw.contact.update({ where: { id: 王 }, data: { remark: 一句话 } });
    await 移出();
    const 库里 = (await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } })).remark!;
    for (const bizRole of ["sales", "sales_mgr", "director"]) {
      await raw.entMember.update({ where: { userId: mocks.user.id }, data: { bizRole } });
      const { 备注 } = await 页上备注();
      expect(备注).toBe(库里);
      const u = await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } });
      expect(await saveUnassignedContact({ id: 王, name: u.name, position: bizRole, phone: u.phone ?? "", remark: 备注, customerId: null })).toMatchObject({ ok: true });
      expect((await raw.unassignedContact.findUniqueOrThrow({ where: { id: 王 } })).remark).toBe(库里);
    }
  });
});
