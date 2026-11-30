import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import * as 读通道模块 from "@/lib/read-pool";
import { 该分析链表吗, 链表统计保鲜, 夜里分析链表, 忘掉链表分析记号 } from "@/lib/enterprise/reply-overdue-stats";

describe("该分析链表吗", () => {
  it("没分析过：启动那次一定跑", () => expect(该分析链表吗(0, null)).toBe(true));
  it("<500 行不跑（哪怕翻倍）", () => {
    expect(该分析链表吗(499, 100)).toBe(false);
    expect(该分析链表吗(10, 1)).toBe(false);
  });
  it("≥500 且到 2 倍才跑", () => {
    expect(该分析链表吗(999, 500)).toBe(false);
    expect(该分析链表吗(1000, 500)).toBe(true);
    expect(该分析链表吗(500, 0)).toBe(true);
    expect(该分析链表吗(500, 1)).toBe(true);
  });
});

describe("保鲜 / 夜里分析（真库）", () => {
  beforeEach(async () => { await resetDb(); 忘掉链表分析记号(); });
  afterAll(async () => { await prisma.$disconnect(); });
  it("分析成功后换只读通道（旧的延后断开）；没分析成就不换", async () => {
    const 换 = vi.spyOn(读通道模块, "换读通道").mockImplementation(() => {});
    expect(await 链表统计保鲜()).toBe(true);
    expect(换).toHaveBeenCalledTimes(1);
    expect(await 链表统计保鲜()).toBe(false);
    expect(换).toHaveBeenCalledTimes(1);
    换.mockRestore();
  });
  it("第一次跑、行数没涨不再跑；夜里一天一次", async () => {
    expect(await 链表统计保鲜()).toBe(true);
    expect(await 链表统计保鲜()).toBe(false);
    const 统计 = await prisma.$queryRawUnsafe<{ tbl: string }[]>(`SELECT tbl FROM sqlite_stat1 WHERE tbl = 'EntReplyOverdue'`);
    expect(Array.isArray(统计)).toBe(true);
    const 日 = new Date("2026-12-01T00:10:00+08:00");
    expect(await 夜里分析链表(日)).toBe(true);
    expect(await 夜里分析链表(日)).toBe(false);
    expect(await 夜里分析链表(new Date("2026-12-02T00:10:00+08:00"))).toBe(true);
  });
});
