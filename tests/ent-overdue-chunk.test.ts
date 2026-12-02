/**
 * 超时转每分钟扫描撞 SQLite 999 变量上限（Prisma P2029，11-30）：在链 + 历史候选的 id 整个塞进 IN，过了 999 整遍停、之后每分钟都败。
 * 现在 `in: <随链数增长的数组>` 一律按 分段查 每段 ≤ 400 个：分段工具单测、>1000 条在链时一遍照常扫成（该提醒的提醒、该转的转）、没扫成进告警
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
import { 超时转扫一遍, 自动转次数们, 超时通知种类, 超时转生效key, 负责人跟过的, 分配后沟通过的 } from "@/lib/enterprise/reply-overdue";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";
import { 分段查, 分段上限, 离职交接中的 } from "@/lib/enterprise/tri-state-db";
import { 摘联系人号 } from "@/lib/enterprise/contact-number-detach";
import * as 视图模块 from "@/lib/enterprise/view-as";
import { 指定回复提醒扫一遍 } from "@/lib/enterprise/reply-notice";
import { 清扫描告警记录 } from "@/lib/upstream-alert";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);

describe("分段查", () => {
  const 数 = (n: number) => Array.from({ length: n }, (_, i) => i);
  it.each([0, 1, 400, 401, 2000])("%i 个：每段 ≤ 400、拼起来顺序和个数不变", async (n) => {
    const 段们: number[][] = [];
    const 出 = await 分段查(数(n), async (段) => { 段们.push(段); return 段.map((x) => x * 2); });
    expect(分段上限).toBe(400);
    expect(出).toEqual(数(n).map((x) => x * 2));
    expect(段们.every((s) => s.length >= 1 && s.length <= 400)).toBe(true);
    expect(段们.length).toBe(Math.ceil(n / 400));
  });
});

let 老板: string, 甲: string, 乙: string;
const 造人 = async (email: string, name: string) => (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } })).id;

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

/** 批量造 n 条甲名下、链还在走但没到点的线索（一半按分配、一半按指定回复时间），再造一条到点的 */
async function 造在链(n: number) {
  const 现 = new Date();
  const 行 = Array.from({ length: n }, (_, i) => ({ i, cid: `c-${i}`, pid: `p-${i}`, 按时: i % 2 === 1 }));
  await prisma.customer.createMany({ data: 行.map((r) => ({ id: r.cid, name: `客户${r.i}`, phone: "", salesOwnerId: 甲 })) });
  await prisma.project.createMany({
    data: 行.map((r) => ({ id: r.pid, name: `线索${r.i}`, customerId: r.cid, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 现, ...(r.按时 ? { replyEndAt: 京("2026-11-20 20:00") } : {}) })),
  });
  await prisma.entLeadAssign.createMany({ data: 行.map((r) => ({ projectId: r.pid, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: 现 })) });
  // 链还在走：按时的基准 = 指定回复时间，按分配的 = 分配那一刻；计时起点都在 16:00 以后，这一遍不到点
  await prisma.entReplyOverdue.createMany({
    data: 行.map((r) => ({ projectId: r.pid, anchorAt: r.按时 ? 京("2026-11-20 20:00") : 现, holderId: 甲, since: r.按时 ? 京("2026-11-20 20:00") : 现 })),
  });
}
async function 建到点的() {
  const c = await prisma.customer.create({ data: { name: "到点客户", phone: "", salesOwnerId: 甲, contacts: { create: { name: "联系人", phone: "13900009999", isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: "到点线索", customerId: c.id, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", replyEndAt: 京("2026-11-20 15:00") } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: p.createdAt } });
  return p.id;
}

describe("在链 > 1000 条时一遍照常扫成", () => {
  it("1100 条在链：该提醒的提醒、该转的转，没扫成的告警不触发", async () => {
    await 造在链(1100);
    const id = await 建到点的();
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await 超时转扫一遍(京("2026-11-20 16:00"))).toMatchObject({ 提醒: 1, 转出: 0, 没转成: 0 });
    expect(await prisma.entNotice.count({ where: { userId: 甲, kind: 超时通知种类 } })).toBe(1);
    expect(await 超时转扫一遍(京("2026-11-20 16:30"))).toMatchObject({ 转出: 1, 没转成: 0 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId).toBe(乙);
    // 一遍里没有「没扫成」、没有告警
    expect(日志.mock.calls.some((c) => String(c[0]).includes("没扫成") || String(c[0]).includes("[告警]"))).toBe(false);
  }, 120_000);

  it("负责人跟过的 / 分配后沟通过的：1100 条一次传进去不抛、结果对（只有 3 条记过沟通）", async () => {
    await 造在链(1100);
    const 们 = Array.from({ length: 1100 }, (_, i) => ({ id: `p-${i}`, customerId: `c-${i}`, ownerId: 甲, creatorId: 老板, createdAt: new Date("2026-01-02T00:00:00Z"), 基: new Date("2026-01-02T00:00:00Z") }));
    const 记 = async (i: number) => {
      const f = await prisma.followUp.create({ data: { type: "PHONE", content: "电话沟通了报价和交期安排", occurredAt: new Date(), title: "", status: "已完成", customerId: `c-${i}`, ownerId: 甲 } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: `p-${i}`, node: "潜客培育" } });
    };
    for (const i of [3, 700, 1099]) await 记(i);
    expect([...(await 负责人跟过的(们))].sort()).toEqual(["p-1099", "p-3", "p-700"]);
    expect([...(await 分配后沟通过的(们))].sort()).toEqual(["p-1099", "p-3", "p-700"]);
  }, 120_000);
});

describe("转满次数一次分段取回", () => {
  it("1200 条在链：扫一遍不抛 P2029、不逐条 count，次数只走分段 groupBy（1201 条按分段上限切段，每段一次）", async () => {
    await 造在链(1200);
    await 建到点的();
    vi.stubEnv("CRM_READ_POOL", "0"); // 读通道是另一组连接，spy 看不到；关掉让查询都走主连接
    const 数 = vi.spyOn(prisma.projectNodeLog, "count");
    const 组 = vi.spyOn(prisma.projectNodeLog, "groupBy");
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    await 超时转扫一遍(京("2026-11-20 16:00"));
    expect(数).not.toHaveBeenCalled();
    expect(组).toHaveBeenCalledTimes(Math.ceil(1201 / 分段上限));
    expect(日志.mock.calls.some((c) => String(c[0]).includes("没扫成") || String(c[0]).includes("[告警]"))).toBe(false);
  }, 120_000);

  it("自动转次数们：1200 个 id 一次传进去，次数对（3 条有转让留痕）", async () => {
    await 造在链(1200);
    for (const i of [0, 600, 600, 1199]) {
      await prisma.projectNodeLog.create({ data: { projectId: `p-${i}`, userId: 系统.id, kind: "transfer", reason: 超时自动转理由, toPhase: "线索", toNode: "潜客培育" } });
    }
    const m = await 自动转次数们(Array.from({ length: 1200 }, (_, i) => `p-${i}`));
    expect([...m.entries()].sort()).toEqual([["p-0", 1], ["p-1199", 1], ["p-600", 2]]);
  }, 120_000);
});

describe("没扫成进告警", () => {
  it("扫描里查库抛错：这一遍照旧不抛、写日志，并且打一条 [告警][扫描没扫成]；每分钟连败同一原因只告警一次", async () => {
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    await 建到点的();
    const 错 = Object.assign(new Error("Query parameter limit exceeded"), { code: "P2029" });
    const 坏 = vi.spyOn(prisma.entReplyOverdue, "updateMany").mockRejectedValue(错);
    expect(await 超时转扫一遍(京("2026-11-20 16:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(坏).toHaveBeenCalled();
    const 告警 = () => 日志.mock.calls.filter((c) => String(c[0]).includes("[告警][扫描没扫成]"));
    expect(告警()).toHaveLength(1);
    expect(String(告警()[0][0])).toContain("超时自动转");
    await 超时转扫一遍(京("2026-11-20 16:01"));
    await 超时转扫一遍(京("2026-11-20 16:02"));
    expect(告警()).toHaveLength(1);
    // 查库恢复：扫成了，再败重新告警
    坏.mockRestore();
    await 超时转扫一遍(京("2026-11-20 16:03"));
    vi.spyOn(prisma.entReplyOverdue, "updateMany").mockRejectedValue(错);
    await 超时转扫一遍(京("2026-11-20 16:04"));
    expect(告警()).toHaveLength(2);
  }, 60_000);
});

describe("离职交接中的 / 摘联系人号：ids 一次 1100 条不抛、结果对", () => {
  it("离职交接中的：1100 个客户 id 一次传进去（全部交给 = 按负责人认），分段在函数内部", async () => {
    await 造在链(1100);
    await prisma.entHandover.create({ data: { kind: "离职", fromUserId: 甲, toUserId: 乙, byUserId: 老板, way: "全部", status: "待确认" } });
    const 中 = await 离职交接中的(prisma, Array.from({ length: 1100 }, (_, i) => `c-${i}`).concat(["没有这个客户"]));
    expect(中.size).toBe(1100);
    expect(中.has("c-0") && 中.has("c-1099")).toBe(true);
  }, 120_000);

  it("摘联系人号：1100 位联系人一次传进去，号都摘对（1 条留给客户、其余删）", async () => {
    await prisma.customer.create({ data: { id: "cc", name: "客户", phone: "13800001111", salesOwnerId: 甲 } });
    await prisma.contact.createMany({ data: Array.from({ length: 1100 }, (_, i) => ({ id: `ct-${i}`, customerId: "cc", name: `人${i}`, phone: "", isPrimary: false })) });
    await prisma.contactMethod.createMany({ data: Array.from({ length: 1100 }, (_, i) => ({ id: `cm-${i}`, customerId: "cc", contactId: `ct-${i}`, kind: "phone", value: i === 0 ? "13800001111" : `139${String(i).padStart(8, "0")}`, numberKey: i === 0 ? "13800001111" : `139${String(i).padStart(8, "0")}` })) });
    const r = await prisma.$transaction((tx) => 摘联系人号(tx, Array.from({ length: 1100 }, (_, i) => `ct-${i}`)));
    expect(r).toEqual({ 删: 1099, 留给客户: 1 });
    expect(await prisma.contactMethod.count({ where: { customerId: "cc" } })).toBe(1);
    expect((await prisma.contactMethod.findUniqueOrThrow({ where: { id: "cm-0" } })).contactId).toBeNull();
  }, 120_000);
});

describe("指定回复提醒扫成了清告警记录", () => {
  it("提醒扫描连败后扫成：下次再败重新告警", async () => {
    const 日志 = vi.spyOn(console, "error").mockImplementation(() => {});
    const 错 = Object.assign(new Error("boom"), { code: "P2029" });
    const 告警 = () => 日志.mock.calls.filter((c) => String(c[0]).includes("[告警][扫描没扫成]"));
    const 坏 = vi.spyOn(视图模块, "视图中跳过").mockRejectedValue(错);
    await 指定回复提醒扫一遍(京("2026-11-20 16:00"));
    await 指定回复提醒扫一遍(京("2026-11-20 16:01"));
    expect(告警()).toHaveLength(1);
    坏.mockRestore();
    await 指定回复提醒扫一遍(京("2026-11-20 16:02"));
    vi.spyOn(视图模块, "视图中跳过").mockRejectedValue(错);
    await 指定回复提醒扫一遍(京("2026-11-20 16:03"));
    expect(告警()).toHaveLength(2);
  }, 60_000);
});
