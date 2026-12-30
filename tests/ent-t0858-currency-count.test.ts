/**
 * T-0858：按人 / 按渠道问签约金额，同一个人签了两种币会出两行（不换汇，照旧），但「共 N 个」说的必须是人数 / 渠道数，不是行数；
 * 列不全时按人截（前 12 个人、每人的各币种行都在），不把一个人截成半个。数据全是编造的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 轮 = vi.hoisted(() => ({ 回答: [] as string[] }));
const authMock = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => authMock.user }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "系统提示",
  chatMessagesJSON: async () => ({ final: true }),
  chatTextStream: async (ms: { content: unknown }[], _o: unknown, onToken: (t: string) => void) => {
    轮.回答.push(ms.map((m) => String(m.content ?? "")).join("\n"));
    onToken("好的");
    return "好的";
  },
  chatTools: async () => ({ text: "", toolCalls: [{ id: "1", type: "function", function: { name: "query_metric", arguments: JSON.stringify({ metric: "contract_amount", groupBy: "sales" }) } }] }),
}));

import { prisma } from "@/lib/prisma";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { resetDb } from "./reset";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

let 老板 = "";
let 序 = 0;
const b = { ...DEFAULT_BUSINESS, projectMode: true };
type 数据 = Record<string, unknown> & { rows: ({ label: string; value: number; currency?: string } & Record<string, unknown>)[] };
const 问 = async (args: Record<string, unknown>) => {
  const r = await TOOLS.find((t) => t.name === "query_metric")!.run({ metric: "contract_amount", ...args }, { userId: 老板, userName: "老板", b, recordOffset: 0, proposals: [] } as never);
  return { summary: r.summary, d: r.data as 数据 };
};

async function 单(o: { 负责?: string; 渠道?: string; 钱: number; 币: string }) {
  序++;
  const 负责 = o.负责 ?? 老板;
  const 刚才 = new Date(Date.now() - 3600_000);
  const c = await prisma.customer.create({ data: { name: `编造客户${序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 负责, channelId: o.渠道 ?? null } });
  const p = await prisma.project.create({ data: { name: `编造单${序}`, customerId: c.id, ownerId: 负责, creatorId: 负责, channelId: o.渠道 ?? null, phase: "订单", node: "交付验收", amount: o.钱, currency: o.币, signDate: 刚才 } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 负责, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "交付验收", at: 刚才 } });
}
/** n 个销售，每人一笔人民币一笔美元 = 2n 行。全叫同一个名字也得按人数 */
async function 造人(n: number, 同名 = false) {
  for (let i = 0; i < n; i++) {
    const u = await prisma.user.create({ data: { email: `s${i}`, name: 同名 ? "同名销售" : `销售${String(i).padStart(2, "0")}`, title: "", role: "SALES", password: "x" } });
    await 单({ 负责: u.id, 钱: (i + 1) * 1000, 币: "CNY" });
    await 单({ 负责: u.id, 钱: (i + 1) * 10, 币: "USD" });
  }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(20_000 * 86_400_000); // 固定时钟，不用真实今天
  await resetDb();
  序 = 0;
  轮.回答 = [];
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  invalidateSettingsCache();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  authMock.user = { ...authMock.user, id: 老板 };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("T-0858 多币种：「共 N 个」说人数 / 渠道数，不说行数", () => {
  it.each([["销售不同名", false], ["销售全同名", true]])("14 人 28 行（%s）：说共 14 个、列前 12 个；每个列出的人两种币都在；合计仍是全部", async (_n, 同名) => {
    await 造人(14, 同名);
    const { summary, d } = await 问({ groupBy: "sales" });
    expect(d.共几项).toBe(14);
    expect(d.已列几项).toBe(12);
    expect(d.rows).toHaveLength(24);
    expect(d.rows.filter((r) => r.currency === "USD")).toHaveLength(12);
    expect(String(d.合计说明)).toContain("共 14 个，只列了前 12 个");
    expect(String(d.合计说明)).toContain("覆盖全部 14 个");
    expect(String(d.说明)).toContain("共14个");
    for (const 话 of [summary, String(d.说明), String(d.合计说明)]) expect(话).not.toMatch(/共 ?28 ?个|前 ?24 ?个/);
    expect(d.分币种合计).toEqual(expect.arrayContaining([{ 币种: "CNY", 合计: 105_000 }, { 币种: "USD", 合计: 1050 }]));
    expect(d.rows.every((r) => !("key" in r)), "内部分组键不交给模型").toBe(true);
  });

  it("边界：正好 12 人 24 行，全列、不说「只列了前」，但说清 12 个、24 行是分币种", async () => {
    await 造人(12);
    const { summary, d } = await 问({ groupBy: "sales" });
    expect(d.rows).toHaveLength(24);
    expect(d.说明).toBeUndefined();
    expect(d.已列几项).toBeUndefined();
    expect(String(d.合计说明)).toContain("共 12 个");
    expect(String(d.合计说明)).not.toContain("只列了前");
    expect(summary).toContain("12 个");
    expect(summary).not.toContain("只看了前");
  });

  it("13 个渠道、只有一个签了两种币（14 行）：共 13 个、列前 12 个", async () => {
    for (let i = 0; i < 13; i++) {
      const ch = await prisma.channel.create({ data: { name: `渠道${i}`, channelOwnerId: 老板 } });
      await 单({ 渠道: ch.id, 钱: (i + 1) * 1000, 币: "CNY" });
      if (i === 12) await 单({ 渠道: ch.id, 钱: 5, 币: "USD" });
    }
    const { d } = await 问({ groupBy: "channel" });
    expect(d.共几项).toBe(13);
    expect(d.已列几项).toBe(12);
    // 美元那行数值最小、按行截会被丢掉；它属于列出来的渠道，必须在
    expect(d.rows.some((r) => r.currency === "USD")).toBe(true);
  });

  it("不分组、两种币（2 行）：不说「共几个」", async () => {
    await 单({ 钱: 1000, 币: "CNY" });
    await 单({ 钱: 10, 币: "USD" });
    const { summary, d } = await 问({});
    expect(d.rows).toHaveLength(2);
    expect(String(d.合计说明)).not.toMatch(/共 \d+ 个/);
    expect(summary).not.toMatch(/\d+ 个（/);
  });

  /** 没分配的一单：在公海、没有负责人 */
  const 没分配 = async (钱: number, 币: string) => {
    await 单({ 钱, 币 });
    await prisma.project.updateMany({ where: { name: `编造单${序}` }, data: { pooledAt: new Date(Date.now() - 1800_000) } });
  };
  const 全部话 = (summary: string, d: 数据) => [summary, String(d.说明 ?? ""), String(d.合计说明)].filter(Boolean);

  it.each([["两种币", true], ["一种币", false]])("12 个销售加未分配一行（%s）：说 12 个、另有未分配一行，不说 13 个", async (_n, 两币) => {
    if (两币) await 造人(12);
    else for (let i = 0; i < 12; i++) await 单({ 负责: (await prisma.user.create({ data: { email: `s${i}`, name: `销售${i}`, title: "", role: "SALES", password: "x" } })).id, 钱: (i + 1) * 1000, 币: "CNY" });
    await 没分配(500, "CNY");
    const { summary, d } = await 问({ groupBy: "sales" });
    expect(d.rows.some((r) => r.label.startsWith("未填/未分配"))).toBe(true);
    expect(d.rows).toHaveLength(两币 ? 25 : 13);
    expect(summary).toContain("12 个");
    expect(summary).toContain("另有未分配一行");
    expect(String(d.合计说明)).toContain("共 12 个，另有未分配一行");
    for (const 话 of 全部话(summary, d)) expect(话).not.toMatch(/13 ?[个行]|25 ?[个行]|只列了|只看了/);
    expect(d.总行数, "和「12 个」打架的总数不交给模型").toBeUndefined();
  });

  it("14 个销售加未分配：列前 12 个，未分配那行也列出来；合计含它", async () => {
    await 造人(14);
    await 没分配(500, "CNY");
    const { summary, d } = await 问({ groupBy: "sales" });
    expect([d.共几项, d.已列几项]).toEqual([14, 12]);
    expect(d.rows).toHaveLength(25);
    expect(String(d.合计说明)).toContain("共 14 个，只列了前 12 个，另有未分配一行");
    expect(String(d.说明)).toContain("共14个，只列了前12个，另有未分配一行");
    expect(d.分币种合计).toEqual(expect.arrayContaining([{ 币种: "CNY", 合计: 105_500 }]));
    for (const 话 of 全部话(summary, d)) expect(话).not.toMatch(/15 ?个|29 ?[个行]|13 ?个/);
  });

  it("只有未分配、两种币：不说「共 0 个」", async () => {
    await 没分配(500, "CNY");
    await 没分配(5, "USD");
    const { summary, d } = await 问({ groupBy: "sales" });
    expect(d.rows).toHaveLength(2);
    for (const 话 of 全部话(summary, d)) { expect(话).not.toMatch(/\b0 个/); expect(话).toContain("未分配"); }
  });

  it("两种币 14 人：交给模型的材料里没有「28 行 / 28 个」", async () => {
    await 造人(14);
    const { summary, d } = await 问({ groupBy: "sales" });
    expect(d.总行数).toBeUndefined();
    for (const 话 of 全部话(summary, d)) expect(话).not.toMatch(/28 ?[个行]/); // 「共 28 笔」是单数，不算
  });

  it("首页 AI 走完整一轮：交给最终回答的材料里是「共 14 个」，没有「共 28 个」", async () => {
    await 造人(14);
    const { runAgent } = await import("@/lib/agent/run");
    await runAgent({ question: "每个销售签约金额分别多少？", user: { id: 老板, name: "老板" }, b: b as never });
    expect(轮.回答.length).toBeGreaterThan(0);
    expect(轮.回答.at(-1)).toContain("共 14 个，只列了前 12 个");
    expect(轮.回答.at(-1)).not.toMatch(/共 ?28 ?个/);
  });
});
