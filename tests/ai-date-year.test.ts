import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 给AI日期 } from "@/lib/ai-date";
import { formatTimeline } from "@/lib/ai-context";
import { dayjs } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { TOOLS } from "@/lib/agent/tools";
import { 跟进日 } from "@/components/RecordPeek";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 去过期日子 } from "@/lib/agent/past-day";
import { resetDb } from "./reset";

const 起 = new Date(1_700_000_000_000); // 注入的固定时钟
const 元旦 = dayjs(起).add(1, "year").startOf("year"); // 北京时间次年 1 月 1 日零点
const 现在 = 元旦.add(1, "day").add(9, "hour").toDate();
const 去年末 = 元旦.subtract(10, "hour");
const 年 = 元旦.year();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
});
afterEach(() => vi.useRealTimers());

describe("给模型看的日期：不是今年的带年份", () => {
  it("今年照旧月-日；去年、明年写全", () => {
    expect(给AI日期(元旦.add(40, "day").toDate())).toBe("02-10");
    expect(给AI日期(去年末.toDate())).toBe(`${年 - 1}-12-31`);
    expect(给AI日期(元旦.add(1, "year").toDate())).toBe(`${年 + 1}-01-01`);
  });

  it("带钟点、只有日期的串（截止日、计划日）同一规则", () => {
    expect(给AI日期(去年末.toDate(), { 钟点: true })).toBe(`${年 - 1}-12-31 14:00`);
    expect(给AI日期(`${年}-01-05 08:30`, { 钟点: true })).toBe("01-05 08:30");
    expect(给AI日期(`${年 - 1}-12-31`)).toBe(`${年 - 1}-12-31`);
    expect(给AI日期(`${年}-01-05`)).toBe("01-05");
  });

  it("今年按北京日算：北京元旦零点前后一分钟分属两年", () => {
    const 前 = 元旦.subtract(1, "minute").toDate(), 后 = 元旦.add(1, "minute").toDate();
    expect([给AI日期(前, { 今: 后 }), 给AI日期(后, { 今: 后 })]).toEqual([`${年 - 1}-12-31`, "01-01"]);
    expect([给AI日期(前, { 今: 前 }), 给AI日期(后, { 今: 前 })]).toEqual(["12-31", `${年}-01-01`]);
  });

  it("时间线：去年的那条带年份，今年的不带，编号照旧", () => {
    const 行 = formatTimeline([
      { type: "PHONE", content: "新", occurredAt: 元旦.add(1, "day").toDate() },
      { type: "PHONE", content: "旧", occurredAt: 去年末.toDate() },
    ], { numbered: true }).split("\n");
    expect(行[0]).toMatch(/^\[1\] 01-02 /);
    expect(行[1].startsWith(`[2] ${年 - 1}-12-31 `)).toBe(true);
  });

  it("搜客户工具：去年的上次跟进带年份，今年的只写月-日；界面小卡认得两种", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    const u = await prisma.user.create({ data: { email: "s@x", name: "编的销售", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    for (const [name, lastFollowAt] of [["编的旧客户", 去年末.toDate()], ["编的新客户", 元旦.add(1, "day").toDate()]] as const)
      await prisma.customer.create({ data: { name, phone: "", salesOwnerId: u.id, lastFollowAt } });
    const r = await 以谁的身份(u.id, () =>
      TOOLS.find((t) => t.name === "search_customers")!.run({ query: "编的" }, { userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never));
    vi.unstubAllEnvs();
    const 给 = Object.fromEntries((r.data as { customers: { name: string; lastFollowAt: string }[] }).customers.map((c) => [c.name, c.lastFollowAt]));
    expect(给).toEqual({ 编的旧客户: `${年 - 1}-12-31`, 编的新客户: "01-02" });
    expect([跟进日(给.编的旧客户, 年), 跟进日(给.编的新客户, 年)]).toEqual([`${年 - 1}-12-31`, "01-02"]);
  });

  it("计划日期早于今天的提醒：去年的带年份，今年的只写月-日", () => {
    const 注 = (plannedAt: string) => 去过期日子({ kind: "add_plan", plannedAt }, dayjs(现在)).注;
    expect(注(`${年 - 1}-12-31`)).toContain(`计划日期 ${年 - 1}-12-31 早于今天`);
    expect(注(`${年}-01-01`)).toContain("计划日期 01-01 早于今天");
  });

  it("各出口不再自己写不带年的日期；引用小卡、找卡点的日期只给界面，照旧", () => {
    const 剩 = (p: string) => readFileSync(p, "utf8").split("\n").filter((l) => l.includes('"MM-DD')).length;
    expect({
      工具: 剩("src/lib/agent/tools.ts"), 总结: 剩("src/app/(app)/customers/[id]/ai.ts"), 卡点: 剩("src/app/(app)/customers/[id]/stuck-ai.ts"),
      速览: 剩("src/lib/agent/prebrief.ts"), 自动填: 剩("src/lib/agent/autofilled-note.ts"), 邀请: 剩("src/packs/channels/ui/ai.ts"), 时间线: 剩("src/lib/ai-context.ts"),
    }).toEqual({ 工具: 1, 总结: 1, 卡点: 1, 速览: 0, 自动填: 0, 邀请: 0, 时间线: 0 });
  });
});
