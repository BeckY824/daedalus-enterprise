/**
 * 夜扫自动进公海：逐位兜错（E-672 阶段 1）。
 *   - 3 位到期客户，中间一位写入抛错：另两位照收、错误进操作日志（带客户 id）、夜扫整段算成功（记号照写，不会每分钟整套重算）
 *   - 下一晚再扫：已收的不重复收，出错那位照样只跳过
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

const 坏 = vi.hoisted(() => ({ ids: new Set<string>(), 一次: new Set<string>() }));
const 通知崩 = vi.hoisted(() => ({ 次: 0 }));
vi.mock("@/lib/enterprise/tri-state-notice", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/tri-state-notice")>();
  return {
    ...m,
    已回公海通知: async (...a: Parameters<typeof m.已回公海通知>) => {
      if (通知崩.次 > 0) {
        通知崩.次--;
        throw new Error("模拟：补发发通知失败");
      }
      return m.已回公海通知(...a);
    },
  };
});
vi.mock("@/lib/enterprise/pool-link", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/pool-link")>();
  return {
    ...m,
    客户名下在推项目进公海: async (tx: unknown, 们: { id: string }[], ...rest: unknown[]) => {
      if (们.some((c) => 坏.ids.has(c.id))) throw new Error("模拟：写项目失败");
      const 一 = 们.find((c) => 坏.一次.has(c.id));
      if (一) {
        坏.一次.delete(一.id);
        throw new Error("模拟：库忙一次");
      }
      return (m.客户名下在推项目进公海 as (...a: unknown[]) => Promise<unknown>)(tx, 们, ...rest);
    },
  };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 盯夜扫任务, 重置夜扫连败 } from "@/lib/telemetry/job-error";
import { 三态夜扫, 三态扫过键, 夜扫回海批 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, getSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";

const 记 = vi.hoisted(() => ({ 行: [] as Record<string, unknown>[] }));
vi.mock("@/lib/telemetry/store", async (原) => ({ ...(await 原<object>()), 遥测开着: () => true, 写一条: (x: Record<string, unknown>) => { 记.行.push(x); return true; } }));
const 起 = "2026-11-01";
const 第 = (n: number) => new Date(`${加天(起, n)}T00:10:00+08:00`);

let 乙: string;
let 客户们: string[];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  坏.ids.clear();
  坏.一次.clear();
  夜扫回海批.重试等待毫秒 = 0;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.spyOn(console, "error").mockImplementation(() => {});
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
  客户们 = [];
  for (let i = 1; i <= 3; i++) {
    客户们.push((await prisma.customer.create({ data: { name: `客户${i}`, phone: `1380000000${i}`, salesOwnerId: 乙, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id);
  }
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true } });
  await 三态夜扫(第(180)); // 都进待回收
  await prisma.entCustomerClock.updateMany({ data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
});
afterEach(() => {
  通知崩.次 = 0;
  夜扫回海批.重试等待毫秒 = 3000;
  夜扫回海批.出错上限 = 50;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const 公海里 = async () => (await prisma.customerPool.findMany({ select: { customerId: true } })).map((x) => x.customerId).sort();

describe("逐位兜错", () => {
  it("3 位到期、中间一位抛错：另两位照收，错误记进操作日志，夜扫算成功不每分钟重算", async () => {
    坏.ids.add(客户们[1]);
    const 明细 = await 三态夜扫(第(211));
    expect(await 公海里()).toEqual([客户们[0], 客户们[2]].sort());
    expect(明细!.进公海.sort()).toEqual([客户们[0], 客户们[2]].sort());
    expect(明细!.出错).toHaveLength(1);
    expect(明细!.出错[0]).toMatchObject({ id: 客户们[1] });
    expect(明细!.出错[0].错).toContain("模拟：写项目失败");
    // 出错那位整笔回滚：还在乙名下、钟没动
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户们[1] } })).salesOwnerId).toBe(乙);
    expect((await prisma.entCustomerClock.findUniqueOrThrow({ where: { customerId: 客户们[1] } })).state).toBe("待回收");
    // 操作日志里有那一位的 id 和错误
    const 日志 = await prisma.auditLog.findMany({ where: { summary: { contains: "自动进客户公海时出错" } } });
    expect(日志).toHaveLength(1);
    expect(日志[0].detail).toContain(客户们[1]);
    expect(日志[0].detail).toContain("模拟：写项目失败");
    // 夜扫整段成功：记号写了，同一天再扫直接不跑（不会每分钟整套重来）
    expect(String(await getSetting<string>(三态扫过键))).toContain(加天(起, 211));
    const 再 = await 三态夜扫(第(211));
    expect(再).toMatchObject({ 进公海: [], 出错: [] });
    expect(await prisma.auditLog.count({ where: { summary: { contains: "自动进客户公海时出错" } } })).toBe(1);
  });

  it("下一晚再扫：已收的不重复收，出错那位照样只跳过；修好了就收上", async () => {
    坏.ids.add(客户们[1]);
    await 三态夜扫(第(211));
    const 池行 = await prisma.customerPool.findMany({ select: { customerId: true, at: true } });
    const 次晚 = await 三态夜扫(第(212));
    expect(次晚!.进公海).toEqual([]);
    expect(次晚!.出错.map((x) => x.id)).toEqual([客户们[1]]);
    expect(await prisma.customerPool.findMany({ select: { customerId: true, at: true } })).toEqual(池行);
    expect(await prisma.entCustomerStateLog.count({ where: { toState: "公海", customerId: { in: [客户们[0], 客户们[2]] } } })).toBe(2);
    坏.ids.clear();
    const 三晚 = await 三态夜扫(第(213));
    expect(三晚!.进公海).toEqual([客户们[1]]);
    expect(await 公海里()).toEqual([...客户们].sort());
  });
});

describe("补发出错、第二轮重试、出错过多", () => {
  it("补发已回公海提醒抛错：记一笔后当晚照收", async () => {
    // 造一位「前一晚自动进了公海、还没发过已回公海」的客户，让补发走到发通知这一步，并让它抛错
    const 补 = (await prisma.customer.create({ data: { name: "补发客户", phone: "13900000001", salesOwnerId: 乙, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id;
    await prisma.entCustomerStateLog.create({ data: { customerId: 补, fromState: "待回收", toState: "公海", via: "自动", reason: "自动进客户公海：模拟", at: 第(210) } });
    await prisma.customerOwnerLog.create({ data: { customerId: 补, userId: 乙, kind: "pool-release", fromOwnerId: 乙, at: 第(210) } });
    通知崩.次 = 1;
    const 明细 = await 三态夜扫(第(211));
    expect(通知崩.次).toBe(0);
    expect(明细!.进公海).toHaveLength(3);
    expect(await 公海里()).toEqual([...客户们].sort());
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("补发已回公海提醒出错"), expect.any(Error));
  });

  it("第一次抛错、第二轮成功的那位当晚收进，有通知，不算出错", async () => {
    坏.一次.add(客户们[1]);
    const 明细 = await 三态夜扫(第(211));
    expect(明细!.出错).toEqual([]);
    expect(明细!.进公海.sort()).toEqual([...客户们].sort());
    expect(await 公海里()).toEqual([...客户们].sort());
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 乙, dedupeKey: { startsWith: "tri-pooled:" } } });
    expect(通知).toHaveLength(1);
    expect(通知[0].title).toContain("今天 3 位客户");
    expect(await prisma.auditLog.count({ where: { summary: { contains: "自动进客户公海时出错" } } })).toBe(0);
  });

  it("出错超过上限：不写「当天已扫」记号，下一分钟重来；修好后收上", async () => {
    夜扫回海批.出错上限 = 1;
    坏.ids.add(客户们[0]);
    坏.ids.add(客户们[1]);
    const 明细 = await 三态夜扫(第(211));
    expect(明细!.出错).toHaveLength(2);
    expect(String((await getSetting<string>(三态扫过键)) ?? "")).not.toContain(加天(起, 211));
    坏.ids.clear();
    const 再 = await 三态夜扫(第(211));
    expect(再!.进公海.sort()).toEqual([客户们[0], 客户们[1]].sort());
    expect(String(await getSetting<string>(三态扫过键))).toContain(加天(起, 211));
  });

  it("出错持续：前 3 次不写记号、不写明细日志，第 4 次照写记号并留「出错过多已放弃」+ 明细", async () => {
    夜扫回海批.出错上限 = 1;
    坏.ids.add(客户们[0]);
    坏.ids.add(客户们[1]);
    const 已扫 = async () => String((await getSetting<string>(三态扫过键)) ?? "").includes(加天(起, 211));
    for (let i = 1; i <= 3; i++) {
      await 三态夜扫(第(211));
      expect(await 已扫()).toBe(false);
    }
    expect(await prisma.auditLog.count({ where: { summary: { contains: "自动进客户公海时出错" } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "已放弃" } } })).toBe(0);
    await 三态夜扫(第(211));
    expect(await 已扫()).toBe(true);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "自动进客户公海时出错" } } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "出错过多" } } })).toBe(1);
    // 次日计数重来
    坏.ids.clear();
    await 三态夜扫(第(212));
    expect(String(await getSetting<string>(三态扫过键))).toContain(加天(起, 212));
  });

  it("出错过多：重来 3 次和最后放弃都记出错；放弃后「今天已扫过」记没跑、不清连败；次日真跑成才写跑成（T-0989）", async () => {
    夜扫回海批.出错上限 = 1;
    坏.ids.add(客户们[0]);
    坏.ids.add(客户们[1]);
    重置夜扫连败();
    记.行 = [];
    const 跑 = (n: number) => 盯夜扫任务("客户三态", () => 三态夜扫(第(n)));
    const 种 = () => 记.行.filter((x) => x.route === "夜扫/客户三态").map((x) => (x.type === "夜扫任务出错" ? x.n : "跑成"));
    for (let i = 1; i <= 4; i++) await 跑(211);
    expect(种()).toEqual([1, 2, 3, 4]);
    await 跑(211); // 已放弃、写了记号：今天已扫过
    expect(种()).toEqual([1, 2, 3, 4]);
    坏.ids.clear();
    await 跑(212);
    expect(种()).toEqual([1, 2, 3, 4, "跑成"]);
  });

  it("过了北京 06:00 的那遍：出错过多也照写记号", async () => {
    夜扫回海批.出错上限 = 1;
    坏.ids.add(客户们[0]);
    坏.ids.add(客户们[1]);
    await 三态夜扫(new Date(`${加天(起, 211)}T06:05:00+08:00`));
    expect(String(await getSetting<string>(三态扫过键))).toContain(加天(起, 211));
  });
});
