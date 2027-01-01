/** T-1827：麦麦找话会换说法。企业版一组词（外贸、工厂设备），别的版本照旧。 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { TOOLS } from "@/lib/agent/tools";
import { 扩同义词 } from "@/lib/agent/synonyms";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";

/** 缩写要先捞出来再按整词筛（T-1827 二）：记下捞的那一步实际读出了什么 */
const 捞的 = vi.hoisted(() => [] as { 最多: number; 行: { content: string | null }[] }[]);
vi.mock("@/lib/agent/synonyms", async (原) => {
  const m = await 原<typeof import("@/lib/agent/synonyms")>();
  const 词条件: typeof m.词条件 = (词们, 企, 捞) =>
    m.词条件(词们, 企, async (或, 最多, 跳过) => { const 行 = await 捞(或, 最多, 跳过); 捞的.push({ 最多, 行 }); return 行; });
  return { ...m, 词条件 };
});

const 时 = (i: number) => new Date(1_700_020_000_000 + i * 60_000);
let 我: string, 客: string;
type 出 = { 总数: number; 记录: { 内容: string }[]; 搜的词: string[] };
const 搜 = async (keyword: string) =>
  (await TOOLS.find((t) => t.name === "search_followups")!.run({ keyword }, { userId: 我, userName: "甲", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] })).data as 出;
const 内容 = async (k: string) => (await 搜(k)).记录.map((r) => r.内容).sort();
const 记 = (...话: string[]) =>
  prisma.followUp.createMany({ data: 话.map((content, i) => ({ customerId: 客, ownerId: 我, type: "PHONE", title: "", content, status: "已完成", occurredAt: 时(i) })) });

beforeEach(async () => {
  捞的.length = 0;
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

  it("「成交」连签约、下单一起找；转介绍、退费两组也在", async () => {
    await 记("上周签约了", "已下单", "聊了天气");
    expect(await 内容("成交")).toEqual(["上周签约了", "已下单"].sort());
    expect(扩同义词("转介绍", true)).toEqual(["转介绍", "推荐"]);
    expect(扩同义词("退款", true)).toEqual(["退款", "退费"]);
  });

  it("表里没有的词只搜它自己", () => {
    expect(扩同义词("上岸率", true)).toEqual(["上岸率"]);
  });
});

const 说明 = "缩写只搜了最近 900 条";
const 全搜 = (keyword: string) =>
  TOOLS.find((t) => t.name === "search_followups")!.run({ keyword }, { userId: 我, userName: "甲", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });

describe("缩写先捞有上限", () => {
  it("命中 2000 条：只读最近 900 条，结果里说明", async () => {
    await 记(...Array.from({ length: 2000 }, (_, i) => `PI 第${i}次`));
    const r = await 全搜("PI");
    expect(捞的).toHaveLength(1);
    expect(捞的[0].行).toHaveLength(901);
    expect(捞的[0].行[0].content).toBe("PI 第1999次");
    expect((r.data as 出).总数).toBe(900);
    expect(r.summary).toContain(说明);
    expect(r.data).toMatchObject({ 缩写说明: 说明 });
  });

  it.each([[900, false], [901, true]])("命中刚好 %i 条：不漏，还有更早的才说明", async (n, 有) => {
    await 记(...Array.from({ length: n }, (_, i) => `PI 第${i}次`));
    const r = await 全搜("PI");
    expect((r.data as 出).总数).toBe(900);
    expect(r.summary.includes("缩写只搜了")).toBe(有);
  });

  it("碰巧含这两个字母的占满一批：接着往前翻，老的整词照样找得到", async () => {
    await 记(...Array.from({ length: 20 }, (_, i) => `PI 第${i}次`), ...Array.from({ length: 950 }, () => "copied the file"));
    const r = await 全搜("PI");
    expect((r.data as 出).总数).toBe(20);
    expect(r.summary).not.toContain("缩写只搜了");
  });

  it("命中 10 条：没有说明", async () => {
    await 记(...Array.from({ length: 10 }, (_, i) => `PI 第${i}次`));
    const r = await 全搜("PI");
    expect(r.summary).not.toContain(说明);
    expect(r.data).not.toHaveProperty("缩写说明");
  });

  it("缩写捞满了，老记录写「三成定金」照样搜得到", async () => {
    await 记("对方说三成定金", ...Array.from({ length: 950 }, (_, i) => `TT 第${i}次`));
    const r = await 全搜("账期");
    expect((r.data as 出).总数).toBe(901);
    expect(r.summary).toContain(说明);
  });

  it("看不到的记录，捞的那步就不读", async () => {
    invalidateSettingsCache();
    忘掉企业版范围();
    await setSetting("business", { projectMode: true });
    await setSetting(规则.按组织看客户.key, true);
    const 乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "销售", role: "SALES", password: "x" } })).id;
    await prisma.entMember.createMany({ data: [{ userId: 我, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
    invalidateSettingsCache();
    忘掉企业版范围();
    await 记("我的 PI");
    const 别人的 = (await prisma.customer.create({ data: { name: "李四", phone: "13800000002", salesOwnerId: 乙 } })).id;
    const 乙项目 = await prisma.project.create({ data: { name: "乙的项目", customerId: 客, ownerId: 乙, creatorId: 乙, phase: "商机", node: "明确需求" } });
    const 别记 = (customerId: string, content: string) => prisma.followUp.create({ data: { customerId, ownerId: 乙, type: "PHONE", title: "", content, occurredAt: 时(5) } });
    await 别记(别人的, "别人客户的 PI");
    const f = await 别记(客, "同事项目上的 PI");
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 乙项目.id, node: "明确需求" } });
    await 以谁的身份(我, () => 全搜("PI"));
    expect(捞的[0].行.map((x) => x.content)).toEqual(["我的 PI"]);
    忘掉企业版范围();
  });
});

describe("别的版本照旧", () => {
  it("搜「预算」和原来一样", () => {
    expect(扩同义词("预算")).toEqual(["预算", "费用", "学费", "价格", "多少钱", "报价"]);
    expect(扩同义词("预算", false)).toEqual(扩同义词("预算"));
  });
});
