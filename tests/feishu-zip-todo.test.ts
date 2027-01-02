/** T-1249：微信压缩包转来的聊天里有约定日期，也拟下次计划；年底的「下周三」是下一年的 */
import { describe, it, expect, vi } from "vitest";
import dayjs from "dayjs";

const 见: string[] = [];
let 模型出: () => unknown[] = () => [];
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
vi.mock("@/lib/agent/run", async (原) => ({ ...(await 原<object>()), runAgent: async (x: { question: string }) => (见.push(x.question), { proposals: 模型出() }) }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), 代某人跑: async (_u: unknown, f: () => unknown) => f() }));
vi.mock("@/lib/biz-core/visibility", async (原) => ({ ...(await 原<object>()), 以谁的身份: async (_i: string, f: () => unknown) => f() }));

import { 默认出卡 } from "@/packs/feishu/lib/feishu-direct";
import { 去过期日子, 按旧聊天拟 } from "@/lib/agent/past-day";
import { 过期句 } from "@/packs/feishu/lib/feishu-todo-past";

const 我 = { id: "u1", name: "我" } as never;
const 指令 = (q: string) => q.slice(0, q.indexOf("<聊天记录>"));

describe("压缩包聊天也拟下次计划", () => {
  it("认出客户和没认出两种：围栏外都要求有约定日期才另拟计划卡，两段用同一句", async () => {
    见.length = 0;
    await 默认出卡({ 文: "示例甲：下周三前要报价", 我, 围: true });
    await 默认出卡({ 文: "示例甲：下周三前要报价", 我, 围: true, 客户: { id: "c9", 名: "示例客户" } });
    const 句们 = 见.map((q) => 指令(q).match(/聊天里约了下次的日期[^\n】]*/)?.[0]);
    expect(句们[0]).toMatch(/propose_plan[\s\S]*没有约定日期就不/);
    expect(句们[1]).toBe(句们[0]);
  });
  it("文字转发（不围）也带同一句拟计划的话，不带换算表那段", async () => {
    见.length = 0;
    await 默认出卡({ 文: "示例乙：普通文字", 我 });
    await 默认出卡({ 文: "示例乙：普通文字", 我, 围: true });
    const 共 = /聊天里约了下次的日期[^】]*没有约定日期就不拟。/;
    expect(见[0].match(共)?.[0]).toBeTruthy();
    expect(见[1]).toContain(见[0].match(共)![0]);
    expect(见[0]).not.toContain("换算表");
    expect(见[0].endsWith("】\n示例乙：普通文字")).toBe(true);
  });
});

describe("年底的下周", () => {
  const 年底 = dayjs("1999-12-29");
  it("日期对照里跨到别的年份的日子带年", async () => {
    const { 日期对照 } = await vi.importActual<typeof import("@/lib/agent/run")>("@/lib/agent/run");
    const t = 日期对照(年底);
    expect(t).toContain("下周 周一 2000-01-03");
    expect(t).toContain("周三 2000-01-05");
    expect(t).toContain("本周 周一 12-27");
  });
  it("下一年 1 月的计划日期不被当成过去清掉", () => {
    const 卡 = { kind: "add_plan", plannedAt: "2000-01-05" };
    expect(去过期日子(卡, 年底).卡.plannedAt).toBe("2000-01-05");
  });
});

describe("压缩包旧聊天：过去的日子不加年", () => {
  const 卡 = { kind: "add_plan", plannedAt: "1999-01-05" };
  const 年底 = dayjs("1999-12-29");
  it("平常照旧改正年份；旧聊天清空", async () => {
    expect(去过期日子(卡, 年底).卡.plannedAt).toBe("2000-01-05");
    expect((await 按旧聊天拟(async () => 去过期日子(卡, 年底))).卡.plannedAt).toBe("");
  });
});

describe("压缩包里过了日子的约定（T-1899）", () => {
  it("卡不静默丢掉：记着原日子，回执说这条不会记", async () => {
    模型出 = () => [去过期日子({ kind: "add_plan", plannedAt: "1999-01-05" }, dayjs("1999-12-29")).卡];
    const { 卡们 } = await 默认出卡({ 文: "示例甲：1月5日给样品", 我, 围: true });
    模型出 = () => [];
    expect(卡们).toEqual([{ kind: "add_plan", plannedAt: "", 过期日: "1999-01-05" }]);
    expect(过期句(卡们, false)).toContain("这条不会记");
  });
});

describe("前些天的聊天：相对日期按说话那天算", () => {
  const 问 = async (文: string, 客户?: { id: string; 名: string }) => {
    见.length = 0;
    await 默认出卡({ 文, 我, 围: true, ...(客户 ? { 客户 } : {}) });
    return 见[0];
  };
  const 那行 = (q: string, 日: string) => 指令(q).split("\n").find((l) => l.startsWith(`${日}（`)) ?? "";

  it("聊天比今天早两周：围栏外的表按聊天那天给带年的日期，和总结同一套算法", async () => {
    for (const 客户 of [undefined, { id: "c9", 名: "示例客户" }]) {
      const q = await 问("—— 1999-12-15 ——\n10:00 示例甲：下周三前要报价", 客户);
      expect(那行(q, "1999-12-15")).toContain("下周三=1999-12-22");
      expect(指令(q)).toMatch(/按说话那天的换算表[\s\S]*早于今天[^\n]*不记下次计划[^\n]*仍照原日子调用 propose_plan/);
      expect(指令(q)).not.toContain("照「日期对照」推）");
    }
  });
  it("一个包跨多天各算各的；年底说下周三算到下一年", async () => {
    const q = await 问("—— 1999-12-15 ——\n10:00 示例甲：下周三前要报价\n—— 1999-12-29 ——\n11:00 示例甲：下周三给样品");
    expect(那行(q, "1999-12-15")).toContain("下周三=1999-12-22");
    expect(那行(q, "1999-12-29")).toContain("下周三=2000-01-05");
  });
  it("日子很多时留最近的", async () => {
    const q = await 问(Array.from({ length: 20 }, (_, i) => `—— 1999-11-${String(i + 1).padStart(2, "0")} ——\n10:00 示例甲：好`).join("\n"));
    expect(那行(q, "1999-11-20")).not.toBe("");
    expect(那行(q, "1999-11-01")).toBe("");
  });
  it("聊天没有日期分隔行：不给表，要求相对日期不拟", async () => {
    const q = await 问("示例甲：下周三前要报价");
    expect(指令(q)).not.toMatch(/下周三=/);
    expect(指令(q)).toMatch(/没有日期分隔行[^\n]*不拟/);
  });
});

describe("旧聊天里约的日子过去了：不拟没日期的待办", () => {
  it("只留有将来日期的；文字转发照旧", async () => {
    const 今 = dayjs(0);
    const 卡 = (天: number) => ({ kind: "add_plan", plannedAt: 今.add(天, "day").format("YYYY-MM-DD") });
    const 没说哪天 = { kind: "add_plan", plannedAt: "" };
    const 跟进 = { kind: "add_followup" };
    模型出 = () => [...[卡(-3), 卡(3), 没说哪天].map((c) => 去过期日子(c, 今).卡), 跟进];
    try {
      expect((await 默认出卡({ 文: "示例甲：好", 我, 围: true })).卡们).toEqual([{ kind: "add_plan", plannedAt: "", 过期日: 卡(-3).plannedAt }, 卡(3), 跟进]); // T-1899：过期的约定留着给卡说一声
      模型出 = () => [没说哪天];
      expect((await 默认出卡({ 文: "示例甲：好", 我 })).卡们).toEqual([没说哪天]);
      expect((await 默认出卡({ 文: "示例甲：好", 我, 围: true, 转发: true })).卡们).toEqual([没说哪天]);
    } finally {
      模型出 = () => [];
    }
  });
});
