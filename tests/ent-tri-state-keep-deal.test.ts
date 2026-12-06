/**
 * E-907 只订单豁免（夜扫落库；E-667 曾把商机也豁免，12-06 Even 定走乙）：名下有订单阶段没结束的项目，客户一律活跃、不进公海；
 * 商机、线索项目的照常计时，到期先即将回收、提醒发完才进公海；商机丢单后钟照旧。
 * 纯判定用例在 ent-tri-state.test.ts（E-907 那两条）。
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

describe("订单在推不回收（E-907 只订单豁免）", () => {
  const 客户 = async (i: number, 负责: string = 人A) => (await prisma.customer.create({ data: { name: `客户${i}`, phone: `1390000000${i}`, salesOwnerId: 负责, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id;
  const 项目 = (客户id: string, phase: string, ownerId: string = 人A, result?: string) =>
    prisma.project.create({ data: { name: `项目${phase}`, customerId: 客户id, ownerId, creatorId: 人A, phase, node: "明确需求", ...(result ? { result } : {}), createdAt: new Date("2026-10-01T10:00:00+08:00"), updatedAt: new Date("2026-10-01T10:00:00+08:00") } });
  const 钟 = (id: string) => prisma.entCustomerClock.findUnique({ where: { customerId: id } });
  /** 让钟走到待回收（第 180 天），再记 3 次提醒发完 */
  const 走到待回收 = async (ids: string[]) => {
    await 扫(180);
    await prisma.entCustomerClock.updateMany({ where: { customerId: { in: ids } }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 200) } });
  };

  it("名下有订单项目的到期客户不收；商机、线索项目的到期照收；订单结束后成交客户按 365 天走、不当场进公海", async () => {
    const [订单客户, 商机客户, 线索客户, 成交客户] = [await 客户(1), await 客户(2), await 客户(3), await 客户(4)];
    await 项目(订单客户, "订单");
    await 项目(商机客户, "商机");
    await 项目(线索客户, "线索");
    const 成交项目 = await 项目(成交客户, "订单");
    await 走到待回收([订单客户, 商机客户, 线索客户, 成交客户]);
    await 扫(212);
    expect(await 在公海([订单客户])).toBe(0);
    expect(await 在公海([商机客户])).toBe(1); // E-907：商机不再豁免
    expect(await 在公海([线索客户])).toBe(1);
    expect(await 在公海([成交客户])).toBe(0); // 订单还在推
    await prisma.project.update({ where: { id: 成交项目.id }, data: { result: "成交" } });
    await 扫(213);
    expect((await 钟(订单客户))!.state).toBe("活跃");
    // 订单结束 = 成交成立：成交客户的活跃段 365 天不变（E-907 不动成交 365），不当场待回收 / 进公海
    expect((await 钟(成交客户))!.state).toBe("活跃");
    expect(await 在公海([成交客户])).toBe(0);
    expect(await 在公海([订单客户])).toBe(0);
  });

  it("同事负责的订单项目也算在跟：到期客户活跃、不进公海；同事负责的商机项目不豁免", async () => {
    const [c, d] = [await 客户(5), await 客户(6)];
    await 项目(c, "订单", 人B);
    await 项目(d, "商机", 人B);
    await 走到待回收([c, d]);
    await 扫(212);
    expect(await 在公海([c])).toBe(0);
    expect((await 钟(c))!.state).toBe("活跃");
    const 钟d = (await 钟(d))!;
    expect(钟d.state).not.toBe("活跃");
    expect(钟d.state).toBe("待回收");
    expect(钟d.blocked).toBe(true);
    expect(await 在公海([d])).toBe(0); // 商机照常计时（同事负责的会被挡在待回收，等总管理裁决，不一定进公海）
  });
  it("订单结束（改节点写留痕）：结束当天算推进、钟归零回活跃，成交客户按 365 天活跃段走，之后照沉睡 → 即将回收 → 提醒发完才进公海", async () => {
    const c = await 客户(5);
    const p = await 项目(c, "订单");
    await 扫(180);
    await 扫(212);
    expect((await 钟(c))!.state).toBe("活跃");
    await prisma.project.update({ where: { id: p.id }, data: { result: "成交" } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 人A, at: 第(213), fromPhase: "订单", fromNode: "明确需求", toPhase: "订单", toNode: "明确需求", toResult: "成交", kind: "node" } });
    await 扫(213);
    expect((await 钟(c))!.state).toBe("活跃"); // 订单结束日钟归零，不是当场待回收 / 进公海
    await 扫(213 + 300);
    expect((await 钟(c))!.state).toBe("活跃"); // 成交客户活跃段 365 天
    await 扫(213 + 365);
    expect((await 钟(c))!.state).toBe("沉睡");
    await 扫(213 + 455);
    expect((await 钟(c))!.state).toBe("待回收");
    expect(await 在公海([c])).toBe(0);
    await prisma.entCustomerClock.updateMany({ where: { customerId: c }, data: { noticeCount: 3, lastNoticeDay: 加天(起, 213 + 470) } });
    await 扫(213 + 485);
    expect(await 在公海([c])).toBe(1);
  });
});
