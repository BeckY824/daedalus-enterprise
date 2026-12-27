/**
 * T-1058 后半：多合同开着时，首页 AI 按「合同金额」筛选 / 排序用合同合计（不再是项目上那一格）。
 * 测试数据都是编的；不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import dayjs from "dayjs";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 合同金额筛选说明 } from "@/lib/agent/query-contract-note";

type 人 = { id: string; name: string };
let 销售: 人, 别的销售: 人, 市管: 人, 客户id = "";
const 造人 = async (key: string, name: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name };
};
const 造单 = async (名: string, 格: number, 合同们: [number, string?][] = [], 改: { ownerId?: string; creatorId?: string; currency?: string } = {}) => {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 格, currency: "CNY", contractAmount: 格, contractCurrency: "CNY", ...改 } });
  for (const [amount, currency = "CNY"] of 合同们) await prisma.entProjectContract.create({ data: { projectId: p.id, kind: "主合同", amount, currency, status: "生效" } });
  return p;
};
const 开 = async (多合同: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("multi-contract", 多合同); };

type 回 = { summary: string; data: { 查询?: string; 总数?: number; error?: string; 结果?: Record<string, unknown>[]; 订单金额合计?: Record<string, number>; 币种说明?: string; 分组?: Record<string, unknown>[] } };
const 查 = (me: 人, 参: Record<string, unknown>) => 以谁的身份(me.id, () =>
  TOOLS.find((t) => t.name === "query_records")!.run({ 表: "项目", ...参 }, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as Promise<回>;
const 名们 = (r: 回) => (r.data.结果 ?? []).map((x) => x[Object.keys(x).find((k) => k.includes("名"))!] as string);
const 金额条 = (运算: string, 值: number) => [{ 字段: "合同金额", 运算, 值 }];
const 降序 = { 字段: "合同金额", 降序: true };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "测试销售甲", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "sales");
  市管 = await 造人("mk", "测试市管", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  await 造单("编造单甲", 100, [[100], [25]]); // 合计 125
  await 造单("编造单乙", 200); // 没合同行 = 那一格 200
  await 造单("编造单丙", 500, [[50]]); // 合计 50
  await 开(true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("按合同合计筛选和排序", () => {
  it("大于 / 小于按合计；总数、订单金额合计跟着筛完的走；不再出说明句", async () => {
    const 大 = await 查(销售, { 条件: 金额条("大于", 120) });
    expect(名们(大).sort()).toEqual(["编造单乙", "编造单甲"]);
    expect(大.data.总数).toBe(2);
    expect(大.data.订单金额合计).toEqual({ CNY: 325 });
    expect(大.data.查询).not.toContain(合同金额筛选说明);
    expect(大.data.币种说明).toBeUndefined();
    const 小 = await 查(销售, { 条件: 金额条("小于", 120) });
    expect(名们(小)).toEqual(["编造单丙"]);
    expect((await 查(销售, { 条件: 金额条("等于", 125) })).data.总数).toBe(1);
  });
  it("排序按合计；取的行数少于命中数时总数仍对；只数个数也对", async () => {
    expect(名们(await 查(销售, { 排序: 降序 }))).toEqual(["编造单乙", "编造单甲", "编造单丙"]);
    const 一 = await 查(销售, { 条件: 金额条("大于", 60), 排序: { 字段: "合同金额", 降序: false }, 取: 1 });
    expect(名们(一)).toEqual(["编造单甲"]);
    expect(一.data.总数).toBe(2);
    expect((await 查(销售, { 条件: 金额条("大于", 60), 只计数: true })).data.总数).toBe(2);
  });
  it("分组：按别的字段分组照筛过的数；按合同金额分组走老路、说明句还在", async () => {
    const 按进程 = await 查(销售, { 条件: 金额条("大于", 120), 分组: "节点" });
    expect(按进程.data.总数).toBe(2);
    expect(按进程.data.分组!.map((g) => g.条数)).toEqual([2]);
    expect(按进程.data.查询).not.toContain(合同金额筛选说明);
    const 按额 = await 查(销售, { 条件: 金额条("大于", 120), 分组: "合同金额" });
    expect(按额.data.查询).toContain(合同金额筛选说明);
  });
  it("看不到的项目不出现；只因创建人看得到的不能按金额筛", async () => {
    await 造单("编造单丁", 999, [[999]], { ownerId: 别的销售.id, creatorId: 别的销售.id });
    expect(名们(await 查(销售, { 条件: 金额条("大于", 120) }))).not.toContain("编造单丁");
    await 造单("编造单戊", 1, [[888]], { ownerId: 别的销售.id, creatorId: 市管.id });
    忘掉企业版范围();
    expect((await 查(市管, {})).data.总数).toBeGreaterThan(0);
    expect(名们(await 查(市管, { 条件: 金额条("大于", 500) }))).not.toContain("编造单戊");
  });
  it("两种币种时带分币种说明", async () => {
    await 造单("编造单己", 1, [[300, "USD"]]);
    const r = await 查(销售, { 条件: 金额条("大于", 120) });
    expect(r.data.币种说明).toContain("分币种");
    expect(r.data.订单金额合计).toEqual({ CNY: 325, USD: 300 });
  });
  it("候选上千条不报变量上限", async () => {
    await prisma.project.createMany({ data: Array.from({ length: 1200 }, (_, i) => ({ id: `bulk${i}`, name: `批量单${i}`, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 150, currency: "CNY", contractAmount: 150, contractCurrency: "CNY" })) });
    const r = await 查(销售, { 条件: 金额条("大于", 120), 排序: 降序, 取: 5 });
    expect(r.data.error).toBeUndefined();
    expect(r.data.总数).toBe(1202);
    expect(r.data.订单金额合计).toEqual({ CNY: 180325 });
    expect(名们(r)[0]).toBe("编造单乙");
  });
  it("问题里说了币种：按合同合计的主币种筛，不按商机那一格", async () => {
    await 造单("编造单己", 1, [[300, "USD"]]); // 商机 CNY、合同 USD
    await 造单("编造单庚", 1, [[300]], { currency: "USD" }); // 商机 USD、合同 CNY
    const 条 = (运算: string, 值?: unknown) => [...金额条("大于", 250), { 字段: "币种", 运算, 值 }];
    const 美 = await 查(销售, { 条件: 条("等于", "USD") });
    expect(名们(美)).toEqual(["编造单己"]);
    expect(美.data.总数).toBe(1);
    expect(美.data.订单金额合计).toEqual({ USD: 300 });
    const 人 = await 查(销售, { 条件: 条("等于", "CNY") });
    expect(名们(人)).toEqual(["编造单庚"]);
    expect(人.data.订单金额合计).toEqual({ CNY: 300 });
    expect(名们(await 查(销售, { 条件: 条("不等于", "CNY") }))).toEqual(["编造单己"]);
    expect(名们(await 查(销售, { 条件: 条("属于", ["USD"]) }))).toEqual(["编造单己"]);
    expect(名们(await 查(销售, { 条件: 条("包含", "us") }))).toEqual(["编造单己"]);
    expect((await 查(销售, { 条件: 条("非空"), 只计数: true })).data.总数).toBe(2);
    expect((await 查(销售, { 条件: 条("为空"), 只计数: true })).data.总数).toBe(0);
  });
  it("只有币种条件、或同时有商机金额条件时，币种仍是商机那一格；关着不变", async () => {
    await 造单("编造单己", 1, [[300, "USD"]]);
    const 美 = { 字段: "币种", 运算: "等于", 值: "USD" };
    expect((await 查(销售, { 条件: [美], 只计数: true })).data.总数).toBe(0);
    expect((await 查(销售, { 条件: [...金额条("大于", 250), 美, { 字段: "商机金额", 运算: "大于", 值: 0 }] })).data.总数).toBe(0);
    await 开(false);
    expect((await 查(销售, { 条件: [{ 字段: "合同金额", 运算: "大于", 值: 0 }, 美] })).data.总数).toBe(0);
  });
  it("没填合同金额的项目：币种条件退回项目上的币种", async () => {
    await prisma.project.create({ data: { name: "编造单辛", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", currency: "USD" } });
    const r = await 查(销售, { 条件: [{ 字段: "合同金额", 运算: "为空" }, { 字段: "币种", 运算: "等于", 值: "USD" }] });
    expect(名们(r)).toEqual(["编造单辛"]);
  });
  it("命中的全是外币时带币种说明（只计数也带）", async () => {
    await 造单("编造单己", 1, [[300, "USD"]]);
    const r = await 查(销售, { 条件: 金额条("大于", 250), 只计数: true });
    expect(r.data.总数).toBe(1);
    expect(r.data.币种说明).toContain("币种是 USD");
  });
  it("有别的币种没参加比较时带币种说明，查不到也带", async () => {
    await 造单("编造单壬", 1, [[90], [5000, "USD"]]);
    const r = await 查(销售, { 条件: 金额条("大于", 250) });
    expect(r.data.总数).toBe(0);
    expect(r.data.币种说明).toContain("USD");
  });
  it("金额被藏的人：币种条件和说明都带不出看不到的项目", async () => {
    await 造单("编造单戊", 1, [[888, "USD"], [9]], { ownerId: 别的销售.id, creatorId: 市管.id });
    忘掉企业版范围();
    for (const 币 of ["USD", "CNY"]) {
      const r = await 查(市管, { 条件: [...金额条("大于", 500), { 字段: "币种", 运算: "等于", 值: 币 }] });
      expect(名们(r)).not.toContain("编造单戊");
      expect(r.data.币种说明).toBeUndefined();
    }
  });
  it("平台单条件、签订日期条件和合同金额、币种同时用", async () => {
    await 写能力开关("finance-board", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    const 平 = await 造单("编造单平", 1, [[300, "USD"]]);
    await prisma.entProjectFinance.create({ data: { projectId: 平.id, platformOrder: true } });
    await 造单("编造单癸", 1, [[400, "USD"]]);
    const 条 = [...金额条("大于", 250), { 字段: "币种", 运算: "等于", 值: "USD" }];
    const 账 = await 查(销售, { 条件: [...条, { 字段: "是否尾款结清", 运算: "等于", 值: false }] });
    expect(账.data.error).toBeUndefined();
    expect(名们(账)).toEqual(["编造单癸"]);
    const 签 = await 查(销售, { 条件: [...条, { 字段: "备注", 运算: "包含", 值: "签订日期" }] });
    expect(签.data.总数).toBe(0);
    expect((签.data as Record<string, unknown>).按其余条件订单备注没登记签订日期的笔数).toBe(2);
  });
  it("只按合同金额排序、说了币种：按合同的主币种筛；按商机金额排序或关着时照旧", async () => {
    await 造单("编造单己", 1, [[300, "USD"]]); // 商机 CNY、合同 USD
    await 造单("编造单庚", 2, [[900]], { currency: "USD" }); // 商机 USD、合同 CNY
    const 币 = (值: string) => [{ 字段: "币种", 运算: "等于", 值 }];
    const 美 = await 查(销售, { 条件: 币("USD"), 排序: 降序 });
    expect(名们(美)).toEqual(["编造单己"]);
    expect(美.data.订单金额合计).toEqual({ USD: 300 });
    const 人 = await 查(销售, { 条件: 币("CNY"), 排序: 降序 });
    expect(名们(人)).toEqual(["编造单庚", "编造单乙", "编造单甲", "编造单丙"]);
    expect(名们(await 查(销售, { 条件: 币("USD"), 排序: { 字段: "商机金额", 降序: true } }))).toEqual(["编造单庚"]);
    await 开(false);
    expect(名们(await 查(销售, { 条件: 币("USD"), 排序: 降序 }))).toEqual(["编造单庚"]);
  });
  it("用到合同金额又按币种分组：按合同的主币种数", async () => {
    await 造单("编造单己", 1, [[300, "USD"]]);
    const r = await 查(销售, { 条件: 金额条("大于", 250), 分组: "币种" });
    expect(r.data.总数).toBe(1);
    expect(r.data.分组).toEqual([{ 币种: "USD", 条数: 1 }]);
  });
  it("币种说明只看命中的单：没命中的混币单不提", async () => {
    await 造单("编造单壬", 1, [[90], [5000, "USD"]]);
    const r = await 查(销售, { 条件: 金额条("大于", 120) });
    expect(r.data.总数).toBe(2);
    expect(r.data.币种说明).toBeUndefined();
  });
  it("登记了签订日期的应当命中，没登记的另数", async () => {
    const 日 = dayjs().subtract(30, "day").format("YYYY-MM-DD");
    const p = await 造单("编造单子", 1, [[300, "USD"]]);
    await prisma.project.update({ where: { id: p.id }, data: { remark: `签订日期：${日}` } });
    await 造单("编造单丑", 1, [[400, "USD"]]);
    const r = await 查(销售, { 条件: [...金额条("大于", 250), { 字段: "币种", 运算: "等于", 值: "USD" }, { 字段: "备注", 运算: "包含", 值: "签订日期" }] });
    expect(名们(r)).toEqual(["编造单子"]);
    expect(r.data.订单金额合计).toEqual({ USD: 300 });
    expect((r.data as Record<string, unknown>).按其余条件订单备注没登记签订日期的笔数).toBe(1);
  });
  it("关着：仍按项目上那一格，不出说明", async () => {
    await 开(false);
    const r = await 查(销售, { 条件: 金额条("大于", 120), 排序: 降序 });
    expect(名们(r)).toEqual(["编造单丙", "编造单乙"]);
    expect(r.data.查询).not.toContain(合同金额筛选说明);
    expect(r.data.币种说明).toBeUndefined();
  });
});
