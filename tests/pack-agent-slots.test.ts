/** AI 查询工具里各包的接法（解耦，T-1703 乙二）：agent/tools.ts 只经 packs/agent-slots 取包里的东西 */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { TOOLS } from "@/lib/agent/tools";
import { agent口 } from "@/packs/agent-slots";

// 包里的函数换成记次数的空壳，看没装时是不是一个都没调
const 包里 = vi.hoisted(() => ({ 渠道签约: vi.fn(), 刷新: vi.fn(), 开票字: vi.fn(), 单账: vi.fn(), 红冲: vi.fn(), 回款: vi.fn(), 圈: vi.fn(), 没算: vi.fn(), 本人: vi.fn(), 零底价: vi.fn(), 币种: vi.fn(), 号: vi.fn(async () => ["p1"]) }));
vi.mock("@/lib/agent/commission-unfixed", async (原) => ({ ...(await 原<object>()), 钱表收到项目: 包里.圈, 没算出来的提成: 包里.没算, 旧零底价当没填: 包里.零底价 }));
vi.mock("@/lib/agent/commission-own-fixed", async (原) => ({ ...(await 原<object>()), 打不开的本人提成: 包里.本人, 配提成币种: 包里.币种 }));
vi.mock("@/lib/agent/records-reply", async (原) => ({ ...(await 原<object>()), 看得到的项目号: 包里.号 }));
vi.mock("@/lib/agent/payment-totals", async (原) => ({ ...(await 原<object>()), 回款合计: 包里.回款 }));
vi.mock("@/lib/agent/channel-signed", async (原) => ({ ...(await 原<object>()), 项目渠道签约表: 包里.渠道签约 }));
vi.mock("@/lib/project/fee-algo", async (原) => ({ ...(await 原<object>()), 刷新其他费用迁出镜像: 包里.刷新 }));
vi.mock("@/lib/project/finance-board/platform-show", async (原) => ({ ...(await 原<object>()), 换开票字: 包里.开票字, 平台单账: 包里.单账 }));
vi.mock("@/lib/project/red-zero", async (原) => ({ ...(await 原<object>()), 红冲清零号们: 包里.红冲 }));

const 指纹 = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

describe("工具名单和改前一样", () => {
  it("名字、次序、说明、参数逐字不变", () => {
    expect(指纹(TOOLS.map((t) => [t.name, t.description, t.args]))).toBe("0f299aeed9142967055eb0c00942424cc995a9450e7157c3f1932f388c096123");
  });
});

describe("包没装", () => {
  it("教练没装：没有那件工具；装着就有", () => {
    expect(agent口(() => false).工具们()).toEqual([]);
    expect(agent口((包) => 包 !== "教练").工具们()).toEqual([]);
    expect(agent口().工具们().map((t) => t.name)).toEqual(["list_coach_topics"]);
  });

  it("渠道、财务传假：回没装时的值，包里的代码一次不调；装着就转给包里", async () => {
    const 跑 = async (口: ReturnType<typeof agent口>) => [
      await 口.渠道签约({} as never, "u"),
      await 口.刷新费用镜像(),
      await 口.换开票字([]),
      口.平台单账({} as never, undefined),
      await 口.红冲清零号们({} as never),
      await 口.回款合计({}, "CNY", {} as never, new Map(), "u"),
      await 口.没算出来的提成("u", [], {}, false),
      await 口.打不开的本人提成("u", [], { where: {}, 有关联: false }),
      await 口.提成行补齐([]),
    ];
    expect(await 跑(agent口(() => false))).toEqual([null, undefined, undefined, null, [], { 回款合计: expect.stringContaining("看不到回款合计") }, null, null, undefined]);
    // 财务没装：可见范围照收窄，提成两张表一个项目都不给
    const 没装 = agent口(() => false);
    expect(await 没装.钱表收到项目("u", false)).toEqual({ ids: ["p1"], 看得到提成: [] });
    expect(await 没装.钱表收到项目("u", true)).toEqual({ ids: [], 看得到提成: [] });
    const 装着才调 = Object.entries(包里).filter(([名]) => 名 !== "号").map(([, f]) => f);
    for (const f of 装着才调) expect(f).not.toHaveBeenCalled();
    await 跑(agent口());
    await agent口().钱表收到项目("u", false);
    for (const f of 装着才调) expect(f).toHaveBeenCalledTimes(1);
  });
});
