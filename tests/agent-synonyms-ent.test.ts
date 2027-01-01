/** T-1827：麦麦找话会换说法。企业版一组词（外贸、工厂设备），别的版本照旧。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { TOOLS } from "@/lib/agent/tools";
import { 扩同义词 } from "@/lib/agent/synonyms";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 时 = (i: number) => new Date(1_700_020_000_000 + i * 60_000);
let 我: string, 客: string;
type 出 = { 总数: number; 记录: { 内容: string }[]; 搜的词: string[] };
const 搜 = async (keyword: string) =>
  (await TOOLS.find((t) => t.name === "search_followups")!.run({ keyword }, { userId: 我, userName: "甲", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] })).data as 出;
const 内容 = async (k: string) => (await 搜(k)).记录.map((r) => r.内容).sort();
const 记 = (...话: string[]) =>
  prisma.followUp.createMany({ data: 话.map((content, i) => ({ customerId: 客, ownerId: 我, type: "PHONE", title: "", content, status: "已完成", occurredAt: 时(i) })) });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  我 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "销售", role: "SALES", password: "x" } })).id;
  客 = (await prisma.customer.create({ data: { name: "张三", phone: "13800000001", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 我 } })).id;
});
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => { await prisma.$disconnect(); });

describe("企业版换说法", () => {
  it("搜「账期」找得到「三成定金」", async () => {
    await 记("对方说三成定金", "聊了天气");
    expect(await 内容("账期")).toEqual(["对方说三成定金"]);
  });

  it("搜「PI」找得到形式发票和整词 pi，找不到 pipeline、copied", async () => {
    await 记("形式发票发过去了", "pi已确认", "pipeline 要换", "copied the file");
    const r = await 搜("PI");
    expect(r.记录.map((x) => x.内容).sort()).toEqual(["pi已确认", "形式发票发过去了"]);
    expect(r.总数).toBe(2);
  });

  it("换说法带出的缩写也按整词：搜「账期」不带出 settle", async () => {
    await 记("走 T/T 付", "LC 开证中", "we will settle it");
    expect(await 内容("账期")).toEqual(["LC 开证中", "走 T/T 付"].sort());
  });

  it("搜「试课」只搜原词", () => {
    expect(扩同义词("试课", true)).toEqual(["试课"]);
  });

  it("词套词挑长的那组，分开的两组都扩", () => {
    expect(扩同义词("形式发票", true)).not.toContain("开票");
    const w = 扩同义词("定金发票", true);
    expect(w[0]).toBe("定金发票");
    expect(w).toContain("账期");
    expect(w).toContain("开票");
  });

  it("缩写大小写不分、按整词认组", () => {
    expect(扩同义词("pi", true)).toContain("形式发票");
    expect(扩同义词("pipe", true)).toEqual(["pipe"]);
  });

  it("超过能列的条数：原词的先列", async () => {
    await 记("账期要谈", ...Array.from({ length: 16 }, (_, i) => `定金第${i}次`));
    const r = await 搜("账期");
    expect(r.总数).toBe(17);
    expect(r.记录[0].内容).toBe("账期要谈");
  });

  it("表里没有的词只搜它自己", () => {
    expect(扩同义词("上岸率", true)).toEqual(["上岸率"]);
  });
});

describe("别的版本照旧", () => {
  it("搜「预算」和原来一样", () => {
    expect(扩同义词("预算")).toEqual(["预算", "费用", "学费", "价格", "多少钱", "报价"]);
    expect(扩同义词("预算", false)).toEqual(扩同义词("预算"));
  });
});
