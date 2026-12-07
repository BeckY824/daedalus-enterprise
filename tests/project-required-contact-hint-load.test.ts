/**
 * E-846 / E-850 必改 1（真读详情，补 ent-e846-creator-readonly 里只有源码文本断言的那条）：
 * 节点配了「合同已生效」必填，创建人（市场成员，只读视图）读到的必填 / 必填差为空，反推不出合同状态、钱填没填；负责人照旧给还差。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const 开着 = (必填: Record<string, string[]>): 组织规则 => ({ ...默认组织规则, 节点推进: { 开: true, 必填, 生效于: new Date(Date.now() - 3600_000).toISOString() } });

let 负责人: string, 虚线上级: string, 项目id: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  const 造 = async (n: string, bizRole = "sales", dottedManagerId: string | null = null) => {
    const u = await prisma.user.create({ data: { email: n, name: n, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, dottedManagerId } });
    return u.id;
  };
  虚线上级 = await 造("dotted", "sales_mgr");
  负责人 = await 造("owner", "sales", 虚线上级);
  const 客户负责人 = await 造("custowner");
  // 按组织看客户开着（正式库的样子）；客户在别的同事名下、项目负责人另有其人：虚线上级看得到项目、看不到这位客户
  await setSetting(规则.按组织看客户.key, true);
  await setSetting("orgRules", 开着({ 潜客培育: ["主联系人"] }));
  const c = await prisma.customer.create({ data: { name: "客户甲", phone: "13800001111", salesOwnerId: 客户负责人 } });
  const k = await prisma.contact.create({ data: { name: "联系人戊", customerId: c.id } });
  项目id = (await prisma.project.create({ data: { name: "联系人提示项目", customerId: c.id, ownerId: 负责人, creatorId: 负责人, phase: "线索", node: "潜客培育", contactId: k.id } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 读 = async (谁: string) => {
  mocks.user = { ...mocks.user, id: 谁 };
  const r = await 以谁的身份(谁, () => 读项目详情(mocks.user as never, 项目id));
  if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
  return r;
};

describe("所属联系人缺联系方式：只在能看客户时带名字", () => {
  it("负责人（能看客户）读：必填里带缺联系方式", async () => {
    const r = await 读(负责人);
    expect(r.露).toBe(true);
    expect(r.props.p.必填?.还差).toContain("主联系人");
    expect(r.props.p.必填?.缺联系方式).toMatchObject({ name: "联系人戊" });
  });
  it("虚线上级（看不到客户）读：仍还差所属联系人，但不带缺联系方式、整份详情里没有联系人名字", async () => {
    const r = await 读(虚线上级);
    expect(r.露).toBe(false);
    expect(r.props.p.必填?.还差).toContain("主联系人");
    expect(r.props.p.必填).not.toHaveProperty("缺联系方式");
    expect(JSON.stringify(r.props.p)).not.toContain("联系人戊");
  });
});
