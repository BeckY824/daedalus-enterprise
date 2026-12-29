/** AI 查询工具里各包的接法（解耦，T-1703 乙二）：agent/tools.ts 只经 packs/agent-slots 取包里的东西 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { TOOLS } from "@/lib/agent/tools";
import { agent口, 包口 } from "@/packs/agent-slots";
import { agent端口 } from "@/packs/agent-ports";
import { defaultClient as raw } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { resetDb } from "./reset";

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

const 端 = vi.hoisted(() => ({ 记回款: vi.fn(), 删回款: vi.fn(), 直答: vi.fn(), 删录音: vi.fn(), 数录音: vi.fn(), 飞书: vi.fn(() => true) }));
vi.mock("@/app/(app)/projects/payment-actions", async (原) => ({ ...(await 原<object>()), 记回款: 端.记回款, 删回款: 端.删回款 }));
vi.mock("@/lib/agent/payment-direct", async (原) => ({ ...(await 原<object>()), 回款直答: 端.直答 }));
vi.mock("@/lib/enterprise/coach-rec-count", async (原) => ({ ...(await 原<object>()), 删客户录音数: 端.删录音, 将收起的录音数: 端.数录音 }));
vi.mock("@/lib/enterprise/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: 端.飞书 }));
vi.mock("@/lib/enterprise/project-only", async (原) => ({ ...(await 原<object>()), 企业版只用项目: async () => true }));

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
    expect(await 没装.钱表收到项目("u", true)).toEqual({ ids: [], 看得到提成: [], 拒: expect.stringContaining("看不到提成（不是没有提成") });
    expect(await 没装.钱表收到项目("u", false, true)).toEqual({ ids: [], 看得到提成: [], 拒: expect.stringContaining("看不到回款（不是没有回款") });
    const 装着才调 = Object.entries(包里).filter(([名]) => 名 !== "号").map(([, f]) => f);
    for (const f of 装着才调) expect(f).not.toHaveBeenCalled();
    await 跑(agent口());
    await agent口().钱表收到项目("u", false);
    for (const f of 装着才调) expect(f).toHaveBeenCalledTimes(1);
  });
});

/** 从 agent-slots 顺着静态 import（import type 不算）走；走得到 tools.ts 就回那条路。tools.ts 顶层就调 包口.工具们()，有环就可能读到还没建好的 包口 */
function 走到(起: string, 终: string): string[] | null {
  const 解 = (从: string, 名: string) => {
    const 底 = 名.startsWith("@/") ? join("src", 名.slice(2)) : 名.startsWith(".") ? join(dirname(从), 名) : null;
    return 底 && ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((尾) => 底 + 尾).find((f) => /\.tsx?$/.test(f) && existsSync(f));
  };
  const 来自 = new Map<string, string | null>([[起, null]]);
  for (const f of 来自.keys()) {
    if (f === 终) {
      const 路: string[] = [];
      for (let x: string | null = f; x; x = 来自.get(x)!) 路.unshift(x);
      return 路;
    }
    for (const m of readFileSync(f, "utf8").matchAll(/^[ \t]*(?:import|export)(?!\s+type\b)(?:\s+[^"';]*?\bfrom)?\s*["']([^"']+)["']|;[ \t]*import(?!\s+type\b)(?:\s+[^"';]*?\bfrom)?\s*["']([^"']+)["']/gm)) {
      const 下 = 解(f, m[1] ?? m[2]);
      if (下 && !来自.has(下)) 来自.set(下, f);
    }
  }
  return null;
}

describe("加载次序", () => {
  it("agent-slots 走不到 tools.ts（走得到就报出那条路）", () => {
    expect(走到("src/lib/agent/tools.ts", "src/packs/agent-slots.ts")).not.toBeNull(); // 走法本身认得出路
    expect(走到("src/packs/agent-slots.ts", "src/lib/agent/tools.ts")?.join(" → ") ?? null).toBeNull();
  });
});

describe("别处要的口：包没装", () => {
  it("记回款、删回款不写库，回款直答回 null，录音数回 0，飞书直写回 false；包里一次不调", async () => {
    const 没装 = agent端口(() => false);
    expect(await 没装.记回款({} as never)).toMatchObject({ ok: false });
    expect(await 没装.删回款("x" as never)).toMatchObject({ ok: false });
    expect(await 没装.回款直答({} as never, {} as never)).toBeNull();
    expect([await 没装.删客户录音数(["a"]), await 没装.将收起的录音数(["a"])]).toEqual([0, 0]);
    expect(没装.飞书直写开着()).toBe(false);
    for (const f of Object.values(端)) expect(f).not.toHaveBeenCalled();
  });
});

describe("渠道没装又只用项目", () => {
  it("签约额说看不到，不显示 0；按签约额排直接拒", async () => {
    await resetDb();
    const 人 = await raw.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } });
    for (const name of ["渠道甲", "渠道乙"]) await raw.channel.create({ data: { name, channelOwnerId: 人.id } });
    const 换 = vi.spyOn(包口, "渠道签约").mockResolvedValue(null);
    const 查 = TOOLS.find((t) => t.name === "list_channels")!;
    const ctx = { userId: 人.id, userName: "甲", role: "ADMIN", b: await getBusiness() } as never;
    const 出 = JSON.stringify(await 查.run({}, ctx));
    expect(出).toContain("看不到各渠道签约额（不是 0）");
    expect(出).not.toMatch(/"这条链的签约额":0|有签约的渠道共/);
    expect((await 查.run({ sortBy: "签约额" }, ctx)).summary).toContain("看不到各渠道签约额");
    换.mockRestore();
  });
});
