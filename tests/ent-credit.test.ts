/**
 * P2-L1 阶段 2：企业版点数账本骨架（入账 / 冻结 / 结算 / 退回 / 余额）。
 * 用户 id、入口名都是编造的。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { fork, spawn } from "node:child_process";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 冻结, 结算, 退回, 余额, 超时退回, 对账, 单笔上限 } from "@/lib/enterprise/credit";
import { 库忙错误 } from "@/lib/check-then-write";

const 记账 = { 点数只记账: true };

beforeEach(async () => {
  await resetDb();
});

// 每个用例结尾都对一次账：余额 = 入账 − 结算 − 冻结中
afterEach(async () => {
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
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

describe("输入校验", () => {
  it("点数用安全整数校验、单笔上限 100 万：超出就抛错", async () => {
    await expect(入账({ 点数: 单笔上限 + 1, 来源: "调整" })).rejects.toThrow("不能超过");
    await expect(入账({ 点数: Number.MAX_SAFE_INTEGER + 2, 来源: "调整" })).rejects.toThrow();
    await expect(入账({ 点数: Number.POSITIVE_INFINITY, 来源: "调整" })).rejects.toThrow();
    await expect(冻结({ 入口: "x", 用户: "u", 点数: 2 ** 31 })).rejects.toThrow();
    await 入账({ 点数: 单笔上限, 来源: "调整" });
    expect(await 余额()).toBe(单笔上限);
    const f = await 冻结({ 入口: "x", 用户: "u", 点数: 单笔上限 });
    if (f.状态 !== "已冻结") throw new Error("应已冻结");
    await expect(结算(f.冻结id, 单笔上限 + 1)).rejects.toThrow("不能超过");
  });

  it("入账来源运行时只认 月额 / 充值码 / 调整", async () => {
    await expect(入账({ 点数: 1, 来源: "乱写" as never })).rejects.toThrow("入账来源");
    await expect(入账({ 点数: 1, 来源: "" as never })).rejects.toThrow("入账来源");
    expect(await prisma.entCreditGrant.count()).toBe(0);
    for (const 来源 of ["月额", "充值码", "调整"] as const) await 入账({ 点数: 1, 来源 });
    expect(await 余额()).toBe(3);
  });
});

describe("冻结幂等键（请求号）", () => {
  it("原冻结已结算 / 已退回后再用同一请求号：返回请求号已收口，不动余额", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const a = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 请求号: "req-s" });
    if (a.状态 !== "已冻结") throw new Error("应已冻结");
    await 结算(a.冻结id, 10);
    expect(await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 请求号: "req-s" })).toEqual({ 状态: "请求号已收口", 冻结id: a.冻结id });
    const b = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 20, 请求号: "req-r" });
    if (b.状态 !== "已冻结") throw new Error("应已冻结");
    await 退回(b.冻结id);
    expect((await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 20, 请求号: "req-r" })).状态).toBe("请求号已收口");
    expect(await 余额()).toBe(90);
  });

  it("同一请求号但用户 / 入口 / 点数不一致：请求号冲突，不动余额", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const a = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 请求号: "req-c" });
    if (a.状态 !== "已冻结") throw new Error("应已冻结");
    for (const 变 of [{ 用户: "u2" }, { 入口: "ai-x" }, { 点数: 31 }]) {
      expect(await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 请求号: "req-c", ...变 })).toEqual({ 状态: "请求号冲突", 冻结id: a.冻结id });
    }
    expect(await 余额()).toBe(70);
  });

  it("同一个请求号重复冻结，返回原来那笔，不冻第二笔、不再扣", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const a = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 请求号: "req-1" });
    const b = await 冻结({ 入口: "ai-chat", 用户: "u1", 点数: 30, 请求号: "req-1" });
    if (a.状态 !== "已冻结" || b.状态 !== "已冻结") throw new Error("应已冻结");
    expect(b.冻结id).toBe(a.冻结id);
    expect(b.重复).toBe(true);
    expect(a.重复).toBeUndefined();
    expect(await prisma.entCreditHold.count()).toBe(1);
    expect(await 余额()).toBe(70);
  });

  it("并发同一个请求号只冻一笔；不同请求号各冻各的；不带请求号不受影响", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const 结果 = await Promise.all([1, 2, 3].map(() => 冻结({ 入口: "x", 用户: "u", 点数: 10, 请求号: "same" })));
    expect(new Set(结果.map((r) => (r.状态 === "已冻结" ? r.冻结id : ""))).size).toBe(1);
    await 冻结({ 入口: "x", 用户: "u", 点数: 10, 请求号: "other" });
    await 冻结({ 入口: "x", 用户: "u", 点数: 10 });
    await 冻结({ 入口: "x", 用户: "u", 点数: 10 });
    expect(await prisma.entCreditHold.count()).toBe(4);
    expect(await 余额()).toBe(60);
  });

  it("原来那笔已结算后，同请求号再冻结返回请求号已收口、不再扣", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const a = await 冻结({ 入口: "x", 用户: "u", 点数: 30, 请求号: "r" });
    if (a.状态 !== "已冻结") throw new Error("应已冻结");
    await 结算(a.冻结id, 10);
    const b = await 冻结({ 入口: "x", 用户: "u", 点数: 30, 请求号: "r" });
    expect(b).toEqual({ 状态: "请求号已收口", 冻结id: a.冻结id });
    expect(await 余额()).toBe(90);
    expect(await prisma.entCreditHold.count()).toBe(1);
  });

  it("请求号空串抛错", async () => {
    await expect(冻结({ 入口: "x", 用户: "u", 点数: 1, 请求号: "" })).rejects.toThrow("请求号");
  });
});

describe("超时退回", () => {
  const 回拨 = (id: string, 分钟: number) => prisma.entCreditHold.update({ where: { id }, data: { createdAt: new Date(Date.now() - 分钟 * 60_000) } });

  it("只退创建早于该时刻、还冻结中的；新的、已结算的、已退回的不动；原因写「超时」", async () => {
    await 入账({ 点数: 200, 来源: "月额" });
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const f = await 冻结({ 入口: "x", 用户: `u${i}`, 点数: 10 * (i + 1) });
      if (f.状态 !== "已冻结") throw new Error("应已冻结");
      ids.push(f.冻结id);
    }
    // 0 旧挂着、1 旧但已结算、2 旧但已退回、3 新的
    for (const id of ids.slice(0, 3)) await 回拨(id, 120);
    await 结算(ids[1], 5);
    await 退回(ids[2], "手动");
    const r = await 超时退回(new Date(Date.now() - 60 * 60_000));
    expect(r).toEqual({ 笔数: 1, 点数: 10 });
    expect((await prisma.entCreditHold.findUniqueOrThrow({ where: { id: ids[0] } })).status).toBe("已退回");
    expect((await prisma.entCreditHold.findUniqueOrThrow({ where: { id: ids[3] } })).status).toBe("冻结中");
    expect(await prisma.entCreditRefund.findFirstOrThrow({ where: { holdId: ids[0] } })).toMatchObject({ reason: "超时", points: 10 });
    expect(await prisma.entCreditRefund.findFirstOrThrow({ where: { holdId: ids[2] } })).toMatchObject({ reason: "手动" });
    expect(await 余额()).toBe(155); // 200 − 结算 5 − 仍冻结的 40
  });

  it("重复跑不重复退；没有悬挂时返回 0 笔", async () => {
    await 入账({ 点数: 50, 来源: "月额" });
    const f = await 冻结({ 入口: "x", 用户: "u", 点数: 20 });
    if (f.状态 !== "已冻结") throw new Error("应已冻结");
    await 回拨(f.冻结id, 10);
    const 线 = new Date(Date.now() - 60_000);
    expect(await 超时退回(线)).toEqual({ 笔数: 1, 点数: 20 });
    expect(await 超时退回(线)).toEqual({ 笔数: 0, 点数: 0 });
    expect(await 余额()).toBe(50);
    expect(await prisma.entCreditRefund.count()).toBe(1);
  });

  it("超时退回之后才到的结算返回「已处理」，不记账（口径待 Even 定）", async () => {
    await 入账({ 点数: 50, 来源: "月额" });
    const f = await 冻结({ 入口: "x", 用户: "u", 点数: 20 });
    if (f.状态 !== "已冻结") throw new Error("应已冻结");
    await 回拨(f.冻结id, 10);
    await 超时退回(new Date());
    expect(await 结算(f.冻结id, 20)).toEqual({ 状态: "已处理" });
    expect(await prisma.entCreditSettle.count()).toBe(0);
    expect(await 余额()).toBe(50);
  });

  it("超时退回和迟到的结算并发：只有一边收口，对账成立", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const f = await 冻结({ 入口: "x", 用户: "u", 点数: 10 });
      if (f.状态 !== "已冻结") throw new Error("应已冻结");
      await 回拨(f.冻结id, 10);
      ids.push(f.冻结id);
    }
    await Promise.all([超时退回(new Date()), ...ids.map((id) => 结算(id, 4))]);
    expect(await prisma.entCreditHold.count({ where: { status: "冻结中" } })).toBe(0);
    expect((await prisma.entCreditSettle.count()) + (await prisma.entCreditRefund.count())).toBe(6);
  });
});

describe("对账", () => {
  it("四个数、公式成立；对不上时报不成立", async () => {
    expect(await 对账()).toEqual({ 入账: 0, 结算: 0, 冻结中: 0, 余额: 0, 成立: true });
    await 入账({ 点数: 100, 来源: "月额" });
    const a = await 冻结({ 入口: "x", 用户: "u", 点数: 30 });
    await 冻结({ 入口: "x", 用户: "u", 点数: 20 });
    if (a.状态 !== "已冻结") throw new Error("应已冻结");
    await 结算(a.冻结id, 45); // 超额 15，余额 100-45-20 = 35
    expect(await 对账()).toEqual({ 入账: 100, 结算: 45, 冻结中: 20, 余额: 35, 成立: true });
  });

  it("有人绕过账本直改余额，对账能看出来", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await prisma.entCreditAccount.update({ where: { id: "pool" }, data: { balance: { decrement: 7 } } });
    expect(await 对账()).toMatchObject({ 入账: 100, 余额: 93, 成立: false });
    await prisma.entCreditAccount.update({ where: { id: "pool" }, data: { balance: 100 } }); // 还原，别让 afterEach 报
  });
});

describe("错误形态", () => {
  it("写锁被别的进程占着超过重试窗口：抛 库忙错误（系统正忙），不是 Prisma 原始错；放锁后恢复", async () => {
    await 入账({ 点数: 10, 来源: "月额" });
    // 占锁必须在另一个进程里：同进程里 node:sqlite 关库会把 Prisma 的 WAL 收掉（tests/customer-no.test.ts 里写过）
    const 库 = new URL(process.env.DATABASE_URL!.replace(/\?.*$/, "")).pathname;
    const 代码 = `const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.env.DB);
      db.exec("PRAGMA busy_timeout = 0; BEGIN IMMEDIATE");
      process.stdout.write("HELD\\n");
      process.stdin.once("data", () => { db.exec("ROLLBACK"); db.close(); process.exit(0); });`;
    const 占 = spawn(process.execPath, ["--no-warnings", "-e", 代码], { env: { ...process.env, DB: 库 }, stdio: ["pipe", "pipe", "inherit"] });
    const 退了 = new Promise<void>((ok) => 占.once("exit", () => ok()));
    try {
      await new Promise<void>((ok, no) => {
        占.stdout!.on("data", (b) => String(b).includes("HELD") && ok());
        占.once("exit", () => no(new Error("占锁进程提前退出")));
      });
      const e = await 冻结({ 入口: "x", 用户: "u", 点数: 1 }).then(() => null, (x: unknown) => x);
      expect(e).toBeInstanceOf(库忙错误);
      expect((e as Error).message).toBe("系统正忙，请稍后再试");
    } finally {
      占.stdin!.write("x\n");
      await 退了;
    }
    expect(await 余额()).toBe(10);
    expect(await 冻结({ 入口: "x", 用户: "u", 点数: 1 })).toMatchObject({ 状态: "已冻结", 余额: 9 });
  }, 180_000);
});

describe("多进程真并发", () => {
  it("4 个子进程各自连同一个库，同时冻结 / 结算 / 退回：不抛原始错、不超扣、对账成立", async () => {
    await 入账({ 点数: 500, 来源: "月额" });
    const 子 = path.resolve(__dirname, "ent-credit-child.ts");
    const 跑 = (号: number) =>
      new Promise<{ 已冻结: number; 余额不足: number; 已结算: number; 已退回: number; 错: string[] }>((ok, no) => {
        const c = fork(子, [String(号), "30"], { execArgv: ["--import", "tsx"], stdio: ["ignore", "pipe", "pipe", "ipc"], env: { ...process.env } });
        let 出 = "";
        let 错 = "";
        c.stdout!.on("data", (b) => (出 += b));
        c.stderr!.on("data", (b) => (错 += b));
        c.once("exit", (code) => {
          const m = 出.match(/RESULT (.*)/);
          if (!m) return no(new Error(`子进程 ${号} 退出 ${code}：${出}${错}`));
          ok(JSON.parse(m[1]));
        });
      });
    const 结果 = await Promise.all([1, 2, 3, 4].map(跑));
    for (const r of 结果) {
      // 允许撞锁：但只能是「系统正忙」，不许有 Prisma 原始错
      for (const e of r.错) expect(e).toMatch(/^库忙错误:系统正忙/);
    }
    const 对 = await 对账();
    expect(对.成立).toBe(true);
    expect(对.冻结中).toBe(0);
    expect(await prisma.entCreditHold.count({ where: { status: "冻结中" } })).toBe(0);
    const 成功冻结 = 结果.reduce((n, r) => n + r.已冻结, 0);
    const 收口 = (await prisma.entCreditSettle.count()) + (await prisma.entCreditRefund.count());
    expect(收口).toBe(await prisma.entCreditHold.count());
    expect(成功冻结).toBeGreaterThanOrEqual(收口);
    expect(成功冻结).toBeGreaterThan(40);
  }, 180_000);
});
