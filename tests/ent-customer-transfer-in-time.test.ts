/**
 * 客户列表「转入时间」（12-09）：负责人最近一次变成现在这位的时间，来源 CustomerOwnerLog（换负责人的唯一留痕）。
 * 钉的是：
 *   - 取转入时间：toOwnerId = 当前负责人的最新一条；kind=pool-release 的不算（进公海 to 是占位账号）；换走又换回取后一次；没换过退回建档时间；公海里的客户 null
 *   - 转入排序ids：in-desc 最近转入的在最前（新转入能排到最上）、in-asc 反过来，公海里的排最后
 *   - 客户排序：in-asc / in-desc 认成 { 转入 }，别的老排序不变
 * 时刻都按固定基准毫秒加小时造，不依赖今天
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 客户排序, 取转入时间, 转入排序ids } from "@/app/(app)/customers/query";

const 基 = 1e12; // 固定基准毫秒（不是今天），各时刻都按它加小时
const 时 = (h: number) => new Date(基 + h * 3600_000);
let 甲: string, 乙: string, 占位: string;
const 造人 = async (key: string) => (await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } })).id;
const 造客户 = async (name: string, owner: string, 建档h: number) => (await prisma.customer.create({ data: { name, phone: `1390000${String(Math.floor(Math.random() * 9000) + 1000)}`, salesOwnerId: owner, createdAt: 时(建档h) } })).id;
const 记 = (customerId: string, from: string | null, to: string, kind: string, h: number) =>
  prisma.customerOwnerLog.create({ data: { customerId, userId: 甲, fromOwnerId: from, toOwnerId: to, kind, at: 时(h) } });

beforeEach(async () => {
  await resetDb();
  甲 = await 造人("jia"); 乙 = await 造人("yi"); 占位 = await 造人("hold");
});
afterAll(async () => { await prisma.$disconnect(); });

describe("取转入时间", () => {
  it("取当前负责人的最新一次转入；换走又换回取后一次；pool-release 不算；没换过 = 建档时间；公海 = null", async () => {
    const 没换过 = await 造客户("没换过", 甲, 1);
    const 转来的 = await 造客户("转来的", 乙, 2);
    await 记(转来的, 甲, 乙, "assign", 10);
    const 换回 = await 造客户("换回", 甲, 3);
    await 记(换回, 甲, 乙, "assign", 11); await 记(换回, 乙, 甲, "assign", 20);
    const 领取 = await 造客户("领取", 乙, 4);
    await 记(领取, 甲, 占位, "pool-release", 12); await 记(领取, 占位, 乙, "claim", 30);
    const 在公海 = await 造客户("在公海", 占位, 5);
    await 记(在公海, 甲, 占位, "pool-release", 40);
    const 行 = [没换过, 转来的, 换回, 领取, 在公海].map((id, i) => ({ id, salesOwnerId: [甲, 乙, 甲, 乙, 占位][i], createdAt: 时([1, 2, 3, 4, 5][i]), 在公海: id === 在公海 }));
    const m = await 取转入时间(行);
    expect(m.get(没换过)).toEqual(时(1));
    expect(m.get(转来的)).toEqual(时(10));
    expect(m.get(换回)).toEqual(时(20));
    expect(m.get(领取)).toEqual(时(30));
    expect(m.get(在公海)).toBeNull();
  });

  it("只有 pool-release 的占位账号不会被当成转入（客户不在公海标记时也退回建档时间）", async () => {
    const id = await 造客户("占位负责", 占位, 6);
    await 记(id, 甲, 占位, "pool-release", 50);
    const m = await 取转入时间([{ id, salesOwnerId: 占位, createdAt: 时(6) }]);
    expect(m.get(id)).toEqual(时(6));
  });
});

describe("转入排序ids", () => {
  it("in-desc 最近转入的在最前，in-asc 反过来；新转入的能排到最上；公海里的最后", async () => {
    const 老 = await 造客户("老", 甲, 1);
    const 新转入 = await 造客户("新转入", 甲, 0);
    await 记(新转入, 乙, 甲, "assign", 100);
    const 中 = await 造客户("中", 甲, 2);
    await 记(中, 乙, 甲, "claim", 50);
    const 公海 = await 造客户("公海", 占位, 3);
    await prisma.customerPool.create({ data: { customerId: 公海 } });
    const where = {};
    expect(await 转入排序ids(where, "in-desc")).toEqual([新转入, 中, 老, 公海]);
    expect(await 转入排序ids(where, "in-asc")).toEqual([老, 中, 新转入, 公海]);
  });
});

describe("客户排序", () => {
  it("in-asc / in-desc 认成 转入；老的排序不变", () => {
    expect(客户排序("in-desc")).toEqual({ 转入: "in-desc" });
    expect(客户排序("in-asc")).toEqual({ 转入: "in-asc" });
    expect(客户排序("amount-asc")).toEqual({ 金额: "amount-asc" });
    expect(客户排序("created-asc")).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
    expect(客户排序(undefined)).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
  });
});
