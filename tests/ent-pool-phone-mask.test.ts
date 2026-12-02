/**
 * 公海客户的联系方式在服务端打码（E-628 三）：
 *   - 公海列表多一列「有无电话」（只说有没有）；
 *   - 搜索：用全号仍搜得到公海客户的联系人，结果里只显示打码；
 *   - 同一个出口：不在公海原样、在公海打公海码、「藏」的角色照旧先藏；总管理、系统管理员没有例外。
 * 打码规则本身见 tests/pool-phone-mask-pure.test.ts。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 公海脱敏, 联系方式脱敏, 在公海的客户们, 号码脱敏器 } from "@/lib/enterprise/phone-mask";
import { 全局搜索 } from "@/app/(app)/global-search";

type 人 = { id: string; name: string; role: string };
async function 造人(key: string, 业务: { bizRole: string; managerId?: string }): Promise<人> {
  const u = await raw.user.create({ data: { email: `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: true } });
  await raw.entMember.create({ data: { userId: u.id, ...业务 } });
  return { id: u.id, name: key, role: "SALES" };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };

let 总管理: 人, 销售: 人, 占位: { id: string };
const 号 = "13866665678";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  总管理 = await 造人("director", { bizRole: "director" });
  销售 = await 造人("sales", { bizRole: "sales" });
  const p = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  占位 = p;
  // 公海客户甲：联系人有手机、座机、微信；公海客户乙：一个号都没有；普通客户丙：销售自己的
  await raw.customer.create({ data: { id: "cj", name: "公海甲", phone: "", salesOwnerId: 占位.id } });
  await raw.customerPool.create({ data: { customerId: "cj", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  await raw.contact.create({ data: { id: "pj", name: "联系人甲", phone: 号, wechat: "wxid_secret01", customerId: "cj", isPrimary: true } });
  await raw.contactMethod.create({ data: { customerId: "cj", contactId: "pj", kind: "landline", value: "010-88886666", numberKey: "01088886666" } });
  await raw.customer.create({ data: { id: "cy", name: "公海乙", phone: "", salesOwnerId: 占位.id } });
  await raw.customerPool.create({ data: { customerId: "cy", reason: "手动", at: new Date(Date.UTC(2026, 9, 2)) } });
  await raw.customer.create({ data: { id: "cb", name: "普通丙", phone: "", salesOwnerId: 销售.id } });
  await raw.contact.create({ data: { id: "pb", name: "联系人丙", phone: "13900001111", customerId: "cb", isPrimary: true } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

describe("公海列表「有无电话」", () => {
  it("有号的客户 = 有，一个号都没有 = 无；列表行里不带号码本身", async () => {
    当(总管理);
    const d = await 以谁的身份(总管理.id, () => 读公海页(总管理, {}, 1, 20));
    const 甲 = d.行.find((r) => r.customerId === "cj")!;
    const 乙 = d.行.find((r) => r.customerId === "cy")!;
    expect(甲.有电话).toBe(true);
    expect(乙.有电话).toBe(false);
    expect(JSON.stringify(d)).not.toContain(号);
  });
  it("只有座机、或只有 WhatsApp 也算有", async () => {
    await raw.contact.update({ where: { id: "pj" }, data: { phone: null } });
    当(总管理);
    const d = await 以谁的身份(总管理.id, () => 读公海页(总管理, {}, 1, 20));
    expect(d.行.find((r) => r.customerId === "cj")!.有电话).toBe(true);
    await raw.contact.update({ where: { id: "pj" }, data: { phone: 号 } });
  });
});

describe("出口：公海打码、领回看全、藏优先", () => {
  it("在公海的客户打码，不在公海的原样（总管理一样打）", async () => {
    const 在 = await 在公海的客户们(["cj", "cy", "cb"]);
    expect([...在].sort()).toEqual(["cj", "cy"]);
    当(总管理);
    const 总号 = await 号码脱敏器(总管理.id);
    expect(公海脱敏(总号, 在.has("cj"))(号)).toBe("138****5678");
    expect(公海脱敏(总号, 在.has("cb"))("13900001111")).toBe("13900001111");
    const 行 = 联系方式脱敏(总号, true);
    expect(行("landline", "010-88886666")).toBe("010-****");
    expect(行("wechat", "wxid_secret01")).toBe("wx****");
  });
  it("领回（不在公海了）看全", async () => {
    await raw.customerPool.delete({ where: { customerId: "cy" } });
    const 在 = await 在公海的客户们(["cj", "cy"]);
    expect(在.has("cy")).toBe(false);
    await raw.customerPool.create({ data: { customerId: "cy", reason: "手动", at: new Date() } });
  });
  it("字段权限里电话「藏」的角色照旧先藏，不会因为公海反而看得更全", async () => {
    const 藏 = <T extends string | null>(p: T): T => (p ? ("****" as T) : p);
    expect(公海脱敏(藏, true)(号)).toBe("****");
    expect(公海脱敏(藏, false)(号)).toBe("****");
  });
});

describe("搜索：全号搜得到，显示打码", () => {
  it("用公海联系人的全号搜，结果里有这位联系人，号码是打码的", async () => {
    当(总管理);
    const r = await 以谁的身份(总管理.id, () => 全局搜索(号));
    const 人 = r.联系人.find((c) => c.id === "pj");
    expect(人, "公海联系人要能被全号搜到").toBeTruthy();
    expect(人!.附注).toContain("138****5678");
    expect(JSON.stringify(r)).not.toContain(号);
  });
  it("不在公海的联系人照旧显示原号", async () => {
    当(销售);
    const r = await 以谁的身份(销售.id, () => 全局搜索("13900001111"));
    expect(r.联系人.find((c) => c.id === "pb")?.附注).toContain("13900001111");
  });
});
