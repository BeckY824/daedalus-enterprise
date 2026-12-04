/**
 * 超时未跟进：建档向导（带项目 / 只建客户）、客户页新建项目带出的首条沟通（FollowUpProject.withProjectCreate）。
 * E-843 起改成「按有效判」（替掉 E-570 的一律不算）：建档首条够格 = 有效，链停；无效（太短 / 占位词）= 照样 30 分钟提醒、60 分钟再提醒、90 分钟收回。
 * 三处判定（按分配 分配后沟通过的 / 按时 已回复的 / 之前的跟进 负责人跟过的）对建档首条同一把尺子。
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

describe("建档首条按有效判（E-843，替掉 E-570 一律不算）", () => {
  const 无效 = "好的";
  const 够格 = "回访客户确认了数量和付款方式，约了下周三当面谈";
  it("建档带够格首条：算有效，链停、不提醒不转", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true);
    expect((await 负责人跟过的([{ id: r.id, ownerId: 甲.id, customerId: r.customerId }])).size).toBe(1);
    expect(await 超时转扫一遍(京("2026-11-30 10:30"))).toMatchObject({ 提醒: 0, 转出: 0, 停: 1 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.id } })).ownerId).toBe(甲.id);
  });

  it("建档带无效首条：链不停，30 分钟提醒、60 分钟再提醒、90 分钟收回；转给下一位后他也要自己记", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true, 无效);
    expect((await 负责人跟过的([{ id: r.id, ownerId: 甲.id, customerId: r.customerId }])).size).toBe(0);
    expect(await 超时转扫一遍(京("2026-11-30 10:29"))).toMatchObject({ 提醒: 0, 停: 0 });
    expect(await 超时转扫一遍(京("2026-11-30 10:30"))).toMatchObject({ 提醒: 1, 停: 0 });
    expect(await 链(r.id)).toMatchObject({ stoppedAt: null, overdueAt: 京("2026-11-30 10:30") });
    expect(await 超时转扫一遍(京("2026-11-30 11:00"))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 链(r.id)).toMatchObject({ overdue2At: 京("2026-11-30 11:00") });
    expect(await 超时转扫一遍(京("2026-11-30 11:30"))).toMatchObject({ 转出: 1 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.id } })).ownerId).not.toBe(甲.id);
  });

  it("建档带无效首条 + 之后再记一条够格沟通（不带建档标记）：链停，不提醒、不转", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true, 无效);
    await 记(r.id, 甲.id, 京("2026-11-30 10:20"), false, 够格);
    expect(await 超时转扫一遍(京("2026-11-30 10:30"))).toMatchObject({ 提醒: 0, 转出: 0, 停: 1 });
    expect(await 链(r.id)).toMatchObject({ stoppedAt: 京("2026-11-30 10:30") });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: r.id } })).ownerId).toBe(甲.id);
  });

  it("提醒发出后才补一条够格沟通：收回前链停下", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), true, 无效);
    expect(await 超时转扫一遍(京("2026-11-30 10:30"))).toMatchObject({ 提醒: 1 });
    await 记(r.id, 甲.id, 京("2026-11-30 10:40"), false, 够格);
    expect(await 超时转扫一遍(京("2026-11-30 11:00"))).toMatchObject({ 转出: 0, 停: 1 });
  });

  it("对照：建档那条没带建档标记（老数据）、够格：链照停", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, new Date(t.getTime() + 5_000), false);
    expect(await 超时转扫一遍(京("2026-11-30 10:30"))).toMatchObject({ 提醒: 0, 停: 1 });
  });

  it("三处判定函数对建档首条同一把尺子：无效的都不算，够格的都算（只认负责人）", async () => {
    const t = 京("2026-11-30 10:00");
    const r = await 自建线索(甲, t);
    await 记(r.id, 甲.id, 京("2026-11-30 10:20"), true, 无效);
    const 项 = { id: r.id, ownerId: 甲.id, customerId: r.customerId, creatorId: 甲.id, createdAt: t, 基: t, replyStartAt: null, replyEndAt: 京("2026-11-30 10:30") };
    expect((await 负责人跟过的([项])).size).toBe(0);
    expect((await 分配后沟通过的([项])).size).toBe(0);
    expect((await 已回复的([项], true)).size).toBe(0);
    expect((await 已回复的([项])).size).toBe(0);
    await 记(r.id, 甲.id, 京("2026-11-30 10:50"), true, 够格);
    expect((await 负责人跟过的([项])).size).toBe(1);
    expect((await 分配后沟通过的([项])).size).toBe(1);
    expect((await 已回复的([项], true)).size).toBe(1);
  });

  it("按时（指定回复时间）链：建档首条无效不算回复，照提醒；够格算回复", async () => {
    const t = 京("2026-11-30 09:00");
    const r = await 自建线索(甲, t);
    await prisma.project.update({ where: { id: r.id }, data: { replyEndAt: 京("2026-11-30 10:00") } });
    await 记(r.id, 甲.id, 京("2026-11-30 09:30"), true, 无效);
    expect(await 超时转扫一遍(京("2026-11-30 11:00"))).toMatchObject({ 提醒: 1, 停: 0 });
    const r2 = await 自建线索(乙, t);
    await prisma.project.update({ where: { id: r2.id }, data: { replyEndAt: 京("2026-11-30 10:00") } });
    await 记(r2.id, 乙.id, 京("2026-11-30 09:30"), true);
    expect(await 超时转扫一遍(京("2026-11-30 11:30"))).toMatchObject({ 停: 1 });
  });
});
