/**
 * 数据页签「超时未跟」列走批量版 我超时未跟进们：
 * 1) 批量版与逐人调单人版结果逐人一致（3 人各若干项目：过时未跟、过时已跟、转满 3 次）；
 * 2) 查询数不随人数线性涨（原来每个负责人各发一轮约 8 句，30 人两百多句抢连接池）。
 * 量法同 tests/ent-customer-list-queries.test.ts：生成的 PrismaClient 换成带 query 事件的子类。时钟：链基准都取相对「现在」的偏移，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清首页缓存 } from "@/lib/home-cache";
import { dayjs } from "@/lib/utils";
import { 我超时未跟进的, 我超时未跟进们, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 系统, 超时自动转理由 } from "@/lib/project-core/timeout";

const 人们 = ["bt_a", "bt_b", "bt_c", "bt_d", "bt_e", "bt_f"];
let 序 = 0;

async function 建人们(n: number) {
  for (const id of 人们.slice(0, n)) {
    await prisma.user.create({ data: { id, name: id, email: `${id}@t`, password: "x", title: "", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
  }
  await prisma.user.create({ data: { id: "bt_boss", name: "boss", email: "bt_boss@t", password: "x", title: "", role: "ADMIN" } });
  await prisma.entMember.create({ data: { userId: "bt_boss", bizRole: "director" } });
}
async function 建线索(owner: string, 名: string, 回复: Date) {
  const c = await prisma.customer.create({ data: { name: `${名}客户`, phone: `1393${String(++序).padStart(7, "0")}`, salesOwnerId: owner } });
  const p = await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: owner, creatorId: "bt_boss", replyEndAt: 回复 } });
  await prisma.entReplyOverdue.create({ data: { projectId: p.id, anchorAt: 回复, holderId: owner, since: 回复, overdueAt: dayjs(回复).add(1, "hour").toDate() } });
  return { p, c };
}
async function 每人造项目(owner: string) {
  const 过 = dayjs().subtract(2, "day").toDate();
  await 建线索(owner, `${owner}-过时未跟`, 过);
  const 已 = await 建线索(owner, `${owner}-过时已跟`, 过);
  const f = await prisma.followUp.create({ data: { type: "PHONE", content: "电话联系上了，客户要报价单，约了明天看样品", occurredAt: dayjs(过).add(2, "hour").toDate(), title: "", status: "已完成", customerId: 已.c.id, ownerId: owner } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 已.p.id, node: "潜客培育" } });
  const 满 = await 建线索(owner, `${owner}-转满`, 过);
  for (let i = 0; i < 3; i++) {
    await prisma.projectNodeLog.create({ data: { projectId: 满.p.id, userId: 系统.id, kind: "transfer", fromOwnerId: "bt_boss", toOwnerId: owner, reason: 超时自动转理由, at: dayjs(过).subtract(i + 1, "day").toDate(), fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
  }
}

describe("我超时未跟进们：批量版", () => {
  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    清首页缓存();
    忘掉企业版范围();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await setSetting(超时转生效key, dayjs().subtract(30, "day").toISOString());
    invalidateSettingsCache();
  });
  afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
  afterAll(() => prisma.$disconnect());

  /** 量一次调用发了多少句：开记、等齐、清空 → 跑 → 等齐、关记 */
  async function 量<T>(跑: () => Promise<T>): Promise<{ 结果: T; 句数: number }> {
    记.开 = true;
    await 都等齐(记.们, 记.句);
    记.句.length = 0;
    const 结果 = await 跑();
    await 都等齐(记.们, 记.句);
    记.开 = false;
    return { 结果, 句数: 记.句.length };
  }

  it("批量版与逐人调单人版逐人一致（含转满 3 次的）；人少人多查询数一样、不随人数涨", async () => {
    await 建人们(6);
    for (const id of 人们) await 每人造项目(id);
    const 逐人 = new Map<string, Awaited<ReturnType<typeof 我超时未跟进的>>>();
    for (const id of 人们.slice(0, 3)) 逐人.set(id, await 我超时未跟进的(id));
    for (const [id, 行们] of 逐人) {
      expect(行们.map((x) => x.name).sort(), id).toEqual([`${id}-过时未跟`, `${id}-转满`].sort());
      // 转满 3 次留在手里：不带转走截止
      expect(行们.find((x) => x.name.endsWith("转满"))?.转走于).toBeNull();
    }
    const 三 = await 量(() => 我超时未跟进们(人们.slice(0, 3)));
    for (const id of 人们.slice(0, 3)) expect(三.结果.get(id), id).toEqual(逐人.get(id));
    const 六 = await 量(() => 我超时未跟进们(人们));
    expect([...六.结果.keys()].sort()).toEqual([...人们].sort());
    for (const id of 人们.slice(0, 3)) expect(六.结果.get(id), id).toEqual(逐人.get(id));
    // 查询数不随人数涨：3 人和 6 人句数相同，且比逐人（每人一轮）少得多
    const 单 = await 量(() => 我超时未跟进的(人们[0]));
    console.log(`[批量查询数] 单人版 ${单.句数} 句；批量 3 人 ${三.句数} 句、6 人 ${六.句数} 句（逐人 6 人约 ${单.句数 * 6} 句）`);
    expect(六.句数).toBe(三.句数);
    expect(六.句数).toBeLessThan(单.句数 * 3);
    // 开关没开 / 空名单：空
    expect((await 我超时未跟进们([])).size).toBe(0);
  });
});
