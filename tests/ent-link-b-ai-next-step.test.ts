/**
 * T-0561 联动-B（F-085 延伸）：首页 AI 的 get_my_plans、get_watchlist、客户页智能总结补「进行中有下一步」的项目下一步。
 * 只测工具函数 / 取数函数，不调模型（D19：真接口实操另走）。真库、真组织架构；时钟 = 固定注入 new Date(1_700_000_000_000)（北京 06:13，早于 08:30），不写日历日期。
 * 与日程页对拍：同一份夹具，AI 取到的「今起 / 逾期」前 N 条与日程页（取计划页属性）同序同集合。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-link-b-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 北京今天零点 } from "@/lib/roster-week";
import { 取AI项目下一步, 项目下一步合起来 } from "@/lib/project/next-step-ai";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

const 现在 = new Date(1_700_000_000_000); // 北京 06:13（早于 08:30）
const 零点 = 北京今天零点(现在);
const 小时 = 3_600_000;
const 角色: Record<string, string> = { lka_a: "SALES", lka_b: "SALES", lka_admin: "SALES" };
const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
let 客户A: string;
let 客户B: string;
const 建 = (name: string, 时: number | null, o: { owner?: string; customerId?: string; result?: string; pooledAt?: Date; deletedAt?: Date } = {}) =>
  raw.project.create({ data: { name, customerId: o.customerId ?? 客户A, ownerId: o.owner ?? "lka_a", creatorId: o.owner ?? "lka_a", nextStepAt: 时 === null ? null : new Date(零点.getTime() + 时), ...(o.result ? { result: o.result } : {}), ...(o.pooledAt ? { pooledAt: o.pooledAt } : {}), ...(o.deletedAt ? { deletedAt: o.deletedAt } : {}) } });
const 清项目 = () => raw.$executeRawUnsafe('DELETE FROM "Project"');

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [{ userId: "lka_a", bizRole: "sales" }, { userId: "lka_b", bizRole: "sales" }, { userId: "lka_admin", bizRole: "admin" }] });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  客户A = (await raw.customer.create({ data: { name: "QA-联动A客户", phone: "13800005601", salesOwnerId: "lka_a" } })).id;
  客户B = (await raw.customer.create({ data: { name: "QA-联动B客户", phone: "13800005602", salesOwnerId: "lka_b" } })).id;
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

type 项目行 = { 项目: string; when: string; overdue: boolean };
type 看板数据 = { 项目下一步: 项目行[]; 说明: string; 项目下一步逾期: { 最近逾期?: 项目行[]; 总数: number } };
const 工具 = async (名: string, id: string, args: Record<string, unknown> = {}) => {
  const ctx = { userId: id, userName: id, b: await getBusiness(), recordOffset: 0, proposals: [] };
  return 以(id, () => TOOL_MAP.get(名)!.run(args, ctx as never)) as Promise<{ summary: string; data: 看板数据 }>;
};

describe("T-0561 get_my_plans 补项目下一步", () => {
  it("只给我负责的进行中有下一步；今起升序在前、逾期降序在后；老数据 00:00 显示 08:30 且不算逾期；有结局 / 公海 / 已删 / 没填 / 别人的都不给", async () => {
    await 清项目();
    await 建("逾期两天", -48 * 小时);
    await 建("昨天最后一毫秒", -1);
    await 建("今天零点（老数据）", 0);
    await 建("今天 10:00", 10 * 小时);
    await 建("有结局", 2 * 小时, { result: "won" });
    await 建("在公海", 2 * 小时, { pooledAt: 现在 });
    await 建("已软删", 2 * 小时, { deletedAt: 现在 });
    await 建("没填下一步", null);
    await 建("别人的", 2 * 小时, { owner: "lka_b", customerId: 客户B });
    // 客户在公海的项目（个人视角不算）、待确认的共享项目（借软删，EntShareConfirm 待确认）
    const 公海客户 = (await raw.customer.create({ data: { name: "QA-联动公海客户", phone: "13800005603", salesOwnerId: "lka_a" } })).id;
    await raw.customerPool.create({ data: { customerId: 公海客户 } });
    await 建("客户在公海", 2 * 小时, { customerId: 公海客户 });
    const 待 = await 建("待确认共享", 2 * 小时, { deletedAt: 现在 });
    await raw.entShareConfirm.create({ data: { projectId: 待.id, customerId: 客户A, creatorId: "lka_a", createdAt: 现在 } });
    const r = await 工具("get_my_plans", "lka_a");
    const 行 = r.data.项目下一步 as { 项目: string; when: string; overdue: boolean }[];
    expect(行.map((x) => x.项目)).toEqual(["今天零点（老数据）", "今天 10:00", "昨天最后一毫秒", "逾期两天"]);
    expect(行[0].when.endsWith("08:30")).toBe(true);
    expect(行.map((x) => x.overdue)).toEqual([false, false, true, true]);
    expect(r.summary).toContain("4 个项目有下一步（其中 2 个已逾期）");
    // 别人看不到我的
    const b = await 工具("get_my_plans", "lka_b");
    expect(b.data.项目下一步.map((x: { 项目: string }) => x.项目)).toEqual(["别人的"]);
  });

  it("只有项目下一步时 summary 不再说「手上没有没做完的」；没有项目时不多出字段内容", async () => {
    await 清项目();
    expect((await 工具("get_my_plans", "lka_a")).summary).toBe("手上没有没做完的");
    await 建("唯一一条", 3 * 小时);
    expect((await 工具("get_my_plans", "lka_a")).summary).toContain("1 个项目有下一步");
  });

  it("每段最多 10 条、总数照实报：15 条逾期 + 12 条今起 → 各 10 条，summary 写 27", async () => {
    await 清项目();
    await raw.project.createMany({ data: [
      ...Array.from({ length: 15 }, (_, i) => ({ name: `O${i}`, customerId: 客户A, ownerId: "lka_a", creatorId: "lka_a", nextStepAt: new Date(零点.getTime() - (i + 1) * 60_000) })),
      ...Array.from({ length: 12 }, (_, i) => ({ name: `T${i}`, customerId: 客户A, ownerId: "lka_a", creatorId: "lka_a", nextStepAt: new Date(零点.getTime() + (i + 1) * 60_000) })),
    ] });
    const r = await 工具("get_my_plans", "lka_a");
    expect(r.data.项目下一步.length).toBe(20);
    expect(r.data.项目下一步[0].项目).toBe("T0");
    expect(r.data.项目下一步[10].项目).toBe("O0");
    expect(r.summary).toContain("27 个项目有下一步（其中 15 个已逾期）");
    expect(r.data.说明).toContain("项目下一步先列今天起");
  });

  it("不是企业版：不补项目", async () => {
    await 建("企业版才有", 3 * 小时);
    delete process.env.CRM_ENTERPRISE;
    忘掉企业版范围();
    const r = await 取AI项目下一步({ 我: { id: "lka_a" }, now: 现在, ownerId: "lka_a" });
    expect(r).toEqual({ 今起: [], 逾期: [], 今起数: 0, 逾期数: 0 });
    process.env.CRM_ENTERPRISE = "1";
    忘掉企业版范围();
  });
});

describe("T-0561 get_watchlist 补项目下一步逾期", () => {
  it("mine 只给我负责的逾期项目；team 按可见范围（管理员看全部，销售看不到别人的）；没有逾期时不出字段", async () => {
    await 清项目();
    await 建("甲逾期", -3 * 小时);
    await 建("乙逾期", -5 * 小时, { owner: "lka_b", customerId: 客户B });
    await 建("甲今天", 3 * 小时);
    const 名们 = (r: { data: 看板数据 }) => (r.data.项目下一步逾期?.最近逾期 ?? []).map((x: { 项目: string }) => x.项目);
    const mine = await 工具("get_watchlist", "lka_a");
    expect(名们(mine)).toEqual(["甲逾期"]);
    expect(mine.data.项目下一步逾期.总数).toBe(1);
    expect(mine.summary).toContain("另有 1 个项目的下一步已逾期");
    expect(名们(await 工具("get_watchlist", "lka_admin", { scope: "team" }))).toEqual(["甲逾期", "乙逾期"]);
    expect(名们(await 工具("get_watchlist", "lka_b", { scope: "team" }))).toEqual(["乙逾期"]);
    await 清项目();
    expect("项目下一步逾期" in (await 工具("get_watchlist", "lka_a")).data).toBe(false);
  });
});

describe("T-0561 智能总结（客户页简报）取这位客户名下的项目下一步", () => {
  it("只取这位客户名下、我看得到的；公海脱敏函数作用在下一步文字上", async () => {
    await 清项目();
    await raw.project.create({ data: { name: "A客户项目", customerId: 客户A, ownerId: "lka_a", creatorId: "lka_a", nextStepAt: new Date(零点.getTime() + 2 * 小时), nextStepText: "约签 13800005601" } });
    await 建("B客户项目", 2 * 小时, { owner: "lka_b", customerId: 客户B });
    const r = await 以("lka_a", () => 取AI项目下一步({ 我: { id: "lka_a" }, now: 现在, customerId: 客户A, 脱敏: (s) => (s ? s.replace(/\d{11}/g, "***") : s) }));
    expect(项目下一步合起来(r).map((x) => [x.项目, x.下一步])).toEqual([["A客户项目", "约签 ***"]]);
    // 看不到的客户：带限定的 prisma 挡掉
    const 别 = await 以("lka_a", () => 取AI项目下一步({ 我: { id: "lka_a" }, now: 现在, customerId: 客户B }));
    expect(项目下一步合起来(别)).toEqual([]);
  });
});

describe("T-0561 与日程页同口径对拍", () => {
  it("管理员（全量可见）：AI 取的今起前 10、逾期前 10 与日程页同序同集合；每段总数 = 日程页分段数", async () => {
    await 清项目();
    await raw.project.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ name: `Q1-${i}`, customerId: 客户A, ownerId: "lka_a", creatorId: "lka_a", nextStepAt: new Date(零点.getTime() + (i + 1) * 60_000) })) });
    await raw.project.createMany({ data: Array.from({ length: 14 }, (_, i) => ({ name: `Q2-${i}`, customerId: 客户A, ownerId: "lka_a", creatorId: "lka_a", nextStepAt: new Date(零点.getTime() - (i + 1) * 60_000) })) });
    const 页 = await 以("lka_admin", () => 取计划页属性(mocks.user as never, {}));
    const 今 = 零点.getTime();
    const 页今起 = (页.项目下一步 ?? []).filter((x) => new Date(x.有效时刻!).getTime() >= 今 - 0 && !x.项目名.startsWith("Q2-"));
    const 页逾期 = (页.项目下一步 ?? []).filter((x) => x.项目名.startsWith("Q2-"));
    const ai = await 以("lka_admin", () => 取AI项目下一步({ 我: { id: "lka_admin" }, now: 现在 }));
    expect(ai.今起.map((x) => x.projectId)).toEqual(页今起.slice(0, 10).map((x) => x.id));
    expect(ai.逾期.map((x) => x.projectId)).toEqual(页逾期.slice(0, 10).map((x) => x.id));
    expect(ai.今起数).toBe(页今起.length);
    expect(ai.逾期数).toBe(页逾期.length);
    // 红数口径：lka_a 名下逾期数 = 角标
    const 我 = await 以("lka_a", () => 取AI项目下一步({ 我: { id: "lka_a" }, now: 现在, ownerId: "lka_a" }));
    expect(我.逾期数).toBe(14);
    expect(我.今起数).toBe(25);
  });
});
