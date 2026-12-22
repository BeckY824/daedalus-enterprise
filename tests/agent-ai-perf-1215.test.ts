/**
 * 1215A-03 首页 AI 业绩回答改准（E-1302 / E-1303 四题）。数据全是编造的，期望值跟输入走，时间只用相对「现在」的天数差。
 *  ① 签约金额 / 单数写清「按点进订单那天、用哪个金额」，不说成签约日期
 *  ② 追问「怎么来的」（listParts）列出组成这个数的那几笔，加起来等于总数
 *  ③ 订单备注没登记签订日期的单独报笔数
 *  ④ 只看了一部分写明看了几笔、不下全部结论（query_metric 12 行、组成 30 笔、query_records 取数）
 * 金额可见权限不变：只因创建人看得到的不给钱；客户对看不到的人不露名字。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
// 「别业务线的公海客户」判定：开关与组织搭起来太重，这里只借它的出口，由用例指定哪些客户算别线
const 别线们 = new Set<string>();
vi.mock("@/lib/enterprise/pool-line-view", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/pool-line-view")>();
  return { ...m, 别线公海只给名: async (u: string, ids: readonly string[]) => (别线们.size ? new Set(ids.filter((i) => 别线们.has(i))) : m.别线公海只给名(u, ids)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 规则 } from "@/lib/enterprise/rules";
import { 备注签订日期, 签约口径说明 } from "@/lib/report-query";
import { 工具结果字数上限 } from "@/lib/agent/records-reply";
import { dayjs } from "@/lib/utils";

type 人 = { id: string; name: string };
let 市场: 人, 乙: 人, 丙: 人, 经理: 人, 总管理: 人;
let 客户乙: string;
let 客户丙: string;

async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never),
  );
type 组成行 = { 项目: string; 客户: string; 负责人: string; 算在哪天: string; 金额?: number | null; 币种?: string | null; 预计成交日期: string | null; 订单备注签订日期: string };
type 数据 = Record<string, unknown> & {
  rows: { label: string; value: number; currency?: string }[]; 总行数: number; 说明?: string; 口径?: string; 总笔数?: number;
  订单备注没登记签订日期的笔数?: number; 订单备注登记了签订日期的笔数?: number; 进了订单但金额不计的笔数?: number;
  组成?: 组成行[]; 已列出?: number; 组成说明?: string; 怎么来的?: string;
};
const 数据of = (r: { data: unknown }) => r.data as 数据;
const 天前 = (n: number) => dayjs().subtract(n, "day").toDate();

/** 建一个已进订单的项目（商机 → 订单那条日志落在 n 天前） */
async function 建单(o: { 币种?: string; 名: string; 客户: string; 负责: string; 钱: number; 进订单天前: number; 备注?: string | null; 创建人?: string; 预计成交天前?: number; 结局?: string }) {
  const p = await prisma.project.create({
    data: {
      name: o.名, customerId: o.客户, ownerId: o.负责, creatorId: o.创建人 ?? o.负责, phase: "订单", node: "合同签订", currency: o.币种 ?? "CNY",
      amount: o.钱, contractAmount: o.钱, remark: o.备注 ?? null, ...(o.预计成交天前 != null ? { expectedDealAt: 天前(o.预计成交天前) } : {}), ...(o.结局 ? { result: o.结局 } : {}),
    } as never,
  });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", userId: o.负责, at: 天前(o.进订单天前) } as never });
  return p;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  市场 = await 造人("mk", "市场甲");
  乙 = await 造人("yi", "销售乙");
  丙 = await 造人("bing", "销售丙");
  经理 = await 造人("mgr", "经理");
  总管理 = await 造人("dir", "总管理甲");
  await prisma.entMember.createMany({
    data: [
      { userId: 市场.id, bizRole: "marketing_mgr" },
      { userId: 经理.id, bizRole: "sales_mgr" },
      { userId: 乙.id, bizRole: "sales", managerId: 经理.id },
      { userId: 丙.id, bizRole: "sales" },
      { userId: 总管理.id, bizRole: "director" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true); // 销售只看自己名下的客户，才有「客户对你不可见」
  invalidateSettingsCache();
  忘掉企业版范围();
  客户乙 = (await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000001", salesOwnerId: 乙.id } })).id;
  客户丙 = (await prisma.customer.create({ data: { name: "编造客户丙", phone: "13900000002", salesOwnerId: 丙.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); 别线们.clear(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("备注签订日期：认得出几种写法，没写 / 写不全的算没登记", () => {
  it("横杠、斜杠、年月日都认，补零；没有这一行 / 只有年月 / 空 都是 null", () => {
    // 日期串按相对「现在」的某一天拼，不写日历字面量
    const 某天 = dayjs().subtract(40, "day");
    const [年, 月, 日] = [某天.year(), 某天.month() + 1, 某天.date()];
    const 补 = (n: number) => String(n).padStart(2, "0");
    const 期望 = `${年}-${补(月)}-${补(日)}`;
    expect(备注签订日期(`合同号 X；签订日期：${年}-${月}-${日}；其他`)).toBe(期望);
    expect(备注签订日期(`签订日期:${年}/${补(月)}/${补(日)}`)).toBe(期望);
    expect(备注签订日期(`签订日期：${年}年${月}月${日}日`)).toBe(期望);
    expect(备注签订日期("只写了备注")).toBeNull();
    expect(备注签订日期(`签订日期：${年}-${补(月)}`)).toBeNull();
    expect(备注签订日期(`签订日期：${年}-13-45`)).toBeNull();
    expect(备注签订日期(null)).toBeNull();
    expect(备注签订日期("")).toBeNull();
  });
  it("口径说明不叫「签约日期」是系统里的一格，写明点进订单那天与哪个金额", () => {
    for (const 口 of ["预计成交金额", "结算优先"] as const) {
      const s = 签约口径说明(口);
      expect(s).toContain("按每个项目的「签约日期」算");
      expect(s).toContain("点进订单");
      expect(s).toContain("金额取");
    }
    expect(签约口径说明("预计成交金额")).toContain("预计成交金额");
    expect(签约口径说明("结算优先")).toContain("结算金额");
  });
});

describe("题 1：某人业绩——写清按哪天、哪个金额，没登记签订日期的单独报笔数", () => {
  beforeEach(async () => {
    await 建单({ 名: "单一", 客户: 客户乙, 负责: 乙.id, 钱: 100000, 进订单天前: 3, 备注: `签订日期：${dayjs().subtract(400, "day").format("YYYY-MM-DD")}`, 预计成交天前: 400 });
    await 建单({ 名: "单二", 客户: 客户乙, 负责: 乙.id, 钱: 40000, 进订单天前: 2, 预计成交天前: 500 });
    await 建单({ 名: "单三", 客户: 客户乙, 负责: 乙.id, 钱: 3000, 进订单天前: 1 });
  });

  it("三个角色问签约金额：口径、总笔数、没登记笔数都在，摘要里也写了", async () => {
    for (const me of [乙, 经理, 总管理]) {
      const r = await 跑("query_metric", { metric: "contract_amount", groupBy: "sales", from: null, to: null }, me);
      const d = 数据of(r);
      expect(d.口径).toContain("点进订单");
      expect(d.口径).toContain("按每个项目的「签约日期」算");
      expect(d.总笔数).toBe(3);
      expect(d.订单备注没登记签订日期的笔数).toBe(2);
      expect(d.订单备注登记了签订日期的笔数).toBe(1);
      expect(r.summary).toContain("按签约日期算，还没填的暂按点进订单那天");
      expect(r.summary).toContain("其中 3 单还没填，共 3 笔");
      expect(d.rows.find((x) => x.label === 乙.name)?.value).toBe(143000);
    }
  });

  it("签约单数同样带口径和没登记笔数；没给 listParts 时只提示怎么追问、不列明细", async () => {
    const d = 数据of(await 跑("query_metric", { metric: "contract_count", groupBy: null, from: null, to: null }, 总管理));
    expect(d.rows[0].value).toBe(3);
    expect(d.订单备注没登记签订日期的笔数).toBe(2);
    expect(d.组成).toBeUndefined();
    expect(String(d.怎么来的)).toContain("listParts");
  });

  it("不是签约指标（新增客户数）不带口径和没登记笔数", async () => {
    const d = 数据of(await 跑("query_metric", { metric: "customers_count", groupBy: null, from: null, to: null }, 总管理));
    expect(d.口径).toBeUndefined();
    expect(d.订单备注没登记签订日期的笔数).toBeUndefined();
  });
});

describe("题 2：追问「怎么来的」——列组成这个数的那几笔", () => {
  it("listParts：每笔带点进订单那天、金额、预计成交、签订日期；金额加起来等于总数", async () => {
    await 建单({ 名: "大单", 客户: 客户乙, 负责: 乙.id, 钱: 1768000, 进订单天前: 9, 预计成交天前: 800, 备注: "无登记" });
    await 建单({ 名: "中单", 客户: 客户乙, 负责: 乙.id, 钱: 500000, 进订单天前: 8, 预计成交天前: 20, 备注: `签订日期：${dayjs().subtract(20, "day").format("YYYY/M/D")}` });
    await 建单({ 名: "小单", 客户: 客户乙, 负责: 乙.id, 钱: 1200, 进订单天前: 7 });
    const d = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 总管理));
    const 组 = d.组成!;
    expect(组).toHaveLength(3);
    expect(d.已列出).toBe(3);
    expect(组.reduce((n, x) => n + (x.金额 ?? 0), 0)).toBe(d.rows.reduce((n, x) => n + x.value, 0));
    expect(组[0].项目).toBe("大单"); // 金额从大到小
    expect(组[0].算在哪天).toBe(dayjs().subtract(9, "day").format("YYYY-MM-DD"));
    expect(组[0].预计成交日期).toBe(dayjs().subtract(800, "day").format("YYYY-MM-DD"));
    expect(组[0].订单备注签订日期).toBe("没登记");
    expect(组[1].订单备注签订日期).toBe(dayjs().subtract(20, "day").format("YYYY-MM-DD"));
    expect(组[0].币种).toBe("CNY");
    expect(d.组成说明).toBeUndefined();
  });

  it("超过 30 笔：只列 30 笔并写明共多少笔，不说成全部", async () => {
    for (let i = 0; i < 31; i++) await 建单({ 名: `批量单${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 1000 + i, 进订单天前: 1 });
    const d = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 总管理));
    expect(d.总笔数).toBe(31);
    expect(d.组成).toHaveLength(30);
    expect(d.已列出).toBe(30);
    expect(d.组成说明).toContain("共31笔");
    expect(d.组成说明).toContain("不要把这30笔说成全部");
  });

  it("异常状态的单金额不计：不在金额组成里，另报「进了订单但金额不计」的笔数；单数照算", async () => {
    await 建单({ 名: "正常单", 客户: 客户乙, 负责: 乙.id, 钱: 700, 进订单天前: 2 });
    await 建单({ 名: "停滞单", 客户: 客户乙, 负责: 乙.id, 钱: 9000, 进订单天前: 2, 结局: "异常状态" });
    const 金额 = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 总管理));
    expect(金额.组成!.map((x) => x.项目)).toEqual(["正常单"]);
    expect(金额.进了订单但金额不计的笔数).toBe(1);
    const 单数 = 数据of(await 跑("query_metric", { metric: "contract_count", groupBy: null, from: null, to: null }, 总管理));
    expect(单数.总笔数).toBe(2);
  });
});

describe("金额可见权限不变", () => {
  it("只因创建人看得到的项目：金额不进合计、不进组成，笔数另报；负责人自己照给", async () => {
    await 建单({ 名: "转出的项目", 客户: 客户乙, 负责: 乙.id, 钱: 5000, 进订单天前: 2, 创建人: 市场.id });
    await 建单({ 名: "自己的项目", 客户: 客户乙, 负责: 市场.id, 钱: 300, 进订单天前: 2, 创建人: 市场.id });
    const 看 = async (me: 人) => 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, me));
    const 市 = await 看(市场);
    expect(市.rows.reduce((n, x) => n + x.value, 0)).toBe(300);
    expect(市.组成!.every((x) => x.金额 === 300)).toBe(true);
    expect(市.进了订单但金额不计的笔数).toBe(1);
    const 乙看 = await 看(乙);
    expect(乙看.rows.reduce((n, x) => n + x.value, 0)).toBe(5000); // 看得到的范围不变：只有自己负责的那笔，钱照给
    expect(乙看.进了订单但金额不计的笔数).toBeUndefined();
  });

  it("别人名下的单（销售看不到）：汇总和组成里都没有；总管理看得到，名字和钱照给", async () => {
    await 建单({ 名: "丙的单", 客户: 客户丙, 负责: 丙.id, 钱: 800, 进订单天前: 2 });
    const 乙看 = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 乙));
    expect(乙看.总笔数).toBe(0);
    expect(乙看.组成).toEqual([]);
    expect(JSON.stringify(乙看)).not.toContain("丙的单");
    const 总 = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 总管理));
    expect(总.组成![0].项目).toBe("丙的单");
    expect(总.组成![0].客户).toContain("编造客户丙");
    expect(总.组成![0].金额).toBe(800);
  });
});

describe("题 4：只看了一部分要写明", () => {
  it("query_metric 按销售分组超过 12 行：说明写「只列了前 12 行，共 N 行」，不下全部结论", async () => {
    for (let i = 0; i < 14; i++) {
      const u = await 造人(`s${i}`, `销售${i}`);
      const c = (await prisma.customer.create({ data: { name: `客户${i}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: u.id } })).id;
      await 建单({ 名: `单${i}`, 客户: c, 负责: u.id, 钱: 100 + i, 进订单天前: 1 });
    }
    const r = await 跑("query_metric", { metric: "contract_amount", groupBy: "sales", from: null, to: null }, 总管理);
    const d = 数据of(r);
    expect(d.rows).toHaveLength(12);
    expect(d.总行数).toBe(14);
    expect(d.说明).toContain("只列了数值最高的12行");
    expect(d.说明).toContain("共14行");
    expect(d.说明).toContain("不要拿这12行下「全部」的结论");
    expect(r.summary).toContain("只看了前12行，共14行");
  });

  it("query_records 取到的比总数少：data 里有「只看了一部分」写明几笔 / 共几笔；取全了就没有", async () => {
    for (let i = 0; i < 5; i++) await 建单({ 名: `项目${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 10, 进订单天前: 1 });
    const 少 = await 跑("query_records", { 表: "项目", 取: 2 }, 总管理);
    expect(数据of(少).只看了一部分).toContain("只取到前 2 条");
    expect(String(数据of(少).只看了一部分)).toContain("共 5 条");
    expect(少.summary).toContain("只看了前 2 条，共 5 条");
    const 全 = await 跑("query_records", { 表: "项目", 取: 20 }, 总管理);
    expect(数据of(全).只看了一部分).toBeUndefined();
  });

  it("query_records 的说明里写了业绩按项目的签约日期算、没填的暂按进订单那天（232 起不再说没有这一格）", async () => {
    const { query_records说明 } = await import("@/lib/agent/tools");
    expect(query_records说明(true)).not.toContain("没有「签约日期」这一格");
    expect(query_records说明(true)).toContain("按项目的「签约日期」算");
    expect(query_records说明(true)).toContain("只看了一部分");
  });
});

describe("返工 1：query_records 说的条数 = 模型真看到的条数，合计排在结果前", () => {
  const 长备注 = "合同备注".repeat(150);
  it("30 笔以上、备注很长：整份回答不超交给模型的字数上限；列出 = 文字说的条数；合计还在", async () => {
    let 总 = 0;
    for (let i = 0; i < 40; i++) { await 建单({ 名: `长备注单${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 1000 + i, 进订单天前: 1, 备注: 长备注 }); 总 += 1000 + i; }
    for (const me of [总管理, 乙]) {
      const r = await 跑("query_records", { 表: "项目", 条件: [{ 字段: "阶段", 运算: "等于", 值: "订单" }], 取: 50 }, me);
      const d = r.data as Record<string, unknown> & { 结果: unknown[] };
      const 行数 = d.结果.length;
      expect(JSON.stringify(d).length).toBeLessThanOrEqual(工具结果字数上限);
      expect(行数).toBeGreaterThan(0);
      expect(行数).toBeLessThan(40);
      expect(d.列出).toBe(行数);
      expect(String(d.只看了一部分)).toContain(`只取到前 ${行数} 条`);
      expect(String(d.只看了一部分)).toContain("共 40 条");
      expect(r.summary).toContain(`只看了前 ${行数} 条，共 40 条`);
      // 被切掉字数之后合计还在（排在「结果」前面）：这一家没开财务管理，按商机金额
      expect((d.订单金额合计 as Record<string, number>).CNY).toBe(总);
      expect(Object.keys(d).indexOf("订单金额合计")).toBeLessThan(Object.keys(d).indexOf("结果"));
      // 模型实际拿到的前 12000 字里，合计和最后一行都是完整的
      const 见 = JSON.stringify(d).slice(0, 工具结果字数上限);
      expect(见).toContain("订单金额合计");
      expect(JSON.parse(见)).toBeTruthy();
    }
  });
  it("放得下的不截：5 笔短备注全放，没有「只看了一部分」", async () => {
    for (let i = 0; i < 5; i++) await 建单({ 名: `短单${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 10, 进订单天前: 1 });
    const d = (await 跑("query_records", { 表: "项目", 取: 50 }, 总管理)).data as Record<string, unknown> & { 结果: unknown[] };
    expect(d.结果).toHaveLength(5);
    expect(d.只看了一部分).toBeUndefined();
  });
});

describe("返工 2：listParts 指定负责人，总数和组成都只算他", () => {
  beforeEach(async () => {
    for (let i = 0; i < 20; i++) {
      await 建单({ 名: `乙的单${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 100 + i, 进订单天前: 2 });
      await 建单({ 名: `丙的单${i}`, 客户: 客户丙, 负责: 丙.id, 钱: 500 + i, 进订单天前: 2 });
    }
  });
  it("两人各 20 笔：指定一人列满 20 笔，合计等于他那一行；另一人不出现", async () => {
    const d = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: "sales", from: null, to: null, listParts: true, 负责人: 乙.name }, 总管理));
    expect(d.负责人).toBe(乙.name);
    expect(d.总笔数).toBe(20);
    expect(d.组成).toHaveLength(20);
    expect(d.组成说明).toBeUndefined();
    const 他那行 = d.rows.find((x) => x.label === 乙.name)!.value;
    expect(d.组成!.reduce((n, x) => n + (x.金额 ?? 0), 0)).toBe(他那行);
    expect(d.rows.map((x) => x.label)).toEqual([乙.name]);
    expect(JSON.stringify(d)).not.toContain("丙的单");
    const 不分组 = 数据of(await 跑("query_metric", { metric: "contract_count", groupBy: null, from: null, to: null, listParts: true, 负责人: 丙.name }, 总管理));
    expect(不分组.rows[0].value).toBe(20);
    expect(不分组.总笔数).toBe(20);
  });
  it("查不到、重名、对不上几位：说清，不替人选；负责人配非签约指标也说清", async () => {
    const 无 = await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, 负责人: "查无此人" }, 总管理);
    expect(String(数据of(无).error)).toContain("没有叫「查无此人」的同事");
    await 造人("yi2", 乙.name);
    const 重 = await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, 负责人: 乙.name }, 总管理);
    expect(String(数据of(重).error)).toContain("2 位同事都叫");
    expect(数据of(重).rows).toBeUndefined();
    const 多 = await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, 负责人: "销售" }, 总管理);
    expect(String(数据of(多).error)).toContain("请用户说明是哪一位");
    const 错指标 = await 跑("query_metric", { metric: "customers_count", groupBy: null, from: null, to: null, 负责人: 丙.name }, 总管理);
    expect(String(数据of(错指标).error)).toContain("只用于签约");
  });
  it("没权限看这个人的单：销售乙问丙，查出 0 笔时说明「没查到你看得到的」，不露丙的单", async () => {
    const d = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true, 负责人: 丙.name }, 乙));
    expect(d.总笔数).toBe(0);
    expect(String(d.负责人说明)).toContain("没有权限看");
    expect(JSON.stringify(d)).not.toContain("丙的单");
    const 自己 = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true, 负责人: 乙.name }, 乙));
    expect(自己.总笔数).toBe(20);
    expect(自己.负责人说明).toBeUndefined();
  });
});

describe("返工 3：按备注签订日期查项目，另数没登记的订单", () => {
  it("某人 13 笔都没登记：按签订日期查出 0 笔，同时报 13；别人的单不算", async () => {
    for (let i = 0; i < 13; i++) await 建单({ 名: `没登记${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 10, 进订单天前: 3, 备注: "只写了备注" });
    await 建单({ 名: "丙的没登记", 客户: 客户丙, 负责: 丙.id, 钱: 10, 进订单天前: 3 });
    const 某天 = dayjs().subtract(30, "day").format("YYYY-MM-DD");
    const 条件 = [{ 字段: "负责人", 运算: "等于", 值: 乙.name }, { 字段: "备注", 运算: "包含", 值: `签订日期：${某天}` }];
    const r = await 跑("query_records", { 表: "项目", 条件, 取: 20 }, 总管理);
    const d = r.data as Record<string, unknown>;
    expect(d.总数).toBe(0);
    expect(d.按其余条件订单备注没登记签订日期的笔数).toBe(13);
    expect(String(d.没登记说明)).toContain("没登记不等于没签");
    expect(Object.keys(d).indexOf("按其余条件订单备注没登记签订日期的笔数")).toBeLessThan(Object.keys(d).indexOf("结果"));
    // 只计数、分组也带
    const 计数 = await 跑("query_records", { 表: "项目", 条件, 只计数: true }, 总管理);
    expect((计数.data as Record<string, unknown>).按其余条件订单备注没登记签订日期的笔数).toBe(13);
    // 登记了的那笔：查得到，没登记的仍是 13
    await 建单({ 名: "登记了", 客户: 客户乙, 负责: 乙.id, 钱: 10, 进订单天前: 3, 备注: `签订日期：${某天}` });
    const 二 = (await 跑("query_records", { 表: "项目", 条件, 取: 20 }, 总管理)).data as Record<string, unknown>;
    expect(二.总数).toBe(1);
    expect(二.按其余条件订单备注没登记签订日期的笔数).toBe(13);
    // 不按签订日期筛就不带
    const 无关 = (await 跑("query_records", { 表: "项目", 条件: [条件[0]], 取: 20 }, 总管理)).data as Record<string, unknown>;
    expect(无关.按其余条件订单备注没登记签订日期的笔数).toBeUndefined();
  });
});

describe("没登记笔数也守「看不到金额的项目不许拿金额筛」", () => {
  const 备注 = (某天: string) => ({ 字段: "备注", 运算: "包含", 值: `签订日期：${某天}` });
  const 取 = async (条件: Record<string, unknown>[], me: 人) => (await 跑("query_records", { 表: "项目", 条件, 只计数: true }, me)).data as Record<string, unknown>;
  async function 造() {
    // 市场管理看得到公海项目但金额遮住；自己负责的看得到钱
    const 海 = await 建单({ 名: "公海那笔", 客户: 客户乙, 负责: 乙.id, 钱: 5000, 进订单天前: 3, 备注: "只写了备注" });
    await prisma.project.update({ where: { id: 海.id }, data: { pooledAt: new Date(0), poolPrevOwnerId: 乙.id } as never });
    await 建单({ 名: "自己的那笔", 客户: 客户乙, 负责: 市场.id, 钱: 6000, 进订单天前: 3, 备注: "只写了备注" });
  }
  it("市场管理带金额条件：没登记笔数不含公海那笔（大于 4999 / 大于 5001 两问）；不带金额条件时照旧都数", async () => {
    await 造();
    const 某天 = dayjs().subtract(30, "day").format("YYYY-MM-DD");
    for (const 线 of [4999, 5001]) {
      const d = await 取([{ 字段: "合同金额", 运算: "大于", 值: 线 }, 备注(某天)], 市场);
      expect(d.按其余条件订单备注没登记签订日期的笔数, `大于 ${线}`).toBe(1);
    }
    const 无金额 = await 取([备注(某天)], 市场);
    expect(无金额.按其余条件订单备注没登记签订日期的笔数).toBe(2);
  });
  it("备注条件只写年份也报没登记笔数", async () => {
    await 造();
    const d = await 取([{ 字段: "备注", 运算: "包含", 值: String(dayjs().year()) }], 总管理);
    expect(d.按其余条件订单备注没登记签订日期的笔数).toBe(2);
  });
  it("看得到金额的人（总管理）带金额条件：公海那笔照旧数到", async () => {
    await 造();
    const 某天 = dayjs().subtract(30, "day").format("YYYY-MM-DD");
    const d = await 取([{ 字段: "合同金额", 运算: "大于", 值: 4999 }, 备注(某天)], 总管理);
    expect(d.按其余条件订单备注没登记签订日期的笔数).toBe(2);
  });
});

describe("返工 4：口径大白话、两种币不混排、项目名打码与跨线只给名字", () => {
  it("口径说「不在这个数里」；结算开着写「历史成交・无合同」按 0 计", () => {
    for (const 口 of ["预计成交金额", "结算优先"] as const) {
      expect(签约口径说明(口)).toContain("不在这个数里");
      expect(签约口径说明(口)).not.toContain("不按这一天算");
    }
    expect(签约口径说明("结算优先")).toContain("历史成交・无合同");
    expect(签约口径说明("结算优先")).toContain("按 0 元计");
    expect(签约口径说明("预计成交金额")).not.toContain("无合同");
  });
  it("两种币：按币种分开排（笔数多的币种在前），同币种内金额从大到小，写明不能比大小", async () => {
    for (let i = 0; i < 31; i++) await 建单({ 名: `人民币单${i}`, 客户: 客户乙, 负责: 乙.id, 钱: 1000 + i, 进订单天前: 1 });
    await 建单({ 名: "美元大单", 客户: 客户乙, 负责: 乙.id, 钱: 1500, 币种: "USD", 进订单天前: 1 });
    await 建单({ 名: "美元小单", 客户: 客户乙, 负责: 乙.id, 钱: 1005, 币种: "USD", 进订单天前: 1 });
    const d = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 总管理));
    const 币们 = d.组成!.map((x) => x.币种);
    expect(币们.filter((c, i) => i > 0 && c !== 币们[i - 1])).toHaveLength(0); // 前 30 笔全是人民币，没有夹着美元
    expect(币们[0]).toBe("CNY");
    const 钱们 = d.组成!.map((x) => x.金额 ?? 0);
    expect([...钱们].sort((a, b) => b - a)).toEqual(钱们);
    expect(String(d.币种说明)).toContain("不同币种的金额不能比大小");
    expect(String(d.组成说明)).toContain("按币种分开排");
    // 只有一种币时不写币种说明
    const 单 = 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true, 负责人: 丙.name }, 总管理));
    expect(单.币种说明).toBeUndefined();
  });
  it("公海客户的项目名是号码型：组成里项目名也打码；别业务线的公海客户只报笔数，不列名字、金额、日期", async () => {
    const 号码名 = `1${"3900001234"}`;
    const 公海客 = (await prisma.customer.create({ data: { name: "编造公海客户", phone: "13900000009", salesOwnerId: 丙.id } })).id;
    await prisma.customerPool.create({ data: { customerId: 公海客 } });
    await 建单({ 名: 号码名, 客户: 公海客, 负责: 丙.id, 钱: 777, 进订单天前: 1 });
    const 看 = async () => 数据of(await 跑("query_metric", { metric: "contract_amount", groupBy: null, from: null, to: null, listParts: true }, 总管理));
    const 组 = (await 看()).组成!;
    expect(JSON.stringify(组)).not.toContain(号码名);
    expect(组.some((x) => String(x.项目).includes("****"))).toBe(true);
    expect(组[0].金额).toBe(777);
    别线们.add(公海客);
    const 别 = await 看();
    // 列出名字就等于说它这段时间签了单（T-0803）：整笔不列，只说有几笔
    expect(别.组成).toHaveLength(组.length - 1);
    expect(JSON.stringify(别.组成)).not.toMatch(/\*\*\*\*|777/);
    expect(String((别 as Record<string, unknown>).没列出说明)).toContain("1 笔");
    expect(JSON.stringify(别)).not.toContain(号码名);
  });
});
