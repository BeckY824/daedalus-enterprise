/**
 * 1213A 审后修：花钱前的两道闸（lib/enterprise/ai-card-gate.ts）——在途去重（人 + 项目 + 种）、每人每日合计 20 次（北京自然日）。
 * 真库（拷出来的一份）、真事务；时钟全部注入，不依赖真实今天。数据全是编造的。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-aicard-gate-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: raw, defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 占在途, 放在途, 占今日次数, 过花钱闸, 在途最长毫秒 } from "@/lib/enterprise/ai-card-gate";
import { 每人每日次数, 次数用完话, 在生成中话 } from "@/lib/ai-card-entry";

/** 固定时钟：整天数毫秒 + 北京 12:00（UTC 04:00），不写日历日期；换日只加整天 */
const 日 = 86400e3;
const 某日中午 = new Date(20000 * 日 + 4 * 3600e3);
const 加 = (d: Date, ms: number) => new Date(d.getTime() + ms);

beforeAll(() => { /* 库里 Setting 表随 test.db 已建 */ });
afterAll(async () => { await raw.$disconnect(); });
beforeEach(async () => { await raw.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } }); });

describe("在途去重（人 + 项目 + 种）", () => {
  it("同一人同项目同种：第二个直接拒「正在生成中」；放掉后可再来", async () => {
    const a = await 占在途("u1", "速览", "p1", 某日中午);
    expect(a.ok).toBe(true);
    const b = await 占在途("u1", "速览", "p1", 加(某日中午, 1000));
    expect(b).toEqual({ ok: false, error: 在生成中话.速览 });
    if (a.ok) await 放在途("u1", "速览", "p1", a.令牌);
    expect((await 占在途("u1", "速览", "p1", 加(某日中午, 2000))).ok).toBe(true);
  });
  it("换人 / 换项目 / 换种互不挡", async () => {
    expect((await 占在途("u1", "速览", "p1", 某日中午)).ok).toBe(true);
    expect((await 占在途("u2", "速览", "p1", 某日中午)).ok).toBe(true);
    expect((await 占在途("u1", "速览", "p2", 某日中午)).ok).toBe(true);
    expect((await 占在途("u1", "复盘", "p1", 某日中午)).ok).toBe(true);
  });
  it("双标签页同时点：并发 5 个只有 1 个放行", async () => {
    const 们 = await Promise.all([1, 2, 3, 4, 5].map(() => 过花钱闸("u3", "复盘", "p9", 某日中午)));
    expect(们.filter((x) => x.ok).length).toBe(1);
    for (const x of 们) if (!x.ok) expect(x.error).toBe(在生成中话.复盘);
  });
  it("时刻差的绝对值不到 180 秒一律算在途：时刻更早的一笔也不能接手（双标签同点）", async () => {
    const 先 = await 占在途("u1", "速览", "p1", 加(某日中午, 5000));
    expect(先.ok).toBe(true);
    // 后到的一笔时钟比先到的还早（多进程时钟差 / 双标签）：之前「起 >= 旧起」判不过，会接手、调两次模型
    const 早 = await 占在途("u1", "速览", "p1", 某日中午);
    expect(早.ok).toBe(false);
    if (!早.ok) expect(早.error).toBe(在生成中话.速览);
    // 差超过 在途最长毫秒 才可接手（早的一边也一样）
    expect((await 占在途("u1", "速览", "p1", 加(某日中午, 5000 - 在途最长毫秒 - 1))).ok).toBe(true);
  });
  it("崩掉留下的占位超过最长等待就可被接手；原主晚到的放掉不误删新主人", async () => {
    const 旧 = await 占在途("u1", "速览", "p1", 某日中午);
    const 新 = await 占在途("u1", "速览", "p1", 加(某日中午, 在途最长毫秒 + 1));
    expect(新.ok).toBe(true);
    if (旧.ok) await 放在途("u1", "速览", "p1", 旧.令牌);
    expect((await 占在途("u1", "速览", "p1", 加(某日中午, 在途最长毫秒 + 2))).ok).toBe(false);
  });
});

describe("每人每日次数（两个动作合计，北京自然日）", () => {
  it("合计 20 次后拒「今天的次数用完了，明天再试」，不加数", async () => {
    for (let i = 0; i < 每人每日次数; i++) expect((await 占今日次数("u4", 某日中午)).ok).toBe(true);
    expect(await 占今日次数("u4", 某日中午)).toEqual({ ok: false, error: 次数用完话 });
    expect(await 占今日次数("u4", 某日中午)).toEqual({ ok: false, error: 次数用完话 });
  });
  it("复盘和速览共用一个数；别的人不受影响", async () => {
    for (let i = 0; i < 10; i++) {
      const a = await 过花钱闸("u5", "复盘", `r${i}`, 某日中午); expect(a.ok).toBe(true); if (a.ok) await a.放();
      const b = await 过花钱闸("u5", "速览", `s${i}`, 某日中午); expect(b.ok).toBe(true); if (b.ok) await b.放();
    }
    const 满 = await 过花钱闸("u5", "复盘", "r-new", 某日中午);
    expect(满).toEqual({ ok: false, error: 次数用完话 });
    expect((await 过花钱闸("u6", "复盘", "r-new", 某日中午)).ok).toBe(true);
  });
  it("北京日界：北京 23:59 与次日 00:01 是两天；换日重新计", async () => {
    const 北京零点 = new Date(20000 * 日 - 8 * 3600e3 + 日); // 某日之后的北京 00:00（UTC 前一日 16:00）
    const 前 = 加(北京零点, -60e3), 后 = 加(北京零点, 60e3);
    for (let i = 0; i < 每人每日次数; i++) await 占今日次数("u7", 前);
    expect((await 占今日次数("u7", 前)).ok).toBe(false);
    expect((await 占今日次数("u7", 后)).ok).toBe(true);
  });
  it("被次数闸拒时把刚占的在途放掉（不留着挡后面）", async () => {
    for (let i = 0; i < 每人每日次数; i++) await 占今日次数("u8", 某日中午);
    expect((await 过花钱闸("u8", "速览", "p1", 某日中午)).ok).toBe(false);
    expect((await 占在途("u8", "速览", "p1", 加(某日中午, 1000))).ok).toBe(true);
  });
});
