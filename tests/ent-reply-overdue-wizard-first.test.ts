/**
 * 超时未跟进（E-570，11-30）阶段 1：建档向导（带项目 / 只建客户）、客户页新建项目带出的首条沟通（FollowUpProject.withProjectCreate）
 * 一律不算「已跟进」——销售建完必须在时限内再记一条有效沟通，否则照样提醒、转走；之后再记一条够格的沟通 = 链停下。
 * 三处判定（按分配 分配后沟通过的 / 按时 已回复的 / 之前的跟进 负责人跟过的）都排除它。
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
import { 已回复的 } from "@/lib/enterprise/reply-notice";
import { 超时转扫一遍, 超时转生效key, 负责人跟过的, 分配后沟通过的 } from "@/lib/enterprise/reply-overdue";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
type 人 = { id: string; name: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
/** 销售自建的线索（负责人 = 建的人），建档那一刻 = t */
async function 自建线索(owner: 人, t: Date) {
  序++;
  const cid = (await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: owner.id, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
  const p = await prisma.project.create({ data: { name: `线索${序}`, customerId: cid, ownerId: owner.id, creatorId: owner.id, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: t } });
  return { id: p.id, customerId: cid };
}
const 内容 = "电话沟通了报价和交期，客户说下周回复确认数量";
/** 记一条沟通；建档首条 = 带 withProjectCreate（建档向导 / 只建客户 / 客户页新建项目写的那条） */
async function 记(projectId: string, ownerId: string, at: Date, 建档首条: boolean, content = 内容) {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  const f = await prisma.followUp.create({ data: { type: "PHONE", content, occurredAt: at, createdAt: at, title: "", status: "已完成", customerId: p.customerId, ownerId } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: p.node, withProjectCreate: 建档首条 } });
}
const 链 = (projectId: string) => prisma.entReplyOverdue.findUnique({ where: { projectId } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 甲.id, bizRole: "sales", line: "内贸" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "内贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  await setSetting(超时转生效key, 京("2026-01-01 00:00").toISOString());
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("建档首条一律不算已跟进（E-570）", () => {
  it("销售自建、建档带够格首条：链不停，按时提醒、转走；转给下一位后他也要自己记", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true);
    expect((await 负责人跟过的([{ id: r.id, ownerId: 甲.id, customerId: r.customerId }])).size).toBe(0);
    expect(await 超时转扫一遍(京("2026-11-30 14:00"))).toMatchObject({ 提醒: 1, 停: 0 });
    expect(await 链(r.id)).toMatchObject({ stoppedAt: null, overdueAt: 京("2026-11-30 14:00") });
    expect(await 超时转扫一遍(京("2026-11-30 14:30"))).toMatchObject({ 转出: 1 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.id } })).ownerId).not.toBe(甲.id);
  });

  it("建档带够格首条 + 之后再记一条够格沟通（不带建档标记）：链停，不提醒、不转", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true);
    await 记(r.id, 甲.id, 京("2026-11-30 10:40"), false, "回访客户确认了数量和付款方式，约了下周三当面谈");
    expect(await 超时转扫一遍(京("2026-11-30 11:00"))).toMatchObject({ 提醒: 0, 转出: 0, 停: 1 });
    expect(await 链(r.id)).toMatchObject({ stoppedAt: 京("2026-11-30 11:00") });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.id } })).ownerId).toBe(甲.id);
  });

  it("提醒发出后才再记一条够格沟通：转走前链停下", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true);
    expect(await 超时转扫一遍(京("2026-11-30 14:00"))).toMatchObject({ 提醒: 1 });
    await 记(r.id, 甲.id, 京("2026-11-30 14:10"), false, "回访客户确认了数量和付款方式，约了下周三当面谈");
    expect(await 超时转扫一遍(京("2026-11-30 14:30"))).toMatchObject({ 转出: 0, 停: 1 });
  });

  it("对照：建档那条没带建档标记（老数据）、同一刻随手记的：按旧口径（负责人跟过的）链照停", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), false);
    expect(await 超时转扫一遍(京("2026-11-30 11:00"))).toMatchObject({ 提醒: 0, 停: 1 });
  });

  it("三处判定函数都排除建档首条：负责人跟过的 / 分配后沟通过的 / 已回复的（只认负责人）；别人的、非建档的不受影响", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 京("2026-11-30 10:20"), true);
    const 项 = { id: r.id, ownerId: 甲.id, customerId: r.customerId, creatorId: 甲.id, createdAt: t, 基: t, replyStartAt: null, replyEndAt: 京("2026-11-30 10:30") };
    expect((await 负责人跟过的([项])).size).toBe(0);
    expect((await 分配后沟通过的([项])).size).toBe(0);
    expect((await 已回复的([项], true)).size).toBe(0);
    // 不只认负责人的口径（本文件自己的提醒 / 首页待办）照旧谁记的都算，但建档首条也不算（客户口径：无论字数一律不算已跟进）
    expect((await 已回复的([项])).size).toBe(0);
    await 记(r.id, 甲.id, 京("2026-11-30 10:50"), false, "回访客户确认了数量和付款方式，约了下周三当面谈");
    expect((await 负责人跟过的([项])).size).toBe(1);
    expect((await 分配后沟通过的([项])).size).toBe(1);
    expect((await 已回复的([项], true)).size).toBe(1);
  });

  it("按时（指定回复时间）链：建档首条也不算回复，过了 1 小时照提醒", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: r.id }, data: { replyEndAt: 京("2026-11-30 10:00") } });
    await 记(r.id, 甲.id, 京("2026-11-30 09:30"), true);
    expect(await 超时转扫一遍(京("2026-11-30 11:00"))).toMatchObject({ 提醒: 1, 停: 0 });
  });
});
