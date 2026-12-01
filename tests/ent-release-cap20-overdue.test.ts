/**
 * E-612/615：待审批放回的线索 / 客户退出超时计时。
 * 用实际的超时转扫描（超时转扫一遍，假时钟）：已超时的线索挂成待审批 → 不提醒、不转走；驳回后从驳回时刻起重新计时，过了时限才提醒。
 * 客户级三态「待回收」钟的候选里也排除待审批客户（不提醒、不被系统收回）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 超时转扫一遍, 超时通知种类, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 驳回后重新计时 } from "@/lib/enterprise/release-cap";
import { 候选客户 } from "@/lib/enterprise/tri-state-db";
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
const 提醒数 = () => prisma.entNotice.count({ where: { userId: 甲, kind: 超时通知种类 } });

describe("E-615 待审批的线索退出超时扫描", () => {
  it("已超时的线索挂成待审批：不提醒、不转走；驳回后从驳回时刻重新计时，过了时限才提醒", async () => {
    const { pid } = await 建到点的();
    const 行 = await prisma.entReleaseCap.create({ data: { userId: 甲, day: "2026-11-20", kind: "project", targetId: pid, status: "待审批" } });
    expect(await 超时转扫一遍(京("2026-11-20 16:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(京("2026-11-20 17:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: pid } })).ownerId).toBe(甲);

    // 16:40 驳回：起点挪到驳回那一刻
    await prisma.entReleaseCap.update({ where: { id: 行.id }, data: { status: "已驳回" } });
    await 驳回后重新计时([{ kind: "project", targetId: pid }], 京("2026-11-20 16:40"));
    expect(await 超时转扫一遍(京("2026-11-20 17:00"))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 提醒数()).toBe(0);
    expect(await 超时转扫一遍(京("2026-11-20 17:45"))).toMatchObject({ 提醒: 1 });
    expect(await 提醒数()).toBe(1);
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
    expect(源).toMatch(/待审批的客户ids\(tx\)\)\.has\(id\)\) return null/);
  });
});
