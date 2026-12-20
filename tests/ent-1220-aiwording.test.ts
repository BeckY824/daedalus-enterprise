/**
 * T-0624 + T-0632 可改 a / b：首页 AI 的说法。只改说明字段，不改谁能看。真实库、真实取数，数据全是编的。
 *  ① 离职同事：list_users 按名字问到停用的人，回「已离职、历史仍可查」，不是查不到；
 *     别组销售业绩看不到：说明里明确「看不到（权限）」，不是 0
 *  ② list_projects 带关键词：「看不到 N 项」按计入的订单数（不含异常、历史回填、起算日以前）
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
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const ctx = (u: 人) => ({ userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
const 用 = (name: string) => TOOLS.find((x) => x.name === name)!;
const 说 = (x: unknown) => JSON.stringify(x);

let 市管: 人, 下: 人, 销售: 人, 客户: string;
const 基 = () => ({ customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY" });

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  const 销管 = await 造人("smgr", "sales_mgr");
  销售 = await 造人("sale", "sales", 销管.id);
  市管 = await 造人("shiguan", "marketing_mgr");
  下 = await 造人("xiaji", "market", 市管.id);
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  // 带关键词「词遮」：两个计入的被遮订单 + 一个异常状态的被遮订单（不计入）
  await prisma.project.create({ data: { ...基(), name: "词遮甲", ownerId: 销售.id, creatorId: 下.id, amount: 111 } });
  await prisma.project.create({ data: { ...基(), name: "词遮乙", ownerId: 销售.id, creatorId: 下.id, amount: 222 } });
  await prisma.project.create({ data: { ...基(), name: "词遮丙异常", ownerId: 销售.id, creatorId: 下.id, amount: 333, result: "异常状态" } });
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("① 离职同事 / 看不到的业绩：说明字段有明确标记", () => {
  it("list_users 按名字问到已停用的人：不用额外给 includeInactive 也列出，状态写「已离职」、说明历史仍可查", async () => {
    await prisma.user.update({ where: { id: 下.id }, data: { active: false } });
    忘掉企业版范围();
    try {
      const r = await 以(市管, () => 用("list_users").run({ keyword: "xiaji" }, ctx(市管)));
      const d = r.data as Record<string, unknown>[];
      expect(d.length).toBe(1);
      expect(说(d[0]["状态"])).toMatch(/已离职/);
      expect(说(d[0]["状态"])).toMatch(/历史.*(仍可查|还在)/);
      expect(r.summary).toMatch(/已离职/);
    } finally { await prisma.user.update({ where: { id: 下.id }, data: { active: true } }); 忘掉企业版范围(); }
  });
  it("list_users 工具说明写明：停用 = 已离职、仍可查历史，不是查不到", () => {
    const s = String(用("list_users").description);
    expect(s).toMatch(/已离职/);
    expect(s).toMatch(/不是查不到|不要说.*查不到/);
  });
  it("query_metric 按负责人查别组、0 笔：说明明写「看不到（权限）」「不是金额为 0」", async () => {
    const r = await 以(市管, () => 用("query_metric").run({ metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true, 负责人: "sale" }, ctx(市管)));
    const d = r.data as { 总笔数: number; 负责人说明?: string };
    if (d.总笔数 === 0) {
      expect(d.负责人说明).toMatch(/看不到（权限）/);
      expect(d.负责人说明).toMatch(/不是.{0,6}金额为 0|不得说成.{0,6}金额为 0/);
    }
  });
});

describe("② list_projects 带关键词：看不到 N 项按计入再筛订单、非异常", () => {
  it("2 个计入的被遮订单 + 1 个异常被遮订单 → 「有 2 个」不是 3", async () => {
    const r = await 以(市管, () => 用("list_projects").run({ keyword: "词遮", result: "全部" }, ctx(市管)));
    const d = r.data as { 订单金额合计说明?: string };
    expect(d.订单金额合计说明).toMatch(/有 2 个项目的金额您看不到/);
  });
});
