/**
 * 超时该转、没人能接：提醒能指派的上级一次（T-1538）。时钟是注入的固定时刻。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 超时转扫一遍, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 分配线索 } from "@/app/(app)/leads/assign-actions";
import { 忘掉没人接, 没人接留痕动作 } from "@/lib/enterprise/reply-overdue-stuck";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 补内贸线 } from "./helpers/seed-line";

const 起点 = 1_700_013_600_000; // 北京时间周三 10:00
const 分 = 60_000;

type 人 = { id: string; name: string };
let 老板: 人, 管: 人, 主: 人, 甲: 人, 乙: 人, 旁: 人;
let 序 = 0;

async function 造人(name: string, bizRole: string, line?: string): Promise<人> {
  const u = await prisma.user.create({ data: { email: `u${name}`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name };
}
const 写得进 = () => raw.$executeRawUnsafe("DROP TRIGGER IF EXISTS t1538_fail");
const 当 = <T,>(n: 人, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { ...mocks.user, id: n.id, name: n.name, email: `u${n.name}`, role: n === 管 ? "ADMIN" : "SALES" };
  return fn();
};
const 归 = (下: 人, 上: 人) => prisma.entMember.update({ where: { userId: 下.id }, data: { managerId: 上.id } });

async function 对钟() {
  const 现 = new Date(), 晚于 = { gt: 现 };
  await prisma.project.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.entLeadAssign.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
  await prisma.projectNodeLog.updateMany({ where: { at: 晚于 }, data: { at: 现 } });
  await prisma.customerOwnerLog.updateMany({ where: { at: 晚于 }, data: { at: 现 } });
  await prisma.entNotice.updateMany({ where: { createdAt: 晚于 }, data: { createdAt: 现 } });
}

async function 新线索(给: 人) {
  序++;
  const c = await prisma.customer.create({ data: { name: `客户${序}`, phone: "", salesOwnerId: 老板.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } });
  const p = await prisma.project.create({ data: { name: `线索${序}号`, customerId: c.id, ownerId: 老板.id, creatorId: 老板.id, phase: "线索", node: "潜客培育", bizLine: "内贸" } });
  const r = await 当(老板, () => 分配线索({ projectId: p.id, toUserId: 给.id }));
  if (!r.ok) throw new Error(JSON.stringify(r));
  await 对钟();
  return { id: p.id, name: p.name, customerId: c.id };
}

async function 过(m: number) {
  vi.setSystemTime(Date.now() + m * 分);
  await 超时转扫一遍(new Date());
  await 等通知推完();
  await 对钟();
}
const 没人接的 = async () => {
  const 名 = new Map((await prisma.user.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return (await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "overdue-no-taker:" } }, orderBy: { createdAt: "asc" } })).map((n) => ({ ...n, 收: 名.get(n.userId)! }));
};
/** 只有甲能接，别人都设成不接 */
const 都不接 = async (...们: 人[]) => { await setSetting(自动分配不参与key, Object.fromEntries([老板, 管, 主, ...们].map((x) => [x.id, "禁止"]))); invalidateSettingsCache(); };
const 主人 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).ownerId;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.setSystemTime(起点);
  序 = 0;
  忘掉没人接();
  await 写得进();
  老板 = await 造人("老板", "director");
  甲 = await 造人("甲", "sales", "内贸");
  乙 = await 造人("乙", "sales", "内贸");
  旁 = await 造人("旁", "sales", "内贸");
  主 = await 造人("主", "sales_mgr", "内贸");
  管 = await 造人("管", "director");
  await prisma.user.update({ where: { id: 管.id }, data: { role: "ADMIN" } });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板.id]: "禁止", [管.id]: "禁止", [主.id]: "禁止" });
  await setSetting(超时转生效key, new Date(起点 - 323 * 86400_000).toISOString());
  invalidateSettingsCache();
  await 补内贸线();
});
afterEach(async () => { await 等通知推完(); await 写得进(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("超时没人能接（T-1538）", () => {
  it("同组都不接：直属上级恰好收 1 条，点进去是这条线索；连扫、重启、通知被清都不重发；有人能接了照转", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲);
    await 都不接(乙, 旁);
    await 过(30); await 过(30); await 过(30);
    expect(await 主人(l.id)).toBe(甲.id);
    expect(await 没人接的()).toHaveLength(0); // 刚卡住，先等 30 分钟
    await 过(30); await 过(1); await 过(1);
    const [n, ...多] = await 没人接的();
    expect(多).toHaveLength(0);
    expect(n).toMatchObject({ 收: "主", title: `线索超时没人能接：${l.name}`, link: `/projects/${l.id}` });
    expect(n.body).toContain("甲的「");
    expect(n.body).toContain("请指派一位");
    忘掉没人接(); await prisma.entNotice.deleteMany({ where: { id: n.id } });
    await 过(1); await 过(31); await 过(1);
    expect(await 没人接的()).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { action: 没人接留痕动作, entityId: l.id } })).toBe(1);
    await 都不接(旁); await 过(1);
    expect(await 主人(l.id)).toBe(乙.id);
  });

  it("没有直属上级：给系统管理员", async () => {
    await 新线索(甲); await 都不接(乙, 旁);
    await 过(30); await 过(30); await 过(30); await 过(30);
    expect((await 没人接的()).map((n) => n.收).sort()).toEqual(["管", "老板"].sort()); // 总管理和管理员都算系统管理员
  });

  it("直属上级是教练、办不了：不发给他，隔级的也转不了，给系统管理员", async () => {
    const 只读 = await 造人("只读", "coach");
    await 归(甲, 只读); await 归(只读, 主);
    await 新线索(甲); await 都不接(乙, 旁, 只读);
    await 过(30); await 过(30); await 过(30); await 过(30);
    expect((await 没人接的()).map((n) => n.收).sort()).toEqual(["管", "老板"].sort());
  });

  it("直属上级今天请假：往上找，不发给 TA", async () => {
    await 归(甲, 主);
    const 日 = 北京日(new Date(起点));
    await prisma.entReceiveLeave.create({ data: { userId: 主.id, startDay: 日, endDay: 日 } });
    await 新线索(甲); await 都不接(乙, 旁);
    await 过(30); await 过(30); await 过(30); await 过(30);
    const 收 = (await 没人接的()).map((n) => n.收);
    expect(收.length).toBeGreaterThan(0);
    expect(收).not.toContain("主");
  });

  it("这一遍没写进去：不留痕，下一遍补上，只有一条", async () => {
    await 归(甲, 主);
    const l = await 新线索(甲); await 都不接(乙, 旁);
    vi.spyOn(console, "error").mockImplementation(() => {});
    await raw.$executeRawUnsafe(`CREATE TRIGGER t1538_fail BEFORE INSERT ON "EntNotice" WHEN NEW."dedupeKey" LIKE 'overdue-no-taker:%' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    await 过(30); await 过(30); await 过(30); await 过(30);
    expect(await 没人接的()).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { action: 没人接留痕动作, entityId: l.id } })).toBe(0);
    await 写得进();
    await 过(1); await 过(1);
    expect((await 没人接的()).map((n) => n.收)).toEqual(["主"]);
  });

  it("两条一起卡住合成一条；挑得到人的不发", async () => {
    await 归(甲, 主);
    await 新线索(甲); await 新线索(甲); await 都不接(乙, 旁);
    await 过(30); await 过(30); await 过(30); await 过(30);
    const 们 = await 没人接的();
    expect(们).toHaveLength(1);
    expect(们[0].title).toBe("线索超时没人能接：2 条");
    await prisma.entNotice.deleteMany({}); await 都不接();
    const l = await 新线索(甲);
    await 过(30); await 过(30); await 过(30); await 过(30);
    expect(await 主人(l.id)).not.toBe(甲.id);
    expect(await 没人接的()).toHaveLength(0);
  });
});
