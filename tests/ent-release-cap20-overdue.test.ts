/**
 * E-612/615：待审批放回的线索 / 客户退出超时计时。
 * 用实际的超时转扫描（超时转扫一遍，假时钟）：已超时的线索挂成待审批 → 不提醒、不转走；驳回后从驳回时刻起重新计时，过了时限才提醒。
 * 客户级三态「待回收」钟的候选里也排除待审批客户（不提醒、不被系统收回）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 待回复客户of } from "@/lib/enterprise/reply-notice";
import { 超时转扫一遍, 超时通知种类, 超时转生效key, 历史起算key } from "@/lib/enterprise/reply-overdue";
import { 驳回后重新计时 } from "@/lib/enterprise/release-cap";
import { 候选客户, 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 清扫描告警记录 } from "@/lib/upstream-alert";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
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

async function 建到点的() {
  const c = await prisma.customer.create({ data: { name: "到点客户", phone: "", salesOwnerId: 甲, contacts: { create: { name: "联系人", phone: "13900009999", isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: "到点线索", customerId: c.id, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", replyEndAt: 京("2026-11-20 15:00") } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: p.createdAt } });
  return { cid: c.id, pid: p.id };
}
/** 按分配：没填指定回复时间，11-20 10:00 分给甲（10:00 起 1 小时没记有效沟通 = 提醒） */
async function 建按分配的() {
  const c = await prisma.customer.create({ data: { name: "分配客户", phone: "", salesOwnerId: 甲, contacts: { create: { name: "联系人", phone: "13900008888", isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: "分配线索", customerId: c.id, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2026-11-20 10:00") } });
  await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: 甲, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: 京("2026-11-20 10:00") } });
  return { cid: c.id, pid: p.id };
}
/** 历史起算：2025 年建的、没有分配记录的线索；历史起算时刻 11-20 09:00（历史基准 = 09:00，10:00 提醒） */
async function 建历史的() {
  await setSetting(历史起算key, 京("2026-11-20 09:00").toISOString());
  invalidateSettingsCache();
  const c = await prisma.customer.create({ data: { name: "历史客户", phone: "", salesOwnerId: 甲, contacts: { create: { name: "联系人", phone: "13900007777", isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: "历史线索", customerId: c.id, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2025-12-01 10:00") } });
  return { cid: c.id, pid: p.id };
}
const 提醒数 = () => prisma.entNotice.count({ where: { userId: 甲, kind: 超时通知种类 } });
const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });
const 挂审批 = (pid: string) => prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-20", kind: "project", targetId: pid, status: "待审批" } });
/** 驳回：状态改已驳回、decidedAt 写驳回那一刻（和 抢定 一样），再走三态那半（驳回后重新计时） */
async function 驳回(id: string, 时: Date) {
  const 行 = await prisma.entReleaseCap.update({ where: { id }, data: { status: "已驳回", decidedAt: 时, decidedById: 老板, note: "不放" } });
  await 驳回后重新计时([行]);
}

describe("E-615 待审批的线索退出超时扫描；驳回后从驳回那一刻重新计时（不改 replyStartAt / replyEndAt）", () => {
  it("有指定回复时间、没起链：待审批不提醒不转走；驳回后立刻扫不提醒、+60 分钟后才提醒；回复时间两格不动", async () => {
    const { pid } = await 建到点的();
    const 前 = await 项目(pid);
    const 行 = await 挂审批(pid);
    expect(await 超时转扫一遍(京("2026-11-20 16:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    expect((await 项目(pid)).ownerId).toBe(甲);
    await 驳回(行.id, 京("2026-11-20 16:40"));
    expect(await 超时转扫一遍(京("2026-11-20 16:40"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    expect(await 超时转扫一遍(京("2026-11-20 17:45"))).toMatchObject({ 提醒: 1 });
    expect(await 提醒数()).toBe(1);
    const 后 = await 项目(pid);
    expect(后.replyStartAt).toEqual(前.replyStartAt);
    expect(后.replyEndAt).toEqual(前.replyEndAt);
    expect(后.replyEndAt).toEqual(京("2026-11-20 15:00"));
  }, 60_000);

  it("有链（已在走、已提醒过）：待审批期间链不动；驳回后链整行重来，立刻不提醒、+30 分钟后才提醒（30/60/90）", async () => {
    const { pid } = await 建到点的();
    const 基 = 京("2026-11-20 15:00");
    await prisma.entReplyOverdue.create({ data: { projectId: pid, anchorAt: 基, holderId: 甲, since: 基, overdueAt: null } });
    const 行 = await 挂审批(pid);
    expect(await 超时转扫一遍(京("2026-11-20 16:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    await 驳回(行.id, 京("2026-11-20 16:40"));
    expect(await 超时转扫一遍(京("2026-11-20 16:41"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:09"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:10"))).toMatchObject({ 提醒: 1 }); // 驳回重计 = 30/60/90，从驳回那一刻 16:40 + 30 分钟
    expect((await 项目(pid)).replyEndAt).toEqual(基);
    expect((await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: pid } })).anchorAt).toEqual(京("2026-11-20 16:40"));
  }, 60_000);

  it("按分配（没填指定回复时间）：驳回后立刻扫不提醒、+30 分钟后才提醒；回复时间两格仍是空", async () => {
    const { pid } = await 建按分配的();
    const 行 = await 挂审批(pid);
    expect(await 超时转扫一遍(京("2026-11-20 16:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    await 驳回(行.id, 京("2026-11-20 16:40"));
    expect(await 超时转扫一遍(京("2026-11-20 16:41"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:09"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:10"))).toMatchObject({ 提醒: 1 });
    const 后 = await 项目(pid);
    expect(后.replyStartAt).toBeNull();
    expect(后.replyEndAt).toBeNull();
  }, 60_000);

  it("历史起算（无链）：待审批不提醒不转走；驳回后立刻不提醒、+30 分钟后才提醒", async () => {
    const { pid } = await 建历史的();
    const 行 = await 挂审批(pid);
    expect(await 超时转扫一遍(京("2026-11-20 10:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 12:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    expect(await prisma.entReplyOverdue.count({ where: { projectId: pid } })).toBe(0);
    expect((await 项目(pid)).ownerId).toBe(甲);
    await 驳回(行.id, 京("2026-11-20 12:10"));
    expect(await 超时转扫一遍(京("2026-11-20 12:11"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 12:39"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 12:40"))).toMatchObject({ 提醒: 1 });
  }, 60_000);

  it("历史起算（链已停）：待审批不重起链、不提醒不转走", async () => {
    const { pid } = await 建历史的();
    const 旧 = 京("2025-12-02 10:00");
    await prisma.entReplyOverdue.create({ data: { projectId: pid, anchorAt: 旧, holderId: 甲, since: 旧, overdueAt: null, stoppedAt: 旧 } });
    await 挂审批(pid);
    expect(await 超时转扫一遍(京("2026-11-20 10:30"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 12:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    expect((await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: pid } })).anchorAt).toEqual(旧);
    expect((await 项目(pid)).ownerId).toBe(甲);
  }, 60_000);

  it("待审批客户名下的线索同样退出；作废（放回没成）也从作废那一刻重新计时；撤销放回的作废不重计", async () => {
    const { cid } = await 建按分配的();
    const 行 = await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-20", kind: "customer", targetId: cid, status: "待审批" } });
    expect(await 超时转扫一遍(京("2026-11-20 16:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    await prisma.entReleaseCap.update({ where: { id: 行.id }, data: { status: "已作废", decidedAt: 京("2026-11-20 16:40"), note: "没放成" } });
    expect(await 超时转扫一遍(京("2026-11-20 17:00"))).toMatchObject({ 提醒: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:45"))).toMatchObject({ 提醒: 1 });
    // 撤销放回的作废不算重新计时：另一条线索照旧按原基准（早已超时）
    const 乙线 = await prisma.project.create({ data: { name: "撤销线索", customerId: cid, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2026-11-20 10:00") } });
    await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-20", kind: "project", targetId: 乙线.id, status: "已作废", decidedAt: 京("2026-11-20 17:50"), note: "撤销放回" } });
    const { 重计时刻们 } = await import("@/lib/enterprise/release-cap");
    expect((await 重计时刻们(prisma, [{ id: 乙线.id, customerId: cid, ownerId: 甲 }])).get(乙线.id)).toEqual(京("2026-11-20 16:40")); // 客户行的作废（16:40）算，项目行的撤销（17:50）不算
  }, 60_000);
});

describe("E-615 三态客户级待回收钟排除待审批客户", () => {
  it("候选客户不含挂着待审批放回的客户；驳回（状态变了）后又回来", async () => {
    const a = await prisma.customer.create({ data: { name: "待审批客户", phone: "", salesOwnerId: 甲 } });
    const b = await prisma.customer.create({ data: { name: "普通客户", phone: "", salesOwnerId: 甲 } });
    const 行 = await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-20", kind: "customer", targetId: a.id, status: "待审批" } });
    const 有 = await 候选客户(prisma);
    expect(有).toContain(b.id);
    expect(有).not.toContain(a.id);
    await prisma.entReleaseCap.update({ where: { id: 行.id }, data: { status: "已驳回" } });
    expect(await 候选客户(prisma)).toContain(a.id);
  });

  it("系统自动进公海那一步（自动进公海一位）也查待审批", () => {
    const 源 = readFileSync("src/lib/enterprise/tri-state-db.ts", "utf8");
    expect(源).toMatch(/待审批的客户ids\(tx\)\)\.has\(id\)[^\n]*\) return null/);
  });
});

describe("E-615 三态开着：待审批客户不进公海、不发待回收提醒；驳回后钟从驳回那天重起", () => {
  const 起 = "2026-11-01";
  const 第 = (n: number) => new Date(`${加天(起, n)}T00:10:00+08:00`);
  const 八点 = (n: number) => new Date(`${加天(起, n)}T08:40:00+08:00`);
  const 钟 = (id: string) => prisma.entCustomerClock.findUnique({ where: { customerId: id } });
  const 在公海 = async (id: string) => !!(await prisma.customerPool.findUnique({ where: { customerId: id } }));
  const 建 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 甲, createdAt: new Date("2026-10-01T10:00:00+08:00") } }).then((c) => c.id);

  it("待审批客户：夜扫不进公海、待回收提醒不发（对照客户照常）；驳回后钟从驳回那天重起（活跃、不进公海）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: "2026-11-01" }, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    const A = await 建("待审批客户"), B = await 建("对照客户");
    await 三态夜扫(第(180)); // 两位都进待回收
    expect((await 钟(A))!.state).toBe("待回收");
    expect((await 钟(B))!.state).toBe("待回收");
    const 行 = await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-01", kind: "customer", targetId: A, status: "待审批" } });
    for (const n of [190, 200]) {
      await 三态夜扫(第(n));
      await 钟上三态提醒(八点(n));
    }
    expect((await 钟(B))!.noticeCount).toBe(2); // 对照：提醒发了
    expect((await 钟(A))!.noticeCount).toBe(0); // 待审批：一条没发
    await prisma.entCustomerClock.updateMany({ where: { customerId: { in: [A, B] } }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
    await 三态夜扫(第(211));
    expect(await 在公海(B)).toBe(true);
    expect(await 在公海(A)).toBe(false);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: A } })).salesOwnerId).toBe(甲);
    // 驳回（第 211 天）：当一次动静，钟从这天重起
    const 驳 = await prisma.entReleaseCap.update({ where: { id: 行.id }, data: { status: "已驳回", decidedAt: 第(211), note: "不放" } });
    await 驳回后重新计时([驳]);
    expect((await 钟(A))!.progressDay).toBe(加天(起, 211));
    await 三态夜扫(第(212));
    expect(await 在公海(A)).toBe(false);
    expect((await 钟(A))!.state).toBe("活跃");
  }, 60_000);

  it("名下有待审批项目的客户也不进候选；项目离开申请人名下后恢复", async () => {
    const c = await 建("项目待审批客户");
    const p = await prisma.project.create({ data: { name: "待审批项目", customerId: c, ownerId: 甲, creatorId: 老板, phase: "线索", node: "潜客培育" } });
    await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-01", kind: "project", targetId: p.id, status: "待审批" } });
    expect(await 候选客户(prisma)).not.toContain(c);
    await prisma.project.update({ where: { id: p.id }, data: { ownerId: 乙 } });
    expect(await 候选客户(prisma)).toContain(c);
  });

  it("客户级驳回只重计申请人名下的线索：同客户下别人负责的、链已停的线索不起链、不提醒、不转走", async () => {
    const { cid } = await 建按分配的();
    const 乙线 = await prisma.project.create({ data: { name: "别人的线索", customerId: cid, ownerId: 乙, creatorId: 老板, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 京("2026-11-20 10:00") } });
    await prisma.entLeadAssign.create({ data: { projectId: 乙线.id, toUserId: 乙, fromUserId: 老板, byUserId: 老板, month: "2026-11", counted: false, createdAt: 京("2026-11-20 10:00") } });
    await prisma.entReplyOverdue.create({ data: { projectId: 乙线.id, anchorAt: 京("2026-11-20 10:00"), holderId: 乙, since: 京("2026-11-20 10:00"), overdueAt: 京("2026-11-20 11:00"), stoppedAt: 京("2026-11-20 11:30") } });
    const 行 = await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-20", kind: "customer", targetId: cid, status: "待审批" } });
    await 驳回(行.id, 京("2026-11-20 16:40"));
    const { 重计时刻们, 近期重计的项目ids } = await import("@/lib/enterprise/release-cap");
    expect((await 重计时刻们(prisma, [{ id: 乙线.id, customerId: cid, ownerId: 乙 }])).size).toBe(0);
    expect(await 近期重计的项目ids(prisma, 京("2026-11-01 00:00"))).not.toContain(乙线.id);
    await 超时转扫一遍(京("2026-11-20 17:45"));
    expect(await prisma.entNotice.count({ where: { userId: 乙, kind: 超时通知种类 } })).toBe(0);
    expect((await 项目(乙线.id)).ownerId).toBe(乙);
    expect((await prisma.entReplyOverdue.findUniqueOrThrow({ where: { projectId: 乙线.id } })).stoppedAt).not.toBeNull();
  }, 60_000);
});

describe("E-615 待审批放回的线索退出首页「待首步跟进」（起链前）", () => {
  it("自建线索起链前首页有一行；因单日超 20 条挂起待审批后不再显示、条数不算它（驳回后的重新计时见上面几条）", async () => {
    const t = 京("2026-11-30 10:00");
    const c = await prisma.customer.create({ data: { name: "自建客户", phone: "", salesOwnerId: 甲, contacts: { create: { name: "联系人", phone: "13900006666", isPrimary: true } } } });
    const p = await prisma.project.create({ data: { name: "自建线索", customerId: c.id, ownerId: 甲, creatorId: 甲, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: t } });
    const 现 = new Date(t.getTime() + 60_000);
    expect(await 待回复客户of(甲, 现)).toMatchObject({ 条数: 1, 最早: { projectId: p.id } });
    const 行 = await 挂审批(p.id);
    expect(await 待回复客户of(甲, 现)).toBeNull();
    expect(行.status).toBe("待审批");
  }, 60_000);
});
