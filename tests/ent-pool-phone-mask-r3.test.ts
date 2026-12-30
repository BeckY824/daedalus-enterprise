/**
 * 公海客户号码打码：第三轮审查补的出口（E-628 三 R3）。
 * 取客户近况（上次跟进、计划主题）、客户页 AI 简报（时间线、摘录、待办、计划）、客户详情页（备注、任务、计划）、
 * 客户列表行备注、复盘页沟通、删除联系人快照备注。公海客户 JSON 里不含原号；领回后含原号。
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import type { ReactElement } from "react";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
  prompt: "",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => false,
  chatJSON: async (p: string) => { mocks.prompt = p; return { story: "故事", current: "现在", talkingPoints: ["要点 [1]"], risks: [] }; },
}));
vi.mock("@/app/(app)/customers/[id]/CustomerDetail", () => ({ default: () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 取客户近况 } from "@/app/(app)/customers/[id]/pick";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 按序取客户行, 成列表行 } from "@/app/(app)/customers/query";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { deleteContact } from "@/app/(app)/customers/[id]/actions";

const 备注号 = "13711112222";
const 沟通号 = "13722223333";
const 计划号 = "13733334444";
const 任务号 = "13744445555";
const 联系备注号 = "13755556666";
const 全部 = [备注号, 沟通号, 计划号, 任务号];
const 不含 = (t: string, 们 = 全部) => { for (const h of 们) expect(t).not.toContain(h); };
const 含 = (t: string, 们 = 全部) => { for (const h of 们) expect(t).toContain(h); };

let 总管理 = { id: "", name: "director", email: "director@test", role: "SALES", title: "", avatar: null as string | null };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const u = await raw.user.create({ data: { email: "director@test", name: "director", title: "", role: "SALES", password: "x", active: true } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  总管理 = { ...总管理, id: u.id };
  mocks.user = { ...总管理 };
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  await raw.customer.create({ data: { id: "cj", name: "公海甲", phone: "", salesOwnerId: 占位.id, remark: `老板私人号 ${备注号} 别外传` } });
  await raw.customerPool.create({ data: { customerId: "cj", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  await raw.contact.create({ data: { id: "pj", name: "联系人甲", phone: "13866665678", customerId: "cj", isPrimary: true, remark: `备用 ${联系备注号}` } });
  await raw.followUp.create({ data: { customerId: "cj", ownerId: u.id, type: "PHONE", title: `回电 ${沟通号}`, content: `他留的新号 ${沟通号}，晚上打`, occurredAt: new Date(Date.UTC(2026, 10, 1)) } });
  await raw.followPlan.create({ data: { customerId: "cj", ownerId: u.id, subject: `打 ${计划号} 确认`, plannedAt: new Date(Date.UTC(2026, 11, 20)) } });
  await raw.task.create({ data: { customerId: "cj", ownerId: u.id, title: `回拨 ${任务号}` } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

beforeEach(async () => { await raw.customerPool.upsert({ where: { customerId: "cj" }, update: {}, create: { customerId: "cj", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } }); });
const 领回 = () => raw.customerPool.deleteMany({ where: { customerId: "cj" } });
const 以 = <T,>(fn: () => Promise<T>) => { mocks.user = { ...总管理 }; return 以谁的身份(总管理.id, fn); };

describe("取客户近况（列表上新建计划 / 记录跟进挑人后那一行）", () => {
  it("上次跟进标题、内容、计划主题没有原号；领回后有", async () => {
    const t = JSON.stringify(await 以(() => 取客户近况("cj")));
    expect(t).toContain("回电");
    不含(t, [沟通号, 计划号]);
    await 领回();
    含(JSON.stringify(await 以(() => 取客户近况("cj"))), [沟通号, 计划号]);
  });
});

describe("客户页 AI 简报", () => {
  it("给模型的时间线、备注、待办、计划没有原号，回给页面的摘录也没有；领回后有", async () => {
    const r = await 以(() => generateBrief({ customerId: "cj" }));
    expect(r.ok).toBe(true);
    expect(mocks.prompt).toContain("回电");
    不含(mocks.prompt);
    不含(JSON.stringify(r));
    await 领回();
    const r2 = await 以(() => generateBrief({ customerId: "cj" }));
    含(mocks.prompt);
    含(JSON.stringify(r2), [沟通号]);
  });
});

describe("客户详情页、客户列表行、复盘沟通、删除联系人快照", () => {
  const 页 = async () => {
    const el = (await 以(() => CustomerPage({ params: Promise.resolve({ id: "cj" }), searchParams: Promise.resolve({}) } as never))) as ReactElement<Record<string, unknown>>;
    return JSON.stringify(el.props, (_k, v) => (typeof v === "function" ? undefined : v));
  };
  it("客户详情：备注、任务标题、计划主题没有原号；领回后有", async () => {
    const t = await 页();
    expect(t).toContain("老板私人号");
    不含(t, [备注号, 任务号, 计划号, 沟通号]);
    await 领回();
    含(await 页(), [备注号, 任务号, 计划号]);
  });
  it("客户列表行（成列表行）备注没有原号；领回后有", async () => {
    const 行 = async () => JSON.stringify((await 以(() => 按序取客户行(["cj"]))).map((r) => 成列表行(r, (p) => p)));
    const t = await 行();
    expect(t).toContain("老板私人号");
    不含(t, [备注号]);
    await 领回();
    含(await 行(), [备注号]);
  });
  it("复盘页沟通：标题、内容没有原号；领回后有", async () => {
    const 项目 = await raw.project.create({ data: { name: "项目甲", customerId: "cj", ownerId: 总管理.id, creatorId: 总管理.id } });
    const f = await raw.followUp.findFirstOrThrow({ where: { customerId: "cj" } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: "明确需求" } });
    const 读 = async () => JSON.stringify(await 以(() => 复盘沟通of(undefined, { 段: "all" })));
    const t = await 读();
    expect(t).toContain("回电");
    不含(t, [沟通号]);
    await 领回();
    含(await 读(), [沟通号]);
  });
  it("删除联系人回前端的快照：备注里的号公海里打码；领回后原样", async () => {
    await raw.contact.create({ data: { id: "pdel", name: "待删", phone: "13899990000", customerId: "cj", remark: `另一个号 ${联系备注号}` } });
    const r = await 以(() => deleteContact("pdel"));
    expect(JSON.stringify(r)).not.toContain(联系备注号);
    expect(JSON.stringify(r)).not.toContain("13899990000");
  });
});
