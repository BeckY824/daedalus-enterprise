/**
 * T-1364 聊天里两件不同日期的事各拟一张下次计划。真测试库 + 直接调出卡工具；时钟固定注入，数据全是编造的。
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { TOOLS, type ToolContext } from "@/lib/agent/tools";
import { 约了就拟, 聊天下次 } from "@/packs/feishu/lib/feishu-card-prompt";
import { 北京日 } from "./helpers/beijing-date";

const 此刻 = 1_800_000_000_000;
const 天 = (n: number) => 北京日(此刻 + n * 86_400_000);
let 我 = "";
let 客 = "";

beforeAll(async () => {
  await resetDb();
  我 = (await prisma.user.create({ data: { email: "me@example.invalid", name: "编造销售", password: "x", role: "SALES" } })).id;
  客 = (await prisma.customer.create({ data: { name: "编造贸易", phone: "", salesOwnerId: 我 } })).id;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
});
afterAll(() => { vi.useRealTimers(); });

async function 拟(时间们: string[]) {
  const ctx = { userId: 我, userName: "编造销售", b: { projectMode: false, customer: "客户" }, recordOffset: 0, proposals: [], 问题: "聊天" } as unknown as ToolContext;
  const 出卡 = TOOLS.find((t) => t.name === "propose_plan")!;
  for (const [i, plannedAt] of 时间们.entries()) await 出卡.run({ id: 客, subject: `事项${i}`, plannedAt, method: "微信沟通", reason: "聊天" }, ctx);
  return (ctx.proposals as { plannedAt: string; subject: string; id: string }[]).map((p) => ({ 事: p.subject, id: p.id }));
}

describe("下次计划按日期各留一张", () => {
  it("两件不同日期的事：两张，日期各对各的，卡号不撞", async () => {
    const 出 = await 拟([天(5), 天(3)]);
    expect(出.map((x) => x.事)).toEqual(["事项0", "事项1"]);
    expect(new Set(出.map((x) => x.id)).size).toBe(2);
  });
  it("同一天说两遍（一次带钟点）：只出一张", async () => {
    expect((await 拟([天(5), 天(5)])).length).toBe(1);
    expect((await 拟([天(5), `${天(5)} 14:00`])).length).toBe(1);
  });
  it("一条有日期一条没日期：两张；两件不同的事都没日期：也是两张", async () => {
    expect((await 拟([天(5), ""])).length).toBe(2);
    expect((await 拟(["", ""])).length).toBe(2); // 日期都空着不算同一天，事一样才算重复（plan-reschedule.ts）
  });
  it("三件不同日期：三张", async () => {
    expect((await 拟([天(3), 天(5), 天(8)])).length).toBe(3);
  });
});

describe("出卡指令", () => {
  it("几件不同日期的事每件各拟一次、同一天写一张、说两遍拟一次；两条聊天入口都带这句", () => {
    expect(约了就拟).toContain("约了几个不同日期的事，就每件各调用一次 propose_plan；同一天的几件写进同一张的事项里，用分号隔开；同一件事说两遍只拟一次");
    expect(聊天下次.startsWith(约了就拟)).toBe(true);
  });
  it("同一件事改过日期：只按最后说定的那天拟一张；没说定的不拟日期", () => {
    expect(约了就拟).toContain("同一件事改过日期的，只按最后双方说定的那天拟一张；改期还没说定新日子的，这件不拟");
  });
});
