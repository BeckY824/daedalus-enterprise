/**
 * E-906 冷项目起点摊开：客户不在「起算挪天」小表的老项目，到点日按项目 id 稳定散列后推 0–9 天。
 * 时间：基 = 固定 epoch 毫秒常量推出的北京日；不写日历日期，期望值从基推算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 读冷项目, 项目起算偏移天 } from "@/lib/enterprise/tri-state-detail";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 10 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
/** 起算日 = 基前 1 天；老项目建档在起算日之前（没动静） */
const 起算 = -1;

let 人: string, 客户不在表: string, 客户在表: string;
const 造项目 = async (id: string, 客户: string, 建档 = 起算 - 30) =>
  prisma.project.create({ data: { id, name: "线索", customerId: 客户, ownerId: 人, creatorId: 人, createdAt: 过(建档) } });
/** 第 n 天（相对起算日）里算出来 ≥ 档位天数的项目 id */
const 到点们 = async (ids: string[], 起算后第几天: number, 档: number) => {
  const 出 = await 读冷项目(ids, 过(起算 + 起算后第几天));
  return ids.filter((i) => (出[i] ?? -1) >= 档);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  人 = (await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 人, bizRole: "sales", line: "内贸" } });
  客户不在表 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人, createdAt: 过(-60) } })).id;
  客户在表 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 人, createdAt: 过(-60) } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(起算)) }, 三态: { ...默认三态规则, 开: true } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("E-906 冷项目起点摊开", () => {
  it("同一项目偏移稳定、落在 0–9", () => {
    for (const id of ["a", "p-1", "cmabc123xyz"]) {
      expect(项目起算偏移天(id)).toBe(项目起算偏移天(id));
      expect(项目起算偏移天(id)).toBeGreaterThanOrEqual(0);
      expect(项目起算偏移天(id)).toBeLessThanOrEqual(9);
    }
  });

  it("客户不在小表的 200 个老项目：90 天档到点日分散在 10 天、每天都有、没有一天超过三成，到第 9 天全部到点", async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `cold-${i}`);
    for (const id of ids) await 造项目(id, 客户不在表);
    const 前一天 = await 到点们(ids, 90 - 1, 90);
    expect(前一天).toEqual([]); // 偏移只推后：起算日 + 90 天之前没人到点
    let 累计 = 0;
    for (let k = 0; k <= 9; k++) {
      const 到 = (await 到点们(ids, 90 + k, 90)).length;
      const 当天新增 = 到 - 累计;
      累计 = 到;
      expect(当天新增).toBeGreaterThan(0);
      expect(当天新增).toBeLessThanOrEqual(60);
    }
    expect(累计).toBe(200);
  });

  it("每个项目的偏移 = 散列值：第 90 + 偏移天到点、前一天不到；120 / 210 档跟着同一偏移", async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `cold-${i}`);
    for (const id of ids) await 造项目(id, 客户不在表);
    for (const 档 of [90, 120, 210]) {
      for (const id of ids) {
        const 偏 = 项目起算偏移天(id);
        expect(await 到点们([id], 档 + 偏, 档)).toEqual([id]);
        if (偏 > 0 || 档 > 0) expect(await 到点们([id], 档 + 偏 - 1, 档)).toEqual([]);
      }
    }
  });

  it("客户在小表里：项目跟客户偏移、不叠加散列", async () => {
    await prisma.entCustomerStartShift.create({ data: { customerId: 客户在表, days: 3, basis: "t" } });
    const ids = Array.from({ length: 20 }, (_, i) => `shift-${i}`);
    for (const id of ids) await 造项目(id, 客户在表);
    expect(await 到点们(ids, 90 + 2, 90)).toEqual([]);
    expect((await 到点们(ids, 90 + 3, 90)).length).toBe(20);
  });

  it("客户在小表里但挪 0 天：不算没记录，也不套散列", async () => {
    await prisma.entCustomerStartShift.create({ data: { customerId: 客户在表, days: 0, basis: "t" } });
    const ids = Array.from({ length: 20 }, (_, i) => `zero-${i}`);
    for (const id of ids) await 造项目(id, 客户在表);
    expect((await 到点们(ids, 90, 90)).length).toBe(20);
  });

  it("起算后有动静的项目不偏移：建档在起算日之后，满 90 天当天就到点", async () => {
    const ids = Array.from({ length: 20 }, (_, i) => `new-${i}`);
    for (const id of ids) await 造项目(id, 客户不在表, 起算 + 1);
    // 建档日 = 起算后第 1 天；第 1 + 90 天满 90
    expect((await 到点们(ids, 1 + 90, 90)).length).toBe(20);
    expect(await 到点们(ids, 1 + 89, 90)).toEqual([]);
  });
});
