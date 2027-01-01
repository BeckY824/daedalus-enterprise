/**
 * T-1384：短句真送了 AI 时，保存后的提示说「AI 正在看意思」；没送的旧话不变。
 * 判官是注入的假判官，AI 配置是假的；时钟固定，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "jia", role: "SALES", title: "", avatar: null as string | null },
  配置: { model: "假模型" } as { model: string } | null,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => false, getLlmConfig: async () => mocks.配置 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 自动分配不参与key } from "@/lib/biz-core/lead-assign";
import { 规则 } from "@/lib/biz-core/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 短沟通话of, 超时短沟通话of, 超时短沟通话, 短沟通话, 二期起键, 整词起键, 首条起键 } from "@/lib/biz-core/tri-state-quota";
import { 短句起键 } from "@/lib/biz-core/short-judge-keys";
import { AI复核并重判, 设AI复核调度 } from "@/lib/enterprise/ai-judge-run";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { beijingDay } from "@/lib/business-clock";
import { saveFollowUp } from "@/actions/customer-detail-actions";

const 现在 = new Date(20_000 * 86_400_000 + 3 * 3_600_000);
const 新话 = "已保存。字数不够，AI 正在看意思，几秒后刷新看结果";
const 半句 = "AI 判算之前，超时未跟进的计时不会停";

let 老板 = "", 甲 = "", 序 = 0;
const 造人 = async (email: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  return u.id;
};
/** 超时 = 老板分给甲的线索（计时中）；不然甲自己建的（不计时），走三态那句 */
async function 线索(超时: boolean) {
  序++;
  const 时 = new Date(现在.getTime() - 30 * 60_000);
  const c = await prisma.customer.create({ data: { name: `虚构客户${序}`, phone: "", salesOwnerId: 甲, contacts: { create: { name: "测试联系人", phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: c.id, ownerId: 甲, creatorId: 超时 ? 老板 : 甲, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 时 } });
  if (超时) await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: beijingDay(时).slice(0, 7), counted: false, createdAt: 时 } });
  // 不超时的那组：链已停（自己建的也会计时）
  else await prisma.entReplyOverdue.create({ data: { projectId: p.id, anchorAt: 时, holderId: 甲, since: 时, stoppedAt: 时 } });
  await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "活跃", enteredDay: beijingDay(现在) } });
  return { id: p.id, customerId: c.id };
}
const 记 = async (x: { id: string; customerId: string }, content: string) => {
  const r = await saveFollowUp({ customerId: x.customerId, projectId: x.id, type: "WECHAT", title: "", content, status: "已完成", occurredAt: new Date().toISOString() });
  expect(r.ok).toBe(true);
  return r as Extract<typeof r, { ok: true }>;
};
const 开短句 = async (开: boolean) => {
  await setSetting(规则.短句AI看意思.key, 开);
  await setSetting(短句起键, new Date(0).toISOString());
  invalidateSettingsCache();
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.配置 = { model: "假模型" };
  老板 = await 造人("boss", "director");
  甲 = await 造人("jia", "sales");
  mocks.user = { ...mocks.user, id: 甲 };
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
  await setSetting(超时转生效key, new Date(0).toISOString());
  await setSetting(规则.无意义沟通拦.key, false);
  for (const k of [二期起键, 整词起键, 首条起键]) await setSetting(k, new Date(0).toISOString());
  await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
  await 开短句(true);
  设AI复核调度(() => {});
});
afterEach(async () => { await 等通知推完(); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { 设AI复核调度(null); await prisma.$disconnect(); });

describe("短句保存后的提示", () => {
  it("开关关：两句旧话不变", async () => {
    await 开短句(false);
    expect(短沟通话of(await 记(await 线索(false), "去考察了"))).toBe(短沟通话.太短);
    expect(短沟通话of(await 记(await 线索(true), "去考察了"))).toBe(超时短沟通话("太短"));
  });

  it("开着、真送了 AI：说 AI 正在看意思", async () => {
    const r = await 记(await 线索(false), "去考察了");
    expect(r).toMatchObject({ 短沟通: "太短", AI复核中: true });
    expect(短沟通话of(r)).toBe(新话);
  });

  it("开着、没送：没配 AI、占位词、凑字 → 旧话不变", async () => {
    mocks.配置 = null;
    expect(短沟通话of(await 记(await 线索(false), "去考察了"))).toBe(短沟通话.太短);
    mocks.配置 = { model: "假模型" };
    expect(短沟通话of(await 记(await 线索(false), "已联系"))).toBe(短沟通话.占位词);
    expect(短沟通话of(await 记(await 线索(false), "哈哈哈哈哈哈哈哈哈哈哈哈"))).toBe(短沟通话.凑字);
  });

  it("开着、同一客户连着第二条短句：照样送 AI，出新话", async () => {
    const x = await 线索(false);
    const 一 = await 记(x, "去考察了");
    expect((await AI复核并重判(一.id, { 判官: async () => true })).结论).toBe("认真");
    vi.setSystemTime(new Date(现在.getTime() + 60_000));
    const 二 = await 记(x, "寄了样品");
    expect(二).toMatchObject({ 短沟通: "太短", AI复核中: true });
    expect(短沟通话of(二)).toBe(新话);
  });

  it("开着、真送了 AI、超时计时中：新话加超时半句，不叫人补一条", async () => {
    const r = await 记(await 线索(true), "去考察了");
    expect(r).toMatchObject({ 超时短沟通: "太短", AI复核中: true });
    expect(短沟通话of(r)).toBe(`${新话}。${半句}`);
    expect(超时短沟通话of(r)).toBe(`${新话}。${半句}`);
    expect(短沟通话of(r)).not.toContain("请补一条");
  });
});
