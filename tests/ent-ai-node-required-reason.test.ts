/**
 * 节点必填拦下时，差项里有所属联系人：挂着的联系人没任何联系方式 → 话术追加白话原因（首页 AI 推节点、项目页、看板共用 改节点）。
 * 联系人没选、姓名占位、有联系方式、别的差项：话术不受影响。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 主联系人缺联系方式原因, 联系人缺联系方式话 } from "@/lib/project/required-contact-reason";

let 乙: { id: string; name: string; role: string };
let 客户: string;
const 到 = { phase: "线索", node: "线索验证", result: null };
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: "一号项目", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", node: "潜客培育", ...补 } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 潜客培育: ["主联系人"] } } });
  const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id: 乙.id };
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙.id, customerNo: 123 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("所属联系人缺联系方式的拦截话术", () => {
  it("AI 推节点：挂着的联系人没联系方式 → 话术带白话原因，不带名字", async () => {
    const c = await prisma.contact.create({ data: { customerId: 客户, name: "张三" } });
    const p = await 项目({ contactId: c.id });
    const r = await 改项目节点(p.id, 到, null, null, "首页AI");
    expect(r).toEqual({ ok: false, error: `「潜客培育」还差必填：所属联系人；${联系人缺联系方式话}；补齐再推` });
    expect(JSON.stringify(r)).not.toContain("张三");
  });

  it("联系人根本没选：原话不变", async () => {
    const p = await 项目();
    expect(await 改项目节点(p.id, 到, null, null, "首页AI")).toEqual({ ok: false, error: "「潜客培育」还差必填：所属联系人；补齐再推" });
  });

  it("联系人有联系方式：不拦", async () => {
    const c = await prisma.contact.create({ data: { customerId: 客户, name: "张三", phone: "13900000002" } });
    const p = await 项目({ contactId: c.id });
    expect(await 改项目节点(p.id, 到, null, null, "首页AI")).toMatchObject({ ok: true });
  });

  it("其它差项不受影响：联系人缺号但没要求所属联系人时，话术只列别的项", async () => {
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 潜客培育: ["项目级别"] } } });
    invalidateSettingsCache();
    const c = await prisma.contact.create({ data: { customerId: 客户, name: "张三" } });
    const p = await 项目({ contactId: c.id });
    expect(await 改项目节点(p.id, 到, null, null, "首页AI")).toEqual({ ok: false, error: "「潜客培育」还差必填：项目级别；补齐再推" });
  });

  it("纯函数：姓名占位、没读号码、联系人不在名单里都不追加", () => {
    const 项 = { contactId: "c1" } as never;
    expect(主联系人缺联系方式原因({ 项目: 项, 联系人们: [{ id: "c1", name: "未知", contactMethods: [] }] })).toBeNull();
    expect(主联系人缺联系方式原因({ 项目: 项, 联系人们: [{ id: "c1", name: "张三" }] })).toBeNull();
    expect(主联系人缺联系方式原因({ 项目: 项, 联系人们: [] })).toBeNull();
    expect(主联系人缺联系方式原因({ 项目: 项, 联系人们: [{ id: "c1", name: "张三", contactMethods: [{ kind: "座机", value: "0571-1" }] }] })).toBeNull();
    expect(主联系人缺联系方式原因({ 项目: 项, 联系人们: [{ id: "c1", name: "张三", contactMethods: [] }] })).toBe(联系人缺联系方式话);
  });
});
