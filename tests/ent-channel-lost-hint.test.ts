/**
 * E-578 渠道页呈现：下表「关联线索」不数已流失的，顶部「总线索」数——两边口径不改，只把差的那几条说出来。
 * - 已流失 = 同一批项目（同时段、同口径）里在线索阶段、已有结局（线索流失，含验证判无效）的；
 * - 列表格子旁写「不含已流失 N 条」，顶部总线索小字写「含已流失 M 条」，0 条都不写；
 * - 按主渠道合计也加得上；时段里只数这一档新建的。
 */
import { describe, expect, it } from "vitest";
import { 已流失公式, 已流失话, 合并统计, 算渠道统计, type 统计用项目 } from "@/lib/enterprise/channel-stats";
import { 算分期统计, 算看板, 算看板底数, type 看板项目 } from "@/lib/enterprise/channel-dash";

const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);
const 渠 = { id: "c1", createdAt: 京("2026-01-01 00:00"), endDate: null };
const 统项 = (o: Partial<统计用项目>): 统计用项目 => ({ channelId: "c1", phase: "线索", result: null, amount: 0, currency: "CNY", createdAt: 京("2026-11-23 10:00"), ...o });
const 看项 = (o: Partial<看板项目>): 看板项目 => ({ channelId: "c1", phase: "线索", result: null, amount: 0, currency: "CNY", createdAt: 京("2026-11-23 10:00"), 判定: null, 节点们: [], ...o });

describe("E-578 已流失条数", () => {
  const 项们 = [
    统项({}), // 还在线索
    统项({ phase: "线索", result: "线索流失" }), // 验证判无效 → 线索流失
    统项({ phase: "线索", result: "线索流失" }),
    统项({ phase: "商机", result: "丢单" }), // 丢单不是线索流失
    统项({ phase: "商机" }),
  ];
  it("关联线索不数已流失的，另数出已流失条数", () => {
    const s = 算渠道统计([渠], 项们, [], 京("2026-11-30 10:00"))["c1"];
    expect(s.关联线索).toBe(1);
    expect(s.已流失).toBe(2);
    expect(s.关联项目).toBe(5);
  });
  it("没有已流失的 = 0；话只在 > 0 时写", () => {
    expect(算渠道统计([渠], [统项({})], [], 京("2026-11-30 10:00"))["c1"].已流失).toBe(0);
    expect(已流失话(0)).toBeNull();
    expect(已流失话(undefined)).toBeNull();
    expect(已流失话(3)).toBe("不含已流失 3 条");
    expect(已流失话(3, "总线索")).toBe("含已流失 3 条");
  });
  it("同时段同口径：选了时段只数这一档新建的，别档的、补建的不进", () => {
    const 今 = 京("2026-11-30 10:00");
    const 分 = 算分期统计([渠], [
      统项({ result: "线索流失" }),
      统项({ result: "线索流失", createdAt: 京("2026-09-01 10:00") }), // 本月之外
      统项({ result: "线索流失", 补建: true }),
    ], [], 今);
    expect(分.全部["c1"].已流失).toBe(3);
    expect(分.本月["c1"].已流失).toBe(1);
  });
  it("按主渠道合计：各子渠道的已流失加起来", () => {
    const a = 算渠道统计([渠], [统项({ result: "线索流失" })], [], 京("2026-11-30 10:00"))["c1"];
    const b = 算渠道统计([渠], [统项({ result: "线索流失" }), 统项({ result: "线索流失" })], [], 京("2026-11-30 10:00"))["c1"];
    expect(合并统计([a, b]).已流失).toBe(3);
    expect(合并统计([]).已流失).toBe(0);
  });
});

describe("E-578 顶部总线索含已流失", () => {
  const 今 = 京("2026-11-30 10:00");
  it("总线索照数，已流失单独数出来，和下表同一批", () => {
    const 底 = 算看板底数(["c1"], [看项({}), 看项({ result: "线索流失" }), 看项({ result: "线索流失", createdAt: 京("2026-08-01 10:00") })], [], 今);
    expect(底.本月["c1"]).toMatchObject({ 线索: 2, 已流失: 1 });
    expect(底.全部["c1"]).toMatchObject({ 线索: 3, 已流失: 2 });
    const 板 = 算看板([{ id: "c1", name: "渠道", attr: null, channelOwnerName: "甲" }], 底.本月, false);
    expect(板.线索).toBe(2);
    expect(板.已流失).toBe(1);
  });
  it("没有已流失的 = 0", () => {
    const 底 = 算看板底数(["c1"], [看项({})], [], 今);
    expect(算看板([{ id: "c1", name: "渠道", attr: null, channelOwnerName: "甲" }], 底.本月, false).已流失).toBe(0);
  });
});

describe("E-585 两处同一个数、说法与公式一致", () => {
  const 今 = 京("2026-11-30 10:00");
  it("同一组数据：下表关联线索旁的 N = 顶部总线索的 M，且 总线索 = 关联线索 + 已流失 + 已转商机/订单", () => {
    const 统 = [统项({}), 统项({}), 统项({ result: "线索流失" }), 统项({ result: "线索流失" }), 统项({ phase: "商机" })];
    const 看 = 统.map((p) => 看项({ phase: p.phase, result: p.result }));
    const s = 算渠道统计([渠], 统, [], 今)["c1"];
    const 底 = 算看板底数(["c1"], 看, [], 今).全部["c1"];
    expect(s.已流失).toBe(底.已流失);
    expect(底.线索).toBe(s.关联线索 + (s.已流失 ?? 0) + s.关联商机 + s.关联订单);
    expect(已流失话(s.已流失)).toBe("不含已流失 2 条");
    expect(已流失话(底.已流失, "总线索")).toBe("含已流失 2 条");
  });
  it("文案与公式一致：总线索写「含」、关联线索写「不含」，公式一句话里同样这么说", () => {
    expect(已流失话(5, "总线索")).toMatch(/^含已流失 5 条$/);
    expect(已流失话(5, "关联线索")).toMatch(/^不含已流失 5 条$/);
    expect(已流失公式).toContain("总线索 = 关联线索 + 已流失 + 已转商机/订单");
    expect(已流失公式).toContain("总线索含已流失，关联线索不含");
    expect(已流失公式).toContain("各渠道的已流失加起来 = 总线索里的已流失");
    expect(已流失公式).toContain("不是右边按进商机时间数的");
  });
  it("多渠道：各行 N 之和 = 顶部 M", () => {
    const 渠2 = { id: "c2", createdAt: 京("2026-01-01 00:00"), endDate: null };
    const 统 = [统项({ result: "线索流失" }), 统项({ result: "线索流失" }), 统项({ channelId: "c2", result: "线索流失" }), 统项({ channelId: "c2" })];
    const 看 = 统.map((p) => 看项({ channelId: p.channelId, phase: p.phase, result: p.result }));
    const 各 = 算渠道统计([渠, 渠2], 统, [], 今);
    const 底 = 算看板底数(["c1", "c2"], 看, [], 今).全部;
    const 行和 = (各["c1"]?.已流失 ?? 0) + (各["c2"]?.已流失 ?? 0);
    expect(行和).toBe(3);
    expect(行和).toBe((底["c1"]?.已流失 ?? 0) + (底["c2"]?.已流失 ?? 0));
  });
  it("千分位：1000+ 与卡片其他数字一致", () => {
    expect(已流失话(1234)).toBe("不含已流失 1,234 条");
    expect(已流失话(1234, "总线索")).toBe("含已流失 1,234 条");
  });
});
