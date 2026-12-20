/**
 * T-0527 第五轮（1217h）：真实库、编造数据。兼（销售管理 + 市场管理）按号码片段（4 位、10 位）用首页 AI 的 find_person、query_records 查联系人电话「包含」：
 * 不中只因市场下级建项目才看得到的客户（客隔）的联系人，整号能中；直属建的客户（客直）片段照旧中
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 带号码出口 } from "@/lib/agent/tool-context";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string; 账号角色?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const role = o.账号角色 ?? "SALES";
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(o.managerId ? { managerId: o.managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

let 兼: 人, 直: 人, 隔: 人, 销售: 人;
let 客隔: string, 客直: string, 客本: string;
const 号 = { 隔: "13900051111", 直: "13900052222", 本: "13900053333" };
const 工具上下文 = async (我: 人) =>
  带号码出口({ userId: 我.id, userName: 我.name, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [] }, 我.id);
const 全文 = (r: { summary: string; data: unknown }) => `${r.summary}\n${JSON.stringify(r.data)}`;
const 找人 = (name: string) => 以(兼, async () => 全文(await TOOL_MAP.get("find_person")!.run({ name }, await 工具上下文(兼))));
const 查电话 = (值: string) => 以(兼, async () => 全文(await TOOL_MAP.get("query_records")!.run({ 表: "联系人", 条件: [{ 字段: "电话", 运算: "包含", 值 }], 取: 50 }, await 工具上下文(兼))));
const 查客户电话 = (值: string) => 以(兼, async () => 全文(await TOOL_MAP.get("query_records")!.run({ 表: "客户", 条件: [{ 字段: "电话", 运算: "包含", 值 }], 取: 50 }, await 工具上下文(兼))));

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale5", "sales");
  兼 = await 造人("jian5", "sales_mgr,marketing_mgr");
  直 = await 造人("zhi5", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge5", "channel_ops", { managerId: 直.id });
  const 客 = async (name: string, phone: string, owner: 人) => {
    const c = await prisma.customer.create({ data: { name, phone, salesOwnerId: owner.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: owner.id } });
    await prisma.contact.create({ data: { name: `${name}联系人`, phone, customerId: c.id, isPrimary: true } });
    return c.id;
  };
  客隔 = await 客("编造五客隔", 号.隔, 销售);
  客直 = await 客("编造五客直", 号.直, 销售);
  客本 = await 客("编造五客本", 号.本, 销售);
  const 建 = async (name: string, customerId: string, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 销售.id, creatorId: creator.id, amount: 1 } })).id;
  await 建("五隔建项目", 客隔, 隔);
  await 建("五直建项目", 客直, 直);
  await 建("五本隔建项目", 客本, 隔);
  await 建("五本兼建项目", 客本, 兼);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });


describe("R5 兼用号码片段找联系人：不中隔级客户，整号中", () => {
  it("find_person 4 位、10 位片段不中隔级客户的联系人；整号中；直属建的片段照旧中", async () => {
    expect(await 找人("5111")).not.toContain("编造五客隔联系人");
    expect(await 找人("1390005111")).not.toContain("编造五客隔联系人");
    expect(await 找人(号.隔)).toContain("编造五客隔联系人");
    expect(await 找人("5222")).toContain("编造五客直联系人");
  });
  it("query_records 联系人电话「包含」：4 位、10 位片段不中隔级客户的联系人；整号中；直属建的片段中", async () => {
    expect(await 查电话("5111")).not.toContain("编造五客隔联系人");
    expect(await 查电话("1390005111")).not.toContain("编造五客隔联系人");
    expect(await 查电话(号.隔)).toContain("编造五客隔联系人");
    expect(await 查电话("5222")).toContain("编造五客直联系人");
  });
  it("query_records 客户表电话「包含」：企业版客户没有电话（E-260），整条被拒、不返回任何客户（片段、整号都不泄）", async () => {
    for (const v of ["5111", "1390005111", 号.隔, "5222"]) {
      const r = await 查客户电话(v);
      expect(r).toContain("企业版客户没有电话");
      expect(r).not.toContain("编造五客");
    }
  });
});
