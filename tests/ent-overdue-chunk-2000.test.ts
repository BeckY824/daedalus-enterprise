/**
 * 超时转 2,000+ 条同时进计时的一遍扫描（客户要的验证，11-30）：一次造 2,000 条以上编造线索项目、同一时刻到点，
 * 跑 超时转扫一遍（先提醒那遍、再转走那遍），断言不抛错、全部处理，并打出四个数：进计时 / 停下 / 提醒 / 转走。
 * 造法同 ent-overdue-chunk.test.ts；其中一部分在到点前负责人已记过有效沟通（= 停下，不提醒不转）
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时通知种类, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 清扫描告警记录 } from "@/lib/upstream-alert";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
const 造人 = async (email: string, name: string) => (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } })).id;

let 老板 = "", 甲 = "", 乙 = "";
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清扫描告警记录();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 甲, bizRole: "sales", line: "内贸" }, { userId: 乙, bizRole: "sales", line: "内贸" }] });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("2,000+ 条同时进计时", () => {
  it("2200 条同一时刻到点（其中 200 条负责人已记过沟通）：提醒那遍、转走那遍都不抛错、全部处理", async () => {
    const 总 = 2200, 停数 = 200;
    const 现 = new Date();
    const 行 = Array.from({ length: 总 }, (_, i) => ({ i, cid: `c-${i}`, pid: `p-${i}` }));
    await prisma.customer.createMany({ data: 行.map((r) => ({ id: r.cid, name: `客户${r.i}`, phone: "", salesOwnerId: 甲 })) });
    await prisma.project.createMany({
      data: 行.map((r) => ({ id: r.pid, name: `线索${r.i}`, customerId: r.cid, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 现, replyEndAt: 京("2026-11-20 15:00") })),
    });
    await prisma.entLeadAssign.createMany({ data: 行.map((r) => ({ projectId: r.pid, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: 现 })) });
    // 前 停数 条：到点前负责人已记了有效沟通 → 停下
    const 沟通们 = 行.slice(0, 停数).map((r) => ({ id: `f-${r.i}`, type: "PHONE", content: "电话沟通了报价和交期安排", occurredAt: 现, title: "", status: "已完成", customerId: r.cid, ownerId: 甲 }));
    await prisma.followUp.createMany({ data: 沟通们 });
    await prisma.followUpProject.createMany({ data: 行.slice(0, 停数).map((r) => ({ followUpId: `f-${r.i}`, projectId: r.pid, node: "潜客培育" })) });

    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 提醒遍 = await 超时转扫一遍(京("2026-11-20 16:00"));
    const 进计时 = await prisma.entReplyOverdue.count();
    const 提醒了 = await prisma.entNotice.count({ where: { kind: 超时通知种类 } });
    // 提醒那遍之后：从库里数已停下的链行（stoppedAt 非空）
    const 库停下 = await prisma.entReplyOverdue.count({ where: { stoppedAt: { not: null } } });
    const 转走遍 = await 超时转扫一遍(京("2026-11-20 16:30"));
    const 转走 = await prisma.project.count({ where: { ownerId: { not: 甲 }, id: { in: 行.map((r) => r.pid) } } });
    console.log(`[2000 验证] 进计时 ${进计时}（含已停下的 ${库停下} 条） / 停下 ${库停下}（提醒遍报 ${提醒遍.停}） / 提醒 ${提醒遍.提醒}（通知 ${提醒了} 条） / 转走 ${转走遍.转出}（库里 ${转走} 条换了负责人）`, JSON.stringify({ 提醒遍, 转走遍 }));

    expect(日志.mock.calls.some((c) => String(c[0]).includes("没扫成") || String(c[0]).includes("[告警]"))).toBe(false);
    expect(进计时).toBe(总);
    expect(库停下).toBe(停数);
    expect(库停下).toBe(提醒遍.停);
    expect(提醒遍.提醒).toBe(总 - 停数);
    expect(提醒了).toBe(总 - 停数);
    expect(转走遍.没转成).toBe(0);
    expect(转走).toBe(转走遍.转出);
    expect(转走遍.转出).toBe(总 - 停数);
    // 已沟通的 200 条一条都没动
    expect(await prisma.project.count({ where: { id: { in: 行.slice(0, 停数).map((r) => r.pid) }, ownerId: 甲 } })).toBe(停数);
  }, 600_000);
});
