/**
 * T-0561 联动-B 审后修复（link-b 审查 1219）：项目下一步送 AI 前按战前速览同一套挡；team 范围公海客户的项目文字先打码；智能总结提示段抹联系方式。
 * 真库、编造数据（138 0000 段）；时钟固定注入 new Date(1_700_000_000_000)，不写日历日期；不调模型。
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
import { 市场成员key } from "@/lib/enterprise/market";
import { 取AI项目下一步, 项目下一步合起来, 项目下一步提示段 } from "@/lib/project/next-step-ai";
import { 北京今天零点 } from "@/lib/roster-week";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

const 现在 = new Date(1_700_000_000_000);
const 零点 = 北京今天零点(现在);
const 小时 = 3_600_000;
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...o } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 名们 = async (u: 人, customerId: string) => (await 以(u, () => 取AI项目下一步({ 我: u, now: 现在, customerId }))).逾期.map((x) => x.项目).sort();

let 销售: 人, 同事: 人, 部门成员: 人, 渠道: 人, 兼: 人, 隔: 人, 管理员: 人;
let 客部门: string, 客创建: string, 客隔: string, 客公海: string;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  销售 = await 造人("sale", "sales");
  同事 = await 造人("peer", "sales");
  部门成员 = await 造人("deptm", "sales");
  渠道 = await 造人("chan", "channel_ops");
  兼 = await 造人("jian", "sales_mgr,marketing_mgr");
  const 直 = await 造人("zhi", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge", "channel_ops", { managerId: 直.id });
  管理员 = await 造人("adm", "admin");
  await setSetting(市场成员key, [部门成员.id]);
  const 客 = async (name: string, 负责: 人) => (await prisma.customer.create({ data: { name, phone: `1380000${Math.floor(Math.random() * 9000 + 1000)}`, salesOwnerId: 负责.id } })).id;
  const 项 = (name: string, customerId: string, owner: 人, creator: 人, text?: string) =>
    prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", ownerId: owner.id, creatorId: creator.id, nextStepAt: new Date(零点.getTime() - 2 * 小时), ...(text ? { nextStepText: text } : {}) } });
  客部门 = await 客("编造部门客户", 销售);
  await 项("部门成员看不到的", 客部门, 同事, 部门成员);
  客创建 = await 客("编造创建客户", 销售);
  await 项("创建人只读的", 客创建, 销售, 渠道);
  客隔 = await 客("编造隔级客户", 销售);
  await 项("隔级建的", 客隔, 销售, 隔);
  客公海 = await 客("编造公海客户", 销售);
  await prisma.customerPool.create({ data: { customerId: 客公海 } });
  await 项("公海客户项目 13800000001", 客公海, 销售, 销售, "约签 13800000002");
  忘掉企业版范围();
});
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("必改 1：项目下一步按战前速览同一套挡", () => {
  // 注：现行代码里「部门市场无市场角色」几乎进不了（市场成员集只按角色算），本条是保底断言，撤过滤不会红；会红的是下面创建人只读 / 兼角色两条
  it("按部门认的市场成员（没有市场角色）：他建的、别人负责、他能看项目不过的项目不出", async () => {
    expect(await 名们(部门成员, 客部门)).toEqual([]);
    expect(await 名们(同事, 客部门)).toEqual(["部门成员看不到的"]); // 对照：负责人自己看得到
  });
  it("创建人只读（我建的、现由别人负责）：项目不出；负责人本人照出", async () => {
    expect(await 名们(渠道, 客创建)).toEqual([]);
    expect(await 名们(销售, 客创建)).toEqual(["创建人只读的"]);
  });
  it("兼市场管理 + 销售管理：隔级下属建的项目不出", async () => {
    expect(await 名们(兼, 客隔)).toEqual([]);
    expect(await 名们(销售, 客隔)).toEqual(["隔级建的"]);
  });
});

describe("必改 2：get_watchlist team 范围公海客户的项目文字先打码", () => {
  it("管理员 team：公海客户的逾期项目，项目名与下一步里的 11 位号码已打码", async () => {
    const ctx = { userId: 管理员.id, userName: 管理员.name, b: await getBusiness(), recordOffset: 0, proposals: [] };
    const r = (await 以(管理员, () => TOOL_MAP.get("get_watchlist")!.run({ scope: "team" }, ctx as never))) as { data: { 项目下一步逾期?: { 最近逾期?: unknown[] } } };
    const 行 = (r.data.项目下一步逾期?.最近逾期 ?? []) as { 项目: string; 下一步: string | null }[];
    const 公 = 行.find((x) => x.项目.startsWith("公海客户项目"));
    expect(公).toBeTruthy();
    expect(JSON.stringify(公)).not.toMatch(/13800000001|13800000002/);
  });
});

describe("可改 d / e：智能总结提示段（取数 + 拼接，不调模型）", () => {
  it("非公海客户下一步里的号码、邮箱进提示词前抹掉；没有项目给空串", async () => {
    const 段 = 项目下一步提示段([{ projectId: "p", 项目: "甲项目 13800000003", customerId: "c", when: "11-15 06:00", 下一步: "联系 13800000004 或 a@b.com", overdue: true }]);
    expect(段).toContain("【项目下一步（项目上填的，北京时间）】");
    expect(段).toContain("已逾期");
    expect(段).not.toMatch(/13800000003|13800000004|a@b\.com/);
    expect(项目下一步提示段([])).toBe("");
  });
  it("取数 → 拼接：公海客户项目的号码在最终提示段里不出现", async () => {
    const r = await 以(销售, () => 取AI项目下一步({ 我: 销售, now: 现在, customerId: 客公海 }));
    expect(项目下一步提示段(项目下一步合起来(r))).not.toMatch(/13800000001|13800000002/);
  });
});
