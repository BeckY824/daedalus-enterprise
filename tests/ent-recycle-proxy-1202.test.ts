/**
 * E-726（客户 12-02）：客户回收三格 21 / 42 / 1（沉睡第 21 天、即将回收第 42 天、第 43 天 00:05 进公海）。
 *   ① 即将回收提醒在第 42 天北京 08:30 前发出（08:00 起第一个 tick）、只发一次，收件 = 条线总管理 + 负责人 + 直属上级
 *   ② 上级代选「我还在跟」只在第 42 天开放，必须同时填有效沟通记录；不做「点一下就归零」；员工本人现行为不变
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 继续持有 } from "@/lib/enterprise/tri-state-hold";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒, 三态提醒时刻, 三态提醒最晚时刻 } from "@/lib/enterprise/tri-state-notice";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 加天 } from "@/lib/enterprise/tri-state";

const 起 = "2026-11-01";
const 规则: 组织规则 = { ...默认组织规则, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } };
const 钟点 = (n: number, hm: string) => new Date(`${加天(起, n)}T${hm}:00+08:00`);

const 人 = {} as Record<"乙" | "丙" | "甲" | "总内", { id: string; name: string }>;
let 客户: string;
const 收到 = (id: string) => prisma.entNotice.findMany({ where: { userId: id, title: { contains: "客户三态提醒" } } });
const 痕 = () => prisma.entCustomerStateLog.count({ where: { customerId: 客户, via: { not: "自动" } } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "丙", "甲", "总内"] as const) {
    const u = await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } });
    人[k] = { id: u.id, name: u.name };
  }
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙.id, bizRole: "sales", line: "内贸", managerId: 人.甲.id },
      { userId: 人.丙.id, bizRole: "sales", line: "内贸", managerId: 人.甲.id },
      { userId: 人.甲.id, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总内.id, bizRole: "director", line: "内贸" },
    ],
  });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙.id, createdAt: new Date("2026-10-01T10:00:00+08:00") } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 规则);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("① 即将回收提醒第 42 天 08:30 前发出、只发一次", () => {
  it("提醒时刻写死在 08:30 之前", () => {
    expect(三态提醒时刻.时 * 60 + 三态提醒时刻.分).toBeLessThanOrEqual(三态提醒最晚时刻.时 * 60 + 三态提醒最晚时刻.分);
    expect(三态提醒最晚时刻).toEqual({ 时: 8, 分: 30 });
  });

  it("第 42 天 00:05 夜扫进即将回收；07:59 不发，08:00 第一个 tick 就发给条线总管理、负责人、直属上级；08:29 再跑和整天重跑都不重发", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    expect(await 钟上三态提醒(钟点(42, "07:59"))).toBeNull();
    expect(await 收到(人.总内.id)).toHaveLength(0);
    expect(await 钟上三态提醒(钟点(42, "08:00"))).toMatchObject({ 客户: 1 });
    for (const k of ["总内", "乙", "甲"] as const) {
      const n = await 收到(人[k].id);
      expect(n).toHaveLength(1);
      expect(n[0].title).toContain("即将回收");
      expect(n[0].createdAt.getTime()).toBeGreaterThan(0);
    }
    expect(await 收到(人.丙.id)).toHaveLength(0);
    expect(await 钟上三态提醒(钟点(42, "08:29"))).toBeNull();
    await 钟上三态提醒(钟点(42, "20:00"));
    for (const k of ["总内", "乙", "甲"] as const) expect(await 收到(人[k].id)).toHaveLength(1);
  });

  it("第 43 天 00:05 进公海（21 / 42 / 1）", async () => {
    await 三态夜扫(钟点(42, "00:05"));
    await 钟上三态提醒(钟点(42, "08:00"));
    await 三态夜扫(钟点(43, "00:05"));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 }, select: { pool: true } })).pool).not.toBeNull();
  });
});

describe("② 上级代选只在第 42 天、必须同时填有效沟通", () => {
  const 沟通 = "电话确认客户下月要追加采购";

  it("沉睡期、第 41 天不给；第 42 天不填 / 填无效不能提交；填了才算，沟通记成一条、钟归零", async () => {
    await 三态夜扫(钟点(25, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(25, "10:00"), 沟通)).toMatchObject({ ok: false });
    await 三态夜扫(钟点(41, "00:05"));
    expect(await 继续持有(人.甲, 客户, null, 钟点(41, "10:00"), 沟通)).toMatchObject({ ok: false });
    await 三态夜扫(钟点(42, "00:05"));
    for (const 坏 of [undefined, null, "", "  ", "跟进", "收到"]) expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 坏)).toMatchObject({ ok: false });
    expect(await 痕()).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await 继续持有(人.甲, 客户, null, 钟点(42, "10:00"), 沟通)).toMatchObject({ ok: true });
    expect(await prisma.followUp.count({ where: { customerId: 客户, ownerId: 人.甲.id } })).toBe(1);
    // 没有「点一下就归零」：不是靠留痕顺延，靠的是那条有效沟通；第 43 天 00:05 没进公海
    await 三态夜扫(钟点(43, "00:05"));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 }, select: { pool: true } })).pool).toBeNull();
  });

  it("员工本人「我还在跟」现行为不变：沉睡期理由可空、不要沟通记录、顺延 30 天", async () => {
    await 三态夜扫(钟点(21, "00:05"));
    expect(await 继续持有(人.乙, 客户, null, 钟点(21, "10:00"))).toMatchObject({ ok: true });
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(0);
    expect(await prisma.entCustomerStateLog.findFirst({ where: { customerId: 客户, via: "本人" } })).toMatchObject({ holdDays: 30, reason: "我还在跟" });
  });
});
