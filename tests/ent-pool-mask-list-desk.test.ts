/**
 * 客户在公海时，项目列表的异常原因、验证结果、验证全文，和主管工作台（教练台）的项目名、下一步、卡点标题、命中理由，号码打码（同项目详情一把尺）；
 * 不在公海一字不变。号码、人名全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 市场成员key } from "@/lib/biz-core/market";
import { 能力键前缀, 清能力缓存 } from "@/lib/capability-store";
import { 配置键, 开关键, 复制默认 } from "@/packs/coach/lib/coach-desk-rules";
import { 读教练台 } from "@/packs/coach/lib/coach-desk-db";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

const 现在 = new Date("2001-01-31T04:00:00.000Z");
const 前 = (天: number) => new Date(现在.getTime() - 天 * 86400_000);
const 销售 = "ld_sales", 主管 = "ld_mkt_boss", 小市 = "ld_mkt", 老板 = "ld_boss";
const 号 = "13800001234", 码 = "138****1234";
const 文 = `改打 ${号}`, 码文 = `改打 ${码}`;
const 我 = (id: string) => ({ id, name: `名${id}`, email: `${id}@t`, role: "SALES", title: "", avatar: null });
const 用 = <T,>(人: string, fn: () => Promise<T>) => { 忘掉企业版范围(); return 以谁的身份(人, fn); };

async function 造(客户在: boolean) {
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "", salesOwnerId: 销售 } });
  const p = await prisma.project.create({ data: { name: 号, customerId: c.id, ownerId: 销售, creatorId: 小市, phase: "线索", node: "线索验证", createdAt: 前(30), nextStepText: 文, nextStepAt: 前(5), exceptionReason: 文 } });
  if (客户在) await prisma.customerPool.create({ data: { customerId: c.id, userId: 销售, at: 前(1) } });
  await prisma.entLeadVerify.create({ data: { projectId: p.id, verdict: "初验无效", pending: "市场复核", invalidReason: 文 } });
  await prisma.entLeadVerifyLog.create({ data: { projectId: p.id, userId: 销售, step: "销售初判", verdict: "无效", reason: 文, note: 文, at: 前(2) } });
  // 标题空：拿描述前 20 字当标题，号码压在截断边界上也不能漏半截
  await prisma.entBlocker.create({ data: { code: `BLK_${p.id}`, customerId: c.id, obstacle: "客户", dueDays: 3, dueAt: 前(4), title: "", description: `${"谈".repeat(12)} ${号}`, projectId: p.id, creatorId: 销售, phase: "线索", type: "内部", impact: "高", status: "待解决", createdAt: 前(8) } });
  await prisma.entCoachTopic.create({ data: { projectId: p.id, node: "线索验证", title: 文, body: "b", authorId: 老板, createdAt: 前(10) } });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  for (const [id, bizRole, managerId] of [[老板, "director", null], [主管, "marketing_mgr", null], [小市, "channel_ops", 主管], [销售, "sales", null]] as const) {
    await prisma.user.create({ data: { ...我(id), password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  }
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting(市场成员key, [小市]);
  await setSetting(能力键前缀 + 开关键, true);
  await setSetting(配置键, { ...复制默认(), topicNoReply: { 开: true, 天数: 3 }, blockerOver: { 开: true, 天数: 1 } });
  invalidateSettingsCache();
  清能力缓存();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe.each([["客户在公海", true, 码文, 码], ["都不在公海", false, 文, 号]] as const)("%s", (_名, 客户在, 要, 要号) => {
  it("项目列表：异常原因、验证结果、验证全文", async () => {
    await 造(客户在);
    const { 行 } = await 用(主管, () => 读项目列表(我(主管) as never, {}, 公海超时收回));
    expect(行).toHaveLength(1);
    expect.soft(行[0].exceptionReason).toBe(要);
    expect.soft(行[0].验证结果).toBe(`初验无效 · ${要}`);
    expect.soft(行[0].验证全文).toBe(`2001-01-29 名${销售} · 负责人判定 · 无效（无效原因：${要}；${要}）`);
    if (客户在) expect.soft(JSON.stringify(行)).not.toContain(号);
  });
  it("主管工作台：项目名、下一步、卡点标题、命中理由", async () => {
    await 造(客户在);
    const d = await 用(老板, () => 读教练台(我(老板), 现在));
    const r = d!.行们.find((x) => x.id === 销售)!;
    expect.soft(r.项目们[0]).toMatchObject({ 名: 要号, 下一步: { 文字: 要 } });
    expect.soft(r.下一步).toMatchObject({ 项目名: 要号, 文字: 要 });
    expect.soft(r.卡点?.项目名).toBe(要号);
    expect.soft(r.项目们[0].命中.map((x) => x.理由).join()).toContain(`教练主题「${要}」`);
    expect.soft(r.卡点?.标题).toBe(`${"谈".repeat(12)} ${要号}`.slice(0, 20));
    if (客户在) expect.soft(JSON.stringify(d)).not.toContain("13800");
  });
});
