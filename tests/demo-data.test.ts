/**
 * 「灌一套演示数据」的护栏。
 *
 * 这个功能往人真实的库里写东西，所以它的边界比功能本身重要：
 *   - 托管版不给（多租户，重置走 seed-shared.ts）
 *   - **桌面端不给**（2026-09-18）。一个人自己的库，装完就该录自己的第一位客户
 *   - 但桌面端上**已经灌过**的老库还得留着「清除」那条路，否则灌进去的假数据删不掉
 *   - **企业版不给**（2026-10-25 总控定）。客户的正式库，管理员也不给灌，接口直接拒绝（status 403）
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 查演示数据状态, 灌一套演示数据, 清除演示数据 } from "@/app/(app)/demo-data";

const 原值 = process.env.DESKTOP_LOCAL;

beforeEach(async () => {
  await resetDb();
  const jia = await prisma.user.create({ data: { email: "jia", name: "甲", title: "销售", role: "ADMIN", password: "x" } });
  mocks.user = { id: jia.id, name: "甲", email: "jia", role: "ADMIN", title: "管理员", avatar: null };
  // 11-01 权限只认业务角色：企业版里灌 / 清演示数据要总管理，账号 ADMIN 不再放行；别的版本不看这行
  await prisma.entMember.create({ data: { userId: jia.id, bizRole: "director" } });
  delete process.env.DESKTOP_LOCAL;
});
afterEach(() => { vi.unstubAllEnvs(); });

afterAll(async () => {
  if (原值 === undefined) delete process.env.DESKTOP_LOCAL;
  else process.env.DESKTOP_LOCAL = 原值;
  await prisma.$disconnect();
});

describe("网页版（自部署）", () => {
  it("空库、管理员：能灌", async () => {
    const s = await 查演示数据状态();
    expect(s.可用).toBe(true);
    expect(s.可灌).toBe(true);
    expect(s.空库).toBe(true);
    expect((await 灌一套演示数据()).ok).toBe(true);
    expect(await prisma.customer.count()).toBeGreaterThan(0);
  });

  it("灌进去的客户没有同名的（J-243：演示数据里出过两个同名学员，AI 问「X 怎么样」只能答「有两位」）", async () => {
    expect((await 灌一套演示数据()).ok).toBe(true);
    const 名字 = (await prisma.customer.findMany({ select: { name: true } })).map((c) => c.name);
    const 重名 = 名字.filter((n, i) => 名字.indexOf(n) !== i);
    expect(重名, `重名的：${[...new Set(重名)].join("、")}`).toEqual([]);
  });
});

// 原来「桌面端」那两条（DESKTOP_LOCAL=1 不给灌）随 demo-data.ts 的本地模式分支在死代码第三批删了
describe("不给灌的部署（企业版）", () => {
  it("之前灌过的库，「清除」这条路还在", async () => {
    // 开关打开前灌过的那一套
    expect((await 灌一套演示数据()).ok).toBe(true);
    vi.stubEnv("CRM_ENTERPRISE", "1");

    const s = await 查演示数据状态();
    expect(s.可灌).toBe(false);
    expect(s.已灌).toBe(true);
    expect(s.可用).toBe(true); // 清除按这一条显示

    expect((await 清除演示数据()).ok).toBe(true);
    expect(await prisma.customer.count()).toBe(0);
  });
});

describe("企业版（CRM_ENTERPRISE=1，2026-10-25）：只走真实导入", () => {
  it("空库、管理员：可灌 = false；绕过界面直接调也拒绝（status 403），库里一条都没写", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const s = await 查演示数据状态();
    expect(s.可灌).toBe(false);
    expect(s.空库).toBe(true);
    expect(s.有权限).toBe(true);
    const r = await 灌一套演示数据();
    expect(r).toMatchObject({ ok: false, status: 403 });
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.user.count({ where: { email: { endsWith: "@qiming.local" } } })).toBe(0);
    expect(await prisma.setting.count({ where: { key: "demoDataSeededAt" } })).toBe(0);
  });

  it("开关关（CRM_ENTERPRISE 不设或不是 1）：和原来一样能灌", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect((await 查演示数据状态()).可灌).toBe(true);
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect((await 查演示数据状态()).可灌).toBe(true);
    const r = await 灌一套演示数据();
    expect(r.ok).toBe(true);
    expect(r).not.toHaveProperty("status");
    expect(await prisma.customer.count()).toBeGreaterThan(0);
  });
});

describe("清除演示数据（排查 D7）", () => {
  it("导入记录一起清；清除这件事本身留一笔", async () => {
    expect((await 灌一套演示数据()).ok).toBe(true);
    await prisma.importBatch.create({ data: { userId: mocks.user.id, userName: "甲", fileName: "老表.xlsx" } });

    expect((await 清除演示数据()).ok).toBe(true);
    expect(await prisma.importBatch.count()).toBe(0);
    const 痕 = await prisma.auditLog.findMany();
    expect(痕).toHaveLength(1);
    expect(痕[0].summary).toContain("清除演示数据");
  });

  it("演示同事的界面偏好跟着清，真实账号的留着（T-0289）", async () => {
    expect((await 灌一套演示数据()).ok).toBe(true);
    const 同事 = await prisma.user.findFirstOrThrow({ where: { email: { endsWith: "@qiming.local" } } });
    await prisma.userPref.createMany({ data: [同事.id, mocks.user.id].map((userId) => ({ userId, key: "cols:customers", value: "null" })) });
    expect((await 清除演示数据()).ok).toBe(true);
    expect((await prisma.userPref.findMany()).map((r) => r.userId)).toEqual([mocks.user.id]);
  });
});
