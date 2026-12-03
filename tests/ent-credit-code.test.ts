/**
 * P2-L1 阶段 3：充值码（兑换 + 签发脚本）。码、用户 id 都是编造的。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 兑换充值码, 码哈希, 余额, 对账 } from "@/lib/enterprise/credit";
// @ts-expect-error 纯 JS 脚本
import { 签发, 码哈希 as 脚本码哈希, 生成码 } from "../scripts/credit-code-issue.mjs";

const 日 = 86400_000;
async function 造码(码: string, 选项: { 点数?: number; 状态?: string; 过期于?: number } = {}) {
  return prisma.entCreditCode.create({ data: { codeHash: 码哈希(码), points: 选项.点数 ?? 100, status: 选项.状态 ?? "未用", expiresAt: new Date(选项.过期于 ?? Date.now() + 日) } });
}

beforeEach(async () => {
  await resetDb();
});
afterEach(async () => {
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

describe("兑换充值码", () => {
  it("成功：入账来源「充值码」、码变已用并记使用人和时刻", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD", { 点数: 250 });
    const r = await 兑换充值码("AAAA-BBBB-CCCC-DDDD", "u1");
    expect(r).toEqual({ 状态: "已兑换", 点数: 250, 余额: 250 });
    expect(await 余额()).toBe(250);
    const g = await prisma.entCreditGrant.findFirstOrThrow();
    expect(g).toMatchObject({ source: "充值码", points: 250, operatorId: "u1" });
    const c = await prisma.entCreditCode.findFirstOrThrow();
    expect(c).toMatchObject({ status: "已用", usedBy: "u1" });
    expect(c.usedAt).toBeInstanceOf(Date);
  });

  it("大小写、横线、空格不影响匹配", async () => {
    await 造码("AAAABBBBCCCCDDDD");
    expect((await 兑换充值码(" aaaa bbbb-cccc-dddd ", "u1")).状态).toBe("已兑换");
  });

  it("码不存在 / 空串：返回码不存在，不入账", async () => {
    expect(await 兑换充值码("ZZZZ-ZZZZ-ZZZZ-ZZZZ", "u1")).toEqual({ 状态: "码不存在" });
    expect(await 兑换充值码("", "u1")).toEqual({ 状态: "码不存在" });
    expect(await prisma.entCreditGrant.count()).toBe(0);
  });

  it("同一个码第二次兑换：已用，不再入账", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD");
    await 兑换充值码("AAAA-BBBB-CCCC-DDDD", "u1");
    expect(await 兑换充值码("AAAA-BBBB-CCCC-DDDD", "u2")).toEqual({ 状态: "已用" });
    expect(await 余额()).toBe(100);
    expect(await prisma.entCreditGrant.count()).toBe(1);
  });

  it("过期的码失败：已过期，码仍是未用，不入账", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD", { 过期于: Date.now() - 1000 });
    expect(await 兑换充值码("AAAA-BBBB-CCCC-DDDD", "u1")).toEqual({ 状态: "已过期" });
    expect((await prisma.entCreditCode.findFirstOrThrow()).status).toBe("未用");
    expect(await prisma.entCreditGrant.count()).toBe(0);
  });

  it("作废的码失败：已作废（过期了也报已作废）", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD", { 状态: "作废" });
    await 造码("EEEE-FFFF-GGGG-HHHH", { 状态: "作废", 过期于: Date.now() - 1000 });
    expect(await 兑换充值码("AAAA-BBBB-CCCC-DDDD", "u1")).toEqual({ 状态: "已作废" });
    expect(await 兑换充值码("EEEE-FFFF-GGGG-HHHH", "u1")).toEqual({ 状态: "已作废" });
    expect(await 余额()).toBe(0);
  });

  it("并发 8 个人兑换同一个码：只成功 1 次，余额只加一次", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD", { 点数: 100 });
    const 结果 = await Promise.all(Array.from({ length: 8 }, (_, i) => 兑换充值码("AAAA-BBBB-CCCC-DDDD", `u${i}`)));
    expect(结果.filter((r) => r.状态 === "已兑换")).toHaveLength(1);
    expect(结果.filter((r) => r.状态 === "已用")).toHaveLength(7);
    expect(await 余额()).toBe(100);
    expect(await prisma.entCreditGrant.count()).toBe(1);
  });

  it("入账失败时码状态一起回滚（点数超单笔上限：码仍是未用）", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD", { 点数: 2_000_000 });
    await expect(兑换充值码("AAAA-BBBB-CCCC-DDDD", "u1")).rejects.toThrow();
    expect((await prisma.entCreditCode.findFirstOrThrow()).status).toBe("未用");
    expect(await prisma.entCreditGrant.count()).toBe(0);
  });

  it("库里只有哈希，没有明文", async () => {
    await 造码("AAAA-BBBB-CCCC-DDDD");
    const c = await prisma.entCreditCode.findFirstOrThrow();
    expect(JSON.stringify(c)).not.toContain("AAAA");
    expect(c.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("签发脚本", () => {
  it("脚本和程序里的哈希写法一致", () => {
    for (const 码 of ["AAAA-BBBB-CCCC-DDDD", " ab cd-ef ", 生成码()]) expect(脚本码哈希(码)).toBe(码哈希(码));
  });

  it("生成的码是 4-4-4-4、不含易混字符", () => {
    for (let i = 0; i < 50; i++) expect(生成码()).toMatch(/^[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){3}$/);
  });

  it("签发后库里只有哈希，签出来的码能兑换、过期时间对", async () => {
    const dbFile = path.resolve(__dirname, "../prisma/test.db");
    const r = 签发({ db: dbFile, points: 300, days: 10, count: 3 });
    expect(r.码们).toHaveLength(3);
    expect(new Set(r.码们).size).toBe(3);
    const 行 = await prisma.entCreditCode.findMany();
    expect(行).toHaveLength(3);
    for (const x of 行) {
      expect(x).toMatchObject({ points: 300, status: "未用" });
      expect(Math.abs(x.expiresAt.getTime() - (Date.now() + 10 * 日))).toBeLessThan(60_000);
      expect(r.码们.some((c: string) => x.codeHash.includes(c.replace(/-/g, "")))).toBe(false);
    }
    expect(await 兑换充值码(r.码们[0], "u1")).toMatchObject({ 状态: "已兑换", 点数: 300 });
  });

  it("命令行：库文件不存在 / 点数不对 退出码 2，不建库", () => {
    const 脚本 = path.resolve(__dirname, "../scripts/credit-code-issue.mjs");
    for (const args of [["--db", "/nonexistent/x.db", "--points", "10", "--days", "1"], ["--db", path.resolve(__dirname, "../prisma/test.db"), "--points", "0", "--days", "1"]]) {
      try {
        execFileSync("node", [脚本, ...args], { stdio: "pipe" });
        throw new Error("应当失败");
      } catch (e) {
        expect((e as { status?: number }).status).toBe(2);
      }
    }
  });
});
