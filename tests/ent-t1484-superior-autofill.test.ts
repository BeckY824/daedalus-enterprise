/**
 * T-1484：上级问下属项目时看得到系统自动填了哪几项。数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { dayjs } from "@/lib/utils";
import { resetDb } from "./reset";

const mocks = vi.hoisted(() => ({
  回: null as unknown, 模型次数: 0, 抛: null as Error | null, 推进调用: 0, 视图中: false,
  当前人: { id: "", name: "", role: "SALES" },
}));
const 开关 = new Map<string, boolean>();
vi.mock("@/lib/enterprise/view-as", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  视图中跳过: async () => mocks.视图中,
  视图拒绝响应: async () => (mocks.视图中 ? new Response("{}", { status: 403 }) : null),
}));
vi.mock("@/lib/capability-store", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/lib/business", async (orig) => {
  const m = await orig<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async () => { mocks.模型次数++; if (mocks.抛) throw mocks.抛; return mocks.回; },
}));
vi.mock("@/lib/project/required", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 节点推进生效: () => true }));
vi.mock("@/lib/project/db", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  按必填推进详: async () => { mocks.推进调用++; return { 到: ["编的下一节点"] }; },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.当前人, requireUser: async () => mocks.当前人 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { POST } = await import("@/app/api/profile-suggest/route");
const { 做项目卡 } = await import("@/lib/agent/apply-project");
const { getBusiness } = await import("@/lib/business");

const 现在 = 1_700_000_000_000;
type 人 = { id: string; name: string; role: string };
let 甲: 人, 项目 = "", 客户 = "", 沟通 = "";

const 建人 = async (name: string, bizRole: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, role };
};
const 记沟通 = async (ownerId: string, o: { 分钟前?: number; afterSale?: boolean } = {}) => {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "预算批下来了，价格也能接受", customerId: 客户, ownerId, afterSale: o.afterSale ?? false, createdAt: new Date(现在 - (o.分钟前 ?? 1) * 60_000) } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
  return f.id;
};
const 调 = async (followUpId = 沟通) => {
  const res = await POST(new Request("http://x/api/profile-suggest", { method: "POST", body: JSON.stringify({ projectId: 项目, followUpId }) }));
  return (await res.json()) as { 卡?: { followUpId: string; 条们: { 键: string; 勾: boolean; 覆盖: boolean }[] } | null; 已填?: { 画像项: { 键: string }[]; 可撤: boolean; 推进?: string } };
};
const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目 }, select: { budgetLevel: true, priceSense: true, demandStatus: true } });
const 记号 = (action = "ai_profile_auto") => prisma.auditLog.count({ where: { entity: "FollowUp", action } });
const 空的 = { budgetLevel: null, priceSense: null, demandStatus: null };
const 预算 = { 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" };
const 价格 = { 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  开关.clear();
  Object.assign(mocks, { 回: { 建议: [预算, 价格] }, 模型次数: 0, 抛: null, 推进调用: 0, 视图中: false });
  甲 = await 建人("销售甲", "sales");
  客户 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲.id } })).id;
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育" } })).id;
  沟通 = await 记沟通(甲.id);
  mocks.当前人 = 甲;
});
const { TOOLS } = await import("@/lib/agent/tools");

const 句键 = "这句原样带上（并说是哪个项目）";
type 项 = { 项目id: string; [句键]: string };
const 问 = async (谁: 人, 工具 = "list_projects") => {
  mocks.当前人 = 谁;
  const args = 工具 === "list_projects" ? { keyword: "编的项目" } : 工具 === "get_customer" ? { id: 客户 } : { 表: "项目" };
  const r = await TOOLS.find((x) => x.name === 工具)!.run(args, { userId: 谁.id, b: await getBusiness() } as never);
  return (r.data as { 系统自动填?: 项[] } | undefined)?.系统自动填;
};

describe("上级问项目，说出系统自动填了什么", () => {
  let 直属: 人;
  beforeEach(async () => {
    直属 = await 建人("直属上级", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 直属.id } });
  });
  // 留痕时间默认是库里的真实当天，改到注入的时钟上，和被测代码认的「今年」同一套
  const 填 = async () => { mocks.当前人 = 甲; expect((await 调()).已填?.画像项.length).toBe(2); await prisma.auditLog.updateMany({ data: { at: new Date(现在) } }); };

  const 三个 = ["list_projects", "query_records", "get_customer"];

  it.each(三个)("直属上级只能看：带值和日期，请负责人改（%s）", async (工具) => {
    await 填();
    const [一] = (await 问(直属, 工具))!;
    expect(一.项目id).toBe(项目);
    const { at } = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    expect(一[句键].startsWith(`系统 ${dayjs(at).format("MM-DD")} 自动填了：`)).toBe(true);
    expect(一[句键]).toContain("＝预算充足、");
    expect(一[句键]).toContain("价格认可");
    expect(一[句键].endsWith("（要改请负责人改）")).toBe(true);
  });

  it("跨年后再问：去年填的那天带年份", async () => {
    await 填();
    vi.setSystemTime(dayjs(现在).add(1, "year").startOf("year").add(1, "day").toDate());
    for (const 工具 of 三个) expect((await 问(直属, 工具))![0][句键].startsWith(`系统 ${dayjs(现在).format("YYYY-MM-DD")} 自动填了：`)).toBe(true);
  });

  it("能改的直属上级（总管理即系统管理员）：不对可以改", async () => {
    const 管 = await 建人("总管理", "director");
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 管.id } });
    await 填();
    for (const 工具 of 三个) expect((await 问(管, 工具))![0][句键].endsWith("（不对可以改，在项目画像里改）")).toBe(true);
  });

  it("教练：看得到，只能请负责人改", async () => {
    await 填();
    const 教练 = await 建人("教练", "coach");
    for (const 工具 of 三个) expect((await 问(教练, 工具))![0][句键]).toContain("（要改请负责人改）");
  });

  it("看不到项目的人、负责人自己：不带这一段", async () => {
    await 填();
    const 旁人 = await 建人("旁人", "sales");
    for (const 工具 of 三个) {
      expect(await 问(旁人, 工具)).toBeUndefined();
      expect(await 问(甲, 工具)).toBeUndefined();
    }
  });

  it("没自动填过：不多说一句", async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算充足" } });
    expect(await 问(直属)).toBeUndefined();
  });

  it("填过后被人改过的项不再算系统填的", async () => {
    await 填();
    await prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: "预算不足" } });
    for (const 工具 of 三个) {
      const [一] = (await 问(直属, 工具))!;
      expect(一[句键]).not.toContain("预算");
      expect(一[句键]).toContain("价格认可");
    }
  });

  it("不是同一天填的：分段各带日期，能不能改只说一次", async () => {
    await 填();
    const { at, userId, userName } = await prisma.auditLog.findFirstOrThrow({ where: { action: "ai_apply" } });
    const 前一天 = new Date(at.getTime() - 86_400_000);
    await prisma.project.update({ where: { id: 项目 }, data: { demandStatus: "编的状态" } });
    await prisma.auditLog.create({ data: { at: 前一天, userId, userName, action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "x", detail: JSON.stringify({ 画像: { 号: "x", 项目, 写入: [{ 键: "demandStatus", 旧: [], 新: ["编的状态"] }], 可撤: true }, 沟通 }) } });
    const 句 = (await 问(直属, "get_customer"))![0][句键];
    expect(句).toContain(`；系统 ${dayjs(前一天).format("MM-DD")} 自动填了：`);
    expect(句.split("要改请负责人改").length).toBe(2);
  });

  it("这位名下项目超过 5 个：不带", async () => {
    await 填();
    for (let i = 0; i < 5; i++) await prisma.project.create({ data: { name: `编的另项${i}`, customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "线索", node: "潜客培育" } });
    expect(await 问(直属, "get_customer")).toBeUndefined();
  });
});
