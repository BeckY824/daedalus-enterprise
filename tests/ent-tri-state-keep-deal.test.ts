/**
 * E-667 在跟项目不回收（夜扫落库）：名下有商机阶段及以后（商机、订单）没结束的项目，客户一律活跃、不进公海；
 * 只有线索项目的照收；商机项目丢单后回到正常回收流程（先即将回收、提醒发完才进公海）。
 * 纯判定用例在 ent-tri-state.test.ts（E-667 那条）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";

const 起 = "2026-11-01";
const 第 = (n: number) => new Date(`${加天(起, n)}T00:10:00+08:00`);
const 开三态 = (): 组织规则 => ({ ...默认组织规则, 三态: { ...默认三态规则, 开: true } });

let 人A: string;
let 人B: string;
const 在公海 = async (ids: string[]) => (await prisma.customerPool.findMany({ where: { customerId: { in: ids } }, select: { customerId: true } })).length;
const 扫 = async (n: number) => {
  invalidateSettingsCache();
  await prisma.setting.deleteMany({ where: { key: { contains: "三态扫过" } } });
  return 三态夜扫(第(n));
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人A = (await prisma.user.create({ data: { email: "uA", name: "人A", title: "", role: "SALES", password: "x" } })).id;
  人B = (await prisma.user.create({ data: { email: "uB", name: "人B", title: "", role: "SALES", password: "x" } })).id;
  for (const id of [人A, 人B]) await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 开三态());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("在跟项目不回收（E-667）", () => {
  const 客户 = async (i: number, 负责: string = 人A) => (await prisma.customer.create({ data: { name: `客户${i}`, phone: `1390000000${i}`, salesOwnerId: 负责, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id;
  const 项目 = (客户id: string, phase: string, ownerId: string = 人A, result?: string) =>
    prisma.project.create({ data: { name: `项目${phase}`, customerId: 客户id, ownerId, creatorId: 人A, phase, node: "明确需求", ...(result ? { result } : {}), createdAt: new Date("2026-10-01T10:00:00+08:00"), updatedAt: new Date("2026-10-01T10:00:00+08:00") } });
  const 钟 = (id: string) => prisma.entCustomerClock.findUnique({ where: { customerId: id } });
  /** 让钟走到待回收（第 180 天），再记 3 次提醒发完 */
  const 走到待回收 = async (ids: string[]) => {
    await 扫(180);
    await prisma.entCustomerClock.updateMany({ where: { customerId: { in: ids } }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
  };

  it("名下有商机项目的到期客户不收；只有线索项目的照收；商机项目丢单后回到正常流程", async () => {
    const [商机客户, 线索客户, 丢单客户] = [await 客户(1), await 客户(2), await 客户(3)];
    await 项目(商机客户, "商机");
    await 项目(线索客户, "线索");
    const 丢 = await 项目(丢单客户, "商机");
    await 走到待回收([商机客户, 线索客户, 丢单客户]);
    await 扫(212);
    expect(await 在公海([商机客户])).toBe(0);
    expect(await 在公海([线索客户])).toBe(1);
    expect(await 在公海([丢单客户])).toBe(0); // 商机还在推
    await prisma.project.update({ where: { id: 丢.id }, data: { result: "丢单" } });
    await 扫(213);
    expect((await 钟(商机客户))!.state).toBe("活跃");
    // 丢单后不再受保护：钟照实际沉默天数算，先是即将回收（重新发提醒），提醒发完才收
    expect((await 钟(丢单客户))!.state).toBe("待回收");
    await prisma.entCustomerClock.updateMany({ where: { customerId: 丢单客户 }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
    await 扫(214);
    expect(await 在公海([丢单客户])).toBe(1);
    expect(await 在公海([商机客户])).toBe(0);
  });

  it("同事负责的商机项目也算在跟：到期客户活跃、不进公海", async () => {
    const c = await 客户(4);
    await 项目(c, "商机", 人B);
    await 走到待回收([c]);
    await 扫(212);
    expect(await 在公海([c])).toBe(0);
    expect((await 钟(c))!.state).toBe("活跃");
  });
  it("真实丢单（改节点写留痕）：丢单当天算推进、钟归零回活跃，之后照沉睡 → 即将回收 → 提醒发完才进公海", async () => {
    const c = await 客户(5);
    const p = await 项目(c, "商机");
    await 扫(180);
    await 扫(212);
    expect((await 钟(c))!.state).toBe("活跃");
    await prisma.project.update({ where: { id: p.id }, data: { result: "丢单" } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 人A, at: 第(213), fromPhase: "商机", fromNode: "明确需求", toPhase: "商机", toNode: "明确需求", toResult: "丢单", kind: "node" } });
    await 扫(213);
    expect((await 钟(c))!.state).toBe("活跃"); // 丢单日钟归零，不是当场待回收 / 进公海
    await 扫(213 + 90);
    expect((await 钟(c))!.state).toBe("沉睡");
    await 扫(213 + 180);
    expect((await 钟(c))!.state).toBe("待回收");
    expect(await 在公海([c])).toBe(0);
    await prisma.entCustomerClock.updateMany({ where: { customerId: c }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 213 + 200) } });
    await 扫(213 + 215);
    expect(await 在公海([c])).toBe(1);
  });
});
