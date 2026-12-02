/**
 * P2-L1 阶段 2：企业版点数账本骨架（入账 / 冻结 / 结算 / 退回 / 余额）。
 * 用户 id、入口名都是编造的。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 冻结, 结算, 退回, 余额 } from "@/lib/enterprise/credit";

const 记账 = { 点数只记账: true };

beforeEach(async () => {
  await resetDb();
});

describe("入账与余额", () => {
  it("没有账户时余额 0；入账累加，逐笔留行", async () => {
    expect(await 余额()).toBe(0);
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 入账({ 点数: 50, 来源: "充值码", 备注: "码 A", 操作人: "u-admin" });
    expect(r.余额).toBe(150);
    expect(await 余额()).toBe(150);
    expect(await prisma.entCreditGrant.count()).toBe(2);
  });

  it("入账点数必须是正整数", async () => {
    await expect(入账({ 点数: 0, 来源: "调整" })).rejects.toThrow();
    await expect(入账({ 点数: -5, 来源: "调整" })).rejects.toThrow();
    await expect(入账({ 点数: 1.5, 来源: "调整" })).rejects.toThrow();
  });
});

describe("冻结", () => {
  it("余额够就扣，记入口、用户、点数", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30 });
    expect(r).toMatchObject({ 状态: "已冻结", 余额: 70 });
    const h = await prisma.entCreditHold.findFirstOrThrow();
    expect(h).toMatchObject({ entry: "ai-chat", userId: "u1", points: 30, status: "冻结中", ledgerOnly: false });
    expect(await 余额()).toBe(70);
  });

  it("余额不足返回明确状态，不写冻结、不动余额", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    const r = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 11 });
    expect(r).toEqual({ 状态: "余额不足", 需要: 11, 余额: 10 });
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await 余额()).toBe(10);
  });

  it("从没入过账（账户不存在）冻结也是余额不足", async () => {
    expect(await 冻结({ 入口: "asr", 用户: "u1", 点数: 1 })).toMatchObject({ 状态: "余额不足", 余额: 0 });
  });

  it("并发两次冻结，余额只够一次时只有一次成功", async () => {
    await 入账({ 点数: 60, 来源: "月额" });
    const 结果 = await Promise.all([
      冻结({ 入口: "ai-chat", 用户: "u1", 点数: 50 }),
      冻结({ 入口: "ai-chat", 用户: "u2", 点数: 50 }),
    ]);
    expect(结果.filter((r) => r.状态 === "已冻结")).toHaveLength(1);
    expect(结果.filter((r) => r.状态 === "余额不足")).toHaveLength(1);
    expect(await 余额()).toBe(10);
    expect(await prisma.entCreditHold.count()).toBe(1);
  });

  it("并发 8 次各冻 10，余额 35：恰好 3 次成功，余额 5，永不为负", async () => {
    await 入账({ 点数: 35, 来源: "月额" });
    const 结果 = await Promise.all(Array.from({ length: 8 }, (_, i) => 冻结({ 入口: "ai-chat", 用户: `u${i}`, 点数: 10 })));
    expect(结果.filter((r) => r.状态 === "已冻结")).toHaveLength(3);
    expect(await 余额()).toBe(5);
  });

  it("冻结点数必须是正整数", async () => {
    await expect(冻结({ 入口: "x", 用户: "u", 点数: 0 })).rejects.toThrow();
    await expect(冻结({ 入口: "x", 用户: "u", 点数: 2.5 })).rejects.toThrow();
    await expect(冻结({ 入口: "x", 用户: "u", 点数: Number.NaN })).rejects.toThrow();
  });
});

describe("结算", () => {
  async function 冻一笔(点数: number, 余 = 100) {
    await 入账({ 点数: 余, 来源: "月额" });
    const r = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数 });
    if (r.状态 !== "已冻结") throw new Error("应已冻结");
    return r.冻结id;
  }

  it("实耗小于冻结：差额退回余额，结算行记入口、用户、点数、冻结 id", async () => {
    const id = await 冻一笔(40);
    const r = await 结算(id, 25);
    expect(r).toMatchObject({ 状态: "已结算", 实耗: 25, 冻结: 40, 超额: 0, 余额: 75 });
    expect(await prisma.entCreditSettle.findFirstOrThrow()).toMatchObject({ holdId: id, entry: "ai-chat", userId: "u1", points: 25, frozen: 40 });
    expect((await prisma.entCreditHold.findUniqueOrThrow({ where: { id } })).status).toBe("已结算");
  });

  it("实耗等于冻结：余额不变", async () => {
    const id = await 冻一笔(40);
    expect(await 结算(id, 40)).toMatchObject({ 状态: "已结算", 超额: 0, 余额: 60 });
  });

  it("实耗超过冻结：超出部分照扣、不拦，余额可变负，超额写进结果", async () => {
    const id = await 冻一笔(40, 50);
    const r = await 结算(id, 70);
    expect(r).toMatchObject({ 状态: "已结算", 实耗: 70, 冻结: 40, 超额: 30, 余额: -20 });
    expect(await 余额()).toBe(-20);
    expect(await prisma.entCreditSettle.findFirstOrThrow()).toMatchObject({ points: 70, frozen: 40 });
  });

  it("实耗 0 允许（全额退回），负数 / 小数抛错", async () => {
    const id = await 冻一笔(40);
    await expect(结算(id, -1)).rejects.toThrow();
    await expect(结算(id, 1.2)).rejects.toThrow();
    expect(await 结算(id, 0)).toMatchObject({ 状态: "已结算", 余额: 100 });
  });

  it("同一笔只能结算一次；并发两次结算只成一次，余额只调一次", async () => {
    const id = await 冻一笔(40);
    const 结果 = await Promise.all([结算(id, 10), 结算(id, 10)]);
    expect(结果.map((r) => r.状态).sort()).toEqual(["已处理", "已结算"]);
    expect(await 余额()).toBe(90);
    expect(await prisma.entCreditSettle.count()).toBe(1);
  });

  it("没有这笔冻结", async () => {
    expect(await 结算("nope", 1)).toEqual({ 状态: "没有这笔冻结" });
  });
});

describe("退回（失败全退）", () => {
  it("冻结额原数回到余额，退回行记入口、用户、点数、冻结 id、原因", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const f = await 冻结({ 入口: "asr", 用户: "u9", 点数: 33 });
    if (f.状态 !== "已冻结") throw new Error("应已冻结");
    expect(await 退回(f.冻结id, "上游 500")).toMatchObject({ 状态: "已退回", 点数: 33, 余额: 100 });
    expect(await prisma.entCreditRefund.findFirstOrThrow()).toMatchObject({ holdId: f.冻结id, entry: "asr", userId: "u9", points: 33, reason: "上游 500" });
    expect(await prisma.entCreditSettle.count()).toBe(0);
  });

  it("退回后不能再结算，结算后不能再退回；余额都不再动", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const a = await 冻结({ 入口: "x", 用户: "u", 点数: 20 });
    const b = await 冻结({ 入口: "x", 用户: "u", 点数: 20 });
    if (a.状态 !== "已冻结" || b.状态 !== "已冻结") throw new Error("应已冻结");
    await 退回(a.冻结id);
    expect(await 结算(a.冻结id, 5)).toEqual({ 状态: "已处理" });
    await 结算(b.冻结id, 5);
    expect(await 退回(b.冻结id)).toEqual({ 状态: "已处理" });
    expect(await 余额()).toBe(95);
  });

  it("并发退回两次只成一次", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const f = await 冻结({ 入口: "x", 用户: "u", 点数: 20 });
    if (f.状态 !== "已冻结") throw new Error("应已冻结");
    const 结果 = await Promise.all([退回(f.冻结id), 退回(f.冻结id)]);
    expect(结果.map((r) => r.状态).sort()).toEqual(["已处理", "已退回"]);
    expect(await 余额()).toBe(100);
  });

  it("没有这笔冻结", async () => {
    expect(await 退回("nope")).toEqual({ 状态: "没有这笔冻结" });
  });
});

describe("点数只记账", () => {
  it("余额不足也放行、照常记账，余额变负；冻结行标记只记账", async () => {
    const r = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 授权: 记账 });
    expect(r).toMatchObject({ 状态: "已冻结", 余额: -30 });
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ ledgerOnly: true, points: 30 });
  });

  it("结算 / 退回照常记账", async () => {
    const a = await 冻结({ 入口: "x", 用户: "u", 点数: 30, 授权: 记账 });
    const b = await 冻结({ 入口: "x", 用户: "u", 点数: 20, 授权: 记账 });
    if (a.状态 !== "已冻结" || b.状态 !== "已冻结") throw new Error("应已冻结");
    await 结算(a.冻结id, 12);
    await 退回(b.冻结id, "失败");
    expect(await 余额()).toBe(-12);
    expect(await prisma.entCreditSettle.count()).toBe(1);
    expect(await prisma.entCreditRefund.count()).toBe(1);
  });

  it("授权里点数只记账为 false 或没有授权时照拦", async () => {
    expect(await 冻结({ 入口: "x", 用户: "u", 点数: 1, 授权: { 点数只记账: false } })).toMatchObject({ 状态: "余额不足" });
    expect(await 冻结({ 入口: "x", 用户: "u", 点数: 1, 授权: null })).toMatchObject({ 状态: "余额不足" });
  });
});
