/**
 * 夜扫自动进公海：「已回公海」按批发、崩后可补发（E-672 阶段 2）。
 *   - 一批（同一位负责人不拆）收完就发这一批的通知、写操作日志
 *   - 收到一半崩了（模拟第 2 批发通知时进程没了），再跑一轮：前一批没重发，后一批补发上，通知总数 = 收了几位
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

const 崩 = vi.hoisted(() => ({ 第几次调用崩: 0, 调用: 0 }));
vi.mock("@/lib/enterprise/tri-state-notice", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/tri-state-notice")>();
  return {
    ...m,
    已回公海通知: async (...a: Parameters<typeof m.已回公海通知>) => {
      崩.调用++;
      if (崩.调用 === 崩.第几次调用崩) throw new Error("模拟：进程在发通知时没了");
      return m.已回公海通知(...a);
    },
  };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫, 夜扫回海批, 回海已通知键 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";

const 起 = "2026-11-01";
const 第 = (n: number) => new Date(`${加天(起, n)}T00:10:00+08:00`);

let 人: string[];
let 客户们: string[];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  崩.第几次调用崩 = 0;
  崩.调用 = 0;
  夜扫回海批.大小 = 2;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  人 = [];
  for (const [i, n] of ["乙", "丙"].entries()) {
    const id = (await prisma.user.create({ data: { email: `u${i}`, name: n, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    人.push(id);
  }
  客户们 = [];
  for (let i = 0; i < 4; i++) {
    客户们.push((await prisma.customer.create({ data: { name: `客户${i + 1}`, phone: `1380000000${i + 1}`, salesOwnerId: 人[i % 2], createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id);
  }
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
  await 三态夜扫(第(180));
  await prisma.entCustomerClock.updateMany({ data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
});
afterEach(() => {
  夜扫回海批.大小 = 500;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const 回海通知 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-pooled:" } }, select: { userId: true, dedupeKey: true } });
const 日志 = () => prisma.auditLog.count({ where: { summary: { contains: "自动进客户公海" }, NOT: { summary: { contains: "出错" } } } });

describe("已回公海按批发、可补发", () => {
  it("没崩：2 批各发各的，4 位都收到、日志 2 条（一批一条）", async () => {
    await 三态夜扫(第(211));
    expect(await 回海通知()).toHaveLength(4);
    expect(await 日志()).toBe(2);
    const 记 = await getSetting<Record<string, string[]>>(回海已通知键);
    expect(Object.values(记!).flat().sort()).toEqual([...客户们].sort());
  });

  it("收到一半崩了：再跑一轮补发前一半（没通知的那批），已通知的不重发", async () => {
    崩.第几次调用崩 = 2;
    await expect(三态夜扫(第(211))).rejects.toThrow("模拟");
    // 4 位都已在公海；第 1 批（乙）已通知，第 2 批（丙）没有
    expect(await prisma.customerPool.count()).toBe(4);
    const 半 = await 回海通知();
    expect(半).toHaveLength(2);
    expect(new Set(半.map((x) => x.userId))).toEqual(new Set([人[0]]));
    // 下一分钟再跑：补发丙那批，乙的不重复
    await 三态夜扫(第(211));
    const 全 = await 回海通知();
    expect(全).toHaveLength(4);
    expect(new Set(全.map((x) => x.dedupeKey)).size).toBe(4);
    expect(全.filter((x) => x.userId === 人[0])).toHaveLength(2);
    expect(全.filter((x) => x.userId === 人[1])).toHaveLength(2);
    expect(await prisma.customerPool.count()).toBe(4);
    expect(await 日志()).toBe(2);
    // 再跑一次（模拟再来一分钟）什么也不再发
    await 三态夜扫(第(211));
    expect(await 回海通知()).toHaveLength(4);
  });

  it("崩在隔天：补发认的是客户进公海那天的 key，不是补发那天", async () => {
    崩.第几次调用崩 = 1;
    await expect(三态夜扫(第(211))).rejects.toThrow("模拟");
    expect(await 回海通知()).toHaveLength(0);
    await 三态夜扫(第(212));
    const 全 = await 回海通知();
    expect(全).toHaveLength(4);
    // 崩的是第 1 批（乙），第 2 批当晚根本没收：乙那批补发用 211 那天的 key，丙那批 212 夜里才收、key 是 212
    expect(全.filter((x) => x.userId === 人[0]).every((x) => x.dedupeKey.endsWith(`:${加天(起, 211)}`))).toBe(true);
    expect(全.filter((x) => x.userId === 人[1]).every((x) => x.dedupeKey.endsWith(`:${加天(起, 212)}`))).toBe(true);
  });
});
