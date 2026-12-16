/** 249 起算日审后修二（B / D）：列上的数 = 点开的行数，设前设后各一次。时钟冻结在远期，日期全相对它算 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 统计起算key } from "@/lib/enterprise/stats-start";
import { 按人异常of, 超时未跟项目of } from "@/lib/project/review-extras-db";
import { 有效沟通of } from "@/lib/project/eff-talk-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";

const 年 = 2099;
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));
const 起算 = `${年}-03-10`;
const 旧建 = new Date(Date.UTC(年, 2, 5, 4));
const 新建 = new Date(Date.UTC(年, 2, 20, 4));
const 设 = async (v: string) => { await setSetting(统计起算key, v); invalidateSettingsCache(); 忘掉企业版范围(); };
let 老板 = "";
let 序 = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  await setSetting(超时转生效key, new Date(今.getTime() - 30 * 86_400_000).toISOString());
  invalidateSettingsCache();
  // 两个线索都超时没人跟、也都被自动转过一次；一个建档在起算日前、一个在后
  const 回复 = new Date(今.getTime() - 2 * 86_400_000);
  for (const [名, 建] of [["旧项目", 旧建], ["新项目", 新建]] as const) {
    const c = await prisma.customer.create({ data: { name: `${名}客户`, phone: `1393${String(++序).padStart(7, "0")}`, salesOwnerId: 老板 } });
    const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 老板, creatorId: 老板, replyEndAt: 回复, createdAt: 建 } as never });
    await prisma.entReplyOverdue.create({ data: { projectId: p.id, anchorAt: 回复, holderId: 老板, since: 回复, overdueAt: new Date(回复.getTime() + 3_600_000) } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 系统.id, kind: "transfer", fromOwnerId: 老板, toOwnerId: 老板, reason: 超时自动转理由, at: new Date(今.getTime() - 86_400_000), fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
  }
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(async () => void (await prisma.$disconnect()));

describe("249-B 列上的数 = 点开的行数（设前设后）", () => {
  it("超时未跟：按人那一列的数 = 点开名单的行数；不设 2、设了 1", async () => {
    for (const [v, 期望] of [["", 2], [起算, 1]] as const) {
      await 设(v);
      const 行 = await 以谁的身份(老板, () => 超时未跟项目of(undefined));
      const 列 = await 以谁的身份(老板, () => 按人异常of(undefined));
      expect(行).toHaveLength(期望);
      expect(列.超时?.[老板] ?? 0).toBe(行!.length);
    }
  });

  it("超时被转走：每人那一行的转走数 = 库里点开的节点记录条数（项目建档日按起算截）；不设 2、设了 1", async () => {
    const 量 = async () => { const org = await 读组织(); const r = await 有效沟通of(undefined, { 周数: 8, org, now: 今 }); return { 合计: r.合计.转走, 行: r.人们.find((x) => x.id === 老板)?.合计.转走 ?? 0 }; };
    for (const [v, 期望] of [["", 2], [起算, 1]] as const) {
      await 设(v);
      const 点开 = await prisma.projectNodeLog.count({ where: { kind: "transfer", fromOwnerId: 老板, reason: { contains: 超时自动转理由 }, ...(v ? { project: { createdAt: { gte: new Date(`${v}T00:00:00+08:00`) } } } : {}) } });
      expect(点开).toBe(期望);
      expect(await 以谁的身份(老板, 量)).toEqual({ 合计: 期望, 行: 期望 });
    }
  });
});
