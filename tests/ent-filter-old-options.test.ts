import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";

/* T-1504：停用或改名的客户状态 / 客户类型 / 项目标签，还有看得到的记录用着的，筛选下拉要补得出 */
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可选项 } from "@/lib/enterprise/dict";
import { 项目标签筛选项 } from "@/app/(app)/projects/board-actions";
import { 客户停用筛选项 } from "@/app/(app)/customers/board-actions";

let 甲: typeof mocks.user;
let 乙: typeof mocks.user;
const 造人 = async (key: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", managerId: null } });
  return { id: u.id, name: key, email: u.email, role: "SALES", title: "", avatar: null };
};
let 序 = 0;
const 造客户 = (owner: string, data: { custStatus?: string; customerType?: string }) =>
  prisma.customer.create({ data: { name: `客户${++序}`, phone: `139000002${String(序).padStart(2, "0")}`, salesOwnerId: owner, ...data } });
const 造项目 = async (owner: string, projTag: string) => {
  const c = await 造客户(owner, {});
  await prisma.project.create({ data: { name: `项目${序}`, customerId: c.id, ownerId: owner, creatorId: owner, phase: "商机", node: "方案敲定", projTag } });
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("enterprise.rule.org_scope", true);
  甲 = await 造人("jia");
  乙 = await 造人("yi");
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 客户页停用项 = async () => { mocks.user = 甲; return 以谁的身份(甲.id, () => 客户停用筛选项()); };
const 标签项 = async () => { mocks.user = 甲; return 以谁的身份(甲.id, () => 项目标签筛选项()); };
const 停用 = async (kind: "custStatus" | "custType" | "projTag", name: string) => {
  await 可选项(kind);
  await prisma.entDictItem.updateMany({ where: { kind, name }, data: { active: false } });
};

describe("筛选下拉补上停用或改名前的字", () => {
  it("没停用过：和原来一样，一个不补", async () => {
    const [s] = await 可选项("custStatus"); const [t] = await 可选项("custType"); const [g] = await 可选项("projTag");
    await 造客户(甲.id, { custStatus: s, customerType: t });
    await 造项目(甲.id, g);
    expect(await 客户页停用项()).toEqual({ custStatus: [], customerType: [] });
    expect((await 标签项()).停用).toEqual([]);
  });

  it("停用有人用的补出来，停用没人用的不补；改名后的老字补出来；别人的、空的不列", async () => {
    const [s1, s2] = await 可选项("custStatus"); const [t1] = await 可选项("custType"); const [g1, g2] = await 可选项("projTag");
    await 造客户(甲.id, { custStatus: s1, customerType: t1 });
    await 造客户(甲.id, { custStatus: "改名前状态", customerType: "" });
    await 造客户(乙.id, { custStatus: "别人老状态", customerType: "别人老类型" });
    await 造项目(甲.id, g1);
    await 造项目(甲.id, "");
    await 造项目(乙.id, "别人老标签");
    await 停用("custStatus", s1); await 停用("custStatus", s2); await 停用("custType", t1); await 停用("projTag", g1); await 停用("projTag", g2);
    const 客 = (await 客户页停用项());
    expect([...客.custStatus].sort()).toEqual([s1, "改名前状态"].sort());
    expect(客.customerType).toEqual([t1]);
    const 标 = await 标签项();
    expect(标.停用).toEqual([g1]);
    expect(标.启用).not.toContain(g1);
  });

  it("超过 20 个只补 20 个，用得多的留下", async () => {
    for (let i = 0; i < 3; i++) await 造客户(甲.id, { custStatus: "最常用的老状态" });
    for (let i = 0; i < 23; i++) { await 造客户(甲.id, { custStatus: `老状态${i}` }); await 造项目(甲.id, `老标签${i}`); }
    const 补的 = (await 客户页停用项()).custStatus;
    expect(补的.length).toBe(20);
    expect(补的).toContain("最常用的老状态");
    expect((await 标签项()).停用.length).toBe(20);
  });
});
