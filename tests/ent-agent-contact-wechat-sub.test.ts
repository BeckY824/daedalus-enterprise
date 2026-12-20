/**
 * F-058 余项（1213A 小改包 8）：AI 按条件查「联系人」表，微信「包含」要认只在号码子表里的微信号
 * （搜索框、全局搜索联系人组早认了；这一路原来只比 Contact.wechat）。可见范围不放宽：别人名下的搜不到，公海只认整串，删了的联系人不算。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "x", name: "x", email: "x@local", role: "SALES", title: "", avatar: null }), getCurrentUser: async () => null }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 联系人包含并入ids } from "@/lib/search-keyword-contact";
import type { Prisma } from "@/generated/prisma";

let 甲 = "", 乙 = "";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const 人 = async (key: string) => {
    const u = await raw.user.create({ data: { email: `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: true } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
    return u.id;
  };
  甲 = await 人("sa");
  乙 = await 人("sb");
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  const 造 = async (id: string, owner: string, 池 = false) => {
    await raw.customer.create({ data: { id, name: `客户${id}`, phone: "", salesOwnerId: owner, bizLine: "内贸" } });
    await raw.contact.create({ data: { id: `p${id}`, name: `联系${id}`, phone: "", customerId: id, isPrimary: true } });
    if (池) await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(0) } });
  };
  await 造("a", 甲);
  await 造("x", 乙);
  await 造("h", 占位.id, true);
  const 子微信 = (customerId: string, contactId: string, value: string) =>
    raw.contactMethod.create({ data: { customerId, contactId, kind: "wechat", value, numberKey: value.toLowerCase() } });
  await 子微信("a", "pa", "WxAgentSub_Jia9");
  await 子微信("x", "px", "WxAgentSub_Yi9");
  await 子微信("h", "ph", "WxAgentSub_Pool9");
  await raw.contact.create({ data: { id: "pgone", name: "联系删", phone: "", customerId: "a", deletedAt: new Date(0) } });
  await 子微信("a", "pgone", "WxAgentSub_Gone9");
  // 号码行上的客户和联系人所属客户不一致（应用层同步没跟上）：联系人在公海，行上写着池外的客户 a。判公海按联系人的客户，和电话那句同一写法
  await 子微信("a", "ph", "WxAgentSub_Mis9");
  忘掉企业版范围();
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

/** 同 query.ts「包含」那一支：池外按列包含、并进来的 id */
const 查 = (谁: string, 词: string) =>
  以谁的身份(谁, async () => {
    const ids = await 联系人包含并入ids("wechat", 词);
    const where: Prisma.ContactWhereInput = { OR: [{ customer: { pool: null }, wechat: { contains: 词 } }, { id: { in: ids } }] };
    return (await prisma.contact.findMany({ where })).map((c) => c.name).sort();
  });

describe("AI 查联系人：微信包含认号码子表", () => {
  it("只在子表里的微信号：名下的搜得到，片段也行", async () => {
    expect(await 查(甲, "WxAgentSub_Jia9")).toEqual(["联系a"]);
    expect(await 查(甲, "agentsub_jia")).toEqual(["联系a"]);
  });
  it("不越权：甲搜不到乙名下的，乙搜得到自己的", async () => {
    expect(await 查(甲, "WxAgentSub_Yi9")).toEqual([]);
    expect(await 查(乙, "WxAgentSub_Yi9")).toEqual(["联系x"]);
  });
  it("公海客户名下只认整串，片段不中", async () => {
    expect(await 查(甲, "WxAgentSub_Pool9")).toContain("联系h");
    expect(await 查(甲, "AgentSub_Pool")).not.toContain("联系h");
  });
  it("号码行上的客户和联系人所属客户不一致：按联系人的客户判公海，公海联系人片段仍不中、整串才中", async () => {
    expect(await 查(甲, "AgentSub_Mis")).not.toContain("联系h");
    expect(await 查(甲, "WxAgentSub_Mis9")).toContain("联系h");
  });
  it("删进回收站的联系人不算", async () => {
    expect(await 查(甲, "WxAgentSub_Gone9")).toEqual([]);
  });
  it("电话格照旧只给公海整号 + 子表号码，邮箱不并子表", async () => {
    expect(await 联系人包含并入ids("email", "WxAgentSub_Jia9")).toEqual([]);
  });
});
