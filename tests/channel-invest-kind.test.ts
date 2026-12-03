/**
 * 4.2 渠道充值 / 消耗，阶段 1：老数据加列后都是消耗，产出比和合计必须和改前逐个相等。
 * 余额、CPL 只测纯函数，不接界面。
 */
import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import {
  合计, 算产出比, 算渠道统计, 消耗投入, 是消耗, 渠道余额, 余额预警, 算CPL, 渠道CPL,
  type 统计用项目, type 统计用投入,
} from "@/lib/enterprise/channel-stats";
import { 算分期统计, 算看板底数, 算看板, type 看板项目, type 看板投入 } from "@/lib/enterprise/channel-dash";

const 日 = (s: string) => new Date(`${s}T00:00:00`);
const 项 = (channelId: string | null, phase: string, amount = 0, currency = "CNY", result: string | null = null): 统计用项目 => ({ channelId, phase, result, amount, currency });

/** 改动前的口径：投入不看种类，全部加进合计 */
function 改动前投入(行: { amount: number; currency: string; channelId: string }[], channelId: string) {
  return 合计(行.filter((x) => x.channelId === channelId));
}

describe("老数据守卫：没标种类和全部标成消耗，数字逐个相等", () => {
  const 今天 = 日("2026-10-29");
  const 渠道们 = [
    { id: "a", createdAt: 日("2026-10-01"), endDate: null },
    { id: "b", createdAt: 日("2026-10-20"), endDate: 日("2026-10-25") },
  ];
  const 项目们 = [
    项("a", "线索"),
    项("a", "线索"),
    项("a", "商机", 500),
    项("a", "订单", 1000),
    项("a", "订单", 800, "CNY", "异常状态"),
    项("a", "订单", 200),
    项("b", "订单", 50, "USD"),
    项(null, "订单", 99999),
  ];
  // 和 channel-stats.test.ts 同一份老样例：没有 kind
  const 老投入: 统计用投入[] = [
    { channelId: "a", amount: 300, currency: "CNY", date: 日("2026-10-10") },
    { channelId: "a", amount: 100, currency: "CNY", date: 日("2026-10-11") },
    { channelId: "b", amount: 10, currency: "CNY", date: 日("2026-10-21") },
  ];
  const 标消耗 = 老投入.map((x) => ({ ...x, kind: "消耗" }));

  it("列表统计：改动前（合计不看种类）和改动后每个数相等，并钉住改前的数", () => {
    const 前 = 算渠道统计(渠道们, 项目们, 老投入, 今天);
    const 后 = 算渠道统计(渠道们, 项目们, 标消耗, 今天);
    expect(后).toEqual(前);
    expect(前.a).toMatchObject({ 关联线索: 2, 有效线索: 0, 关联商机: 1, 关联订单: 3, 关联项目: 6, 累计运营天数: 28 });
    expect(前.a.累计成交).toEqual([{ 币种: "CNY", 合计: 1200 }]);
    expect(前.a.当前投入).toEqual([{ 币种: "CNY", 合计: 400 }]);
    expect(前.a.产出比).toBe(3);
    expect(前.a.产出比说明).toBeNull();
    expect(前.b).toMatchObject({ 关联线索: 0, 关联订单: 1, 关联项目: 1, 累计运营天数: 5 });
    expect(前.b.累计成交).toEqual([{ 币种: "USD", 合计: 50 }]);
    expect(前.b.当前投入).toEqual([{ 币种: "CNY", 合计: 10 }]);
    expect(前.b.产出比).toBeNull();
    for (const id of ["a", "b"] as const) {
      const 旧投入 = 改动前投入(老投入, id);
      expect(前[id].当前投入).toEqual(旧投入);
      expect(前[id].产出比).toBe(算产出比(前[id].累计成交, 旧投入).产出比);
      expect(前[id].产出比说明).toBe(算产出比(前[id].累计成交, 旧投入).产出比说明);
    }
  });

  it("分期和看板：同一份老样例，标不标消耗都一样，投入合计等于改动前", () => {
    const 分期前 = 算分期统计(渠道们, 项目们, 老投入, 今天);
    const 分期后 = 算分期统计(渠道们, 项目们, 标消耗, 今天);
    expect(分期后).toEqual(分期前);
    expect(分期前.全部.a.当前投入).toEqual(改动前投入(老投入, "a"));
    expect(分期前.全部.a.产出比).toBe(3);
    expect(分期前.本月.a.当前投入).toEqual([{ 币种: "CNY", 合计: 400 }]);

    const 板行: 看板项目[] = 项目们.filter((p) => p.channelId).map((p) => ({
      channelId: p.channelId, phase: p.phase, result: p.result, amount: p.amount, currency: p.currency,
      createdAt: 日("2026-10-05"), 判定: null, 节点们: [],
    }));
    const 板投入: 看板投入[] = 老投入.map((x) => ({ channelId: x.channelId, amount: x.amount, currency: x.currency, date: x.date ?? 今天 }));
    const 底前 = 算看板底数(["a", "b"], 板行, 板投入, 今天);
    const 底后 = 算看板底数(["a", "b"], 板行, 板投入.map((x) => ({ ...x, kind: "消耗" })), 今天);
    expect(底后).toEqual(底前);
    expect(底前.全部.a.投入).toEqual(合计(板投入.filter((x) => x.channelId === "a")));
    expect(底前.全部.b.投入).toEqual([{ 币种: "CNY", 合计: 10 }]);
    const 视图 = [
      { id: "a", name: "甲", attr: null, channelOwnerName: "负责人", 投入数: 2 },
      { id: "b", name: "乙", attr: null, channelOwnerName: "负责人", 投入数: 1 },
    ];
    const 看板前 = 算看板(视图, 底前.全部, false);
    const 看板后 = 算看板(视图, 底后.全部, false);
    expect(看板后).toEqual(看板前);
    expect(看板前.投入).toEqual(合计(板投入));
    expect(看板前.产出比).toBe(算产出比(看板前.成交, 合计(板投入)).产出比);
    expect(看板前.产出比说明).toBe(算产出比(看板前.成交, 合计(板投入)).产出比说明);
  });
});

describe("消耗才进合计", () => {
  const 今天 = 日("2026-10-29");
  const 渠道们 = [{ id: "a", createdAt: 日("2026-10-01"), endDate: null }];
  const 项目们 = [项("a", "订单", 1000)];
  const 消耗 = { channelId: "a", amount: 300, currency: "CNY", kind: "消耗" };
  const 充值 = { channelId: "a", amount: 999, currency: "USD", kind: "充值" };

  it("充值不进当前投入，也不把产出比打成混币种", () => {
    expect(是消耗(undefined)).toBe(true);
    expect(是消耗(null)).toBe(true);
    expect(是消耗("")).toBe(true);
    expect(是消耗("消耗")).toBe(true);
    expect(是消耗("充值")).toBe(false);
    const 只有消耗 = 算渠道统计(渠道们, 项目们, [消耗], 今天).a;
    const 混 = 算渠道统计(渠道们, 项目们, [消耗, 充值], 今天).a;
    expect(混.当前投入).toEqual(只有消耗.当前投入);
    expect(混.当前投入).toEqual([{ 币种: "CNY", 合计: 300 }]);
    expect(混.产出比).toBe(只有消耗.产出比);
    expect(混.产出比).toBe(3.33);
    expect(消耗投入([消耗, 充值])).toEqual([消耗]);
  });

  it("看板投入同样丢掉充值", () => {
    const 项目: 看板项目[] = [{ channelId: "a", phase: "订单", result: null, amount: 1000, currency: "CNY", createdAt: 日("2026-10-05"), 判定: null, 节点们: [] }];
    const 笔 = (kind?: string): 看板投入 => ({ channelId: "a", amount: kind === "充值" ? 999 : 300, currency: kind === "充值" ? "USD" : "CNY", date: 日("2026-10-10"), ...(kind ? { kind } : {}) });
    const 只耗 = 算看板底数(["a"], 项目, [笔("消耗")], 今天);
    const 混 = 算看板底数(["a"], 项目, [笔("消耗"), 笔("充值")], 今天);
    expect(混.全部.a.投入).toEqual(只耗.全部.a.投入);
    expect(混.本月.a.投入).toEqual([{ 币种: "CNY", 合计: 300 }]);
  });
});

describe("余额和 CPL", () => {
  const 行 = [
    { amount: 1000, currency: "CNY", kind: "充值" },
    { amount: 300, currency: "CNY", kind: "消耗" },
    { amount: 100, currency: "USD", kind: "充值" },
    { amount: 40, currency: "USD", kind: "消耗" },
    { amount: 50, currency: "EUR", kind: "消耗" },
    { amount: 80, currency: "CNY" },
  ];

  it("余额 = 充值合计 − 消耗合计；没标种类算消耗", () => {
    expect(渠道余额(行)).toEqual([
      { 币种: "CNY", 合计: 620 },
      { 币种: "USD", 合计: 60 },
      { 币种: "EUR", 合计: -50 },
    ]);
    expect(渠道余额([{ amount: 10, currency: "CNY", kind: "充值" }, { amount: 10, currency: "CNY", kind: "消耗" }])).toEqual([{ 币种: "CNY", 合计: 0 }]);
    expect(渠道余额([])).toEqual([]);
  });

  it("余额低于线才预警；默认线是 0，刚好花完不报", () => {
    expect(余额预警(行)).toEqual([{ 币种: "EUR", 合计: -50 }]);
    expect(余额预警(行, 100).map((x) => x.币种)).toEqual(["USD", "EUR"]);
    expect(余额预警([{ amount: 10, currency: "CNY", kind: "充值" }, { amount: 10, currency: "CNY", kind: "消耗" }])).toEqual([]);
  });

  it("CPL = 消耗 ÷ 线索数；线索数不是正数返回 null，不是 Infinity", () => {
    expect(算CPL(300, 3)).toBe(100);
    expect(算CPL(100, 3)).toBe(33.33);
    expect(算CPL(300, 0)).toBeNull();
    expect(算CPL(0, 0)).toBeNull();
    expect(算CPL(300, -1)).toBeNull();
    expect(算CPL(300, Number.POSITIVE_INFINITY)).toBeNull();
    expect(渠道CPL(行, 0)).toBeNull();
    expect(渠道CPL(行, 0)).not.toBe(Number.POSITIVE_INFINITY);
    expect(渠道CPL([{ amount: 1000, currency: "CNY", kind: "充值" }], 4)).toEqual([]);
    expect(渠道CPL(行, 10)).toEqual([
      { 币种: "CNY", CPL: 38 },
      { 币种: "EUR", CPL: 5 },
      { 币种: "USD", CPL: 4 },
    ]);
  });
});

describe("kind 列迁移可重跑", () => {
  it("老行补成消耗且金额不动；第二遍抛 duplicate column name", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE "EntChannelInvest" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "channelId" TEXT NOT NULL,
      "amount" REAL NOT NULL,
      "currency" TEXT NOT NULL DEFAULT 'CNY',
      "date" DATETIME NOT NULL,
      "remark" TEXT,
      "userId" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    db.prepare(`INSERT INTO "EntChannelInvest" (id, channelId, amount, currency, date, userId) VALUES (?, ?, ?, ?, ?, ?)`).run("old", "ch", 400, "CNY", "2026-10-01", "u");
    const sql = fs.readFileSync(path.resolve(__dirname, "../migrations/20261203040100-ent-channel-invest-kind.sql"), "utf8");
    db.exec(sql);
    expect(db.prepare(`SELECT amount, kind FROM "EntChannelInvest" WHERE id = ?`).get("old")).toEqual({ amount: 400, kind: "消耗" });
    expect(() => db.exec(sql)).toThrow(/duplicate column name/i);
    expect(db.prepare(`SELECT amount, kind FROM "EntChannelInvest" WHERE id = ?`).get("old")).toEqual({ amount: 400, kind: "消耗" });
    db.close();
  });
});
