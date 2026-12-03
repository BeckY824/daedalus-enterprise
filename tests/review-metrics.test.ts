/**
 * 4.3 阶段 1：复盘指标口径层和现在页面算法 0 差异。
 * 新函数在 src/lib/review/metrics.ts，页面函数原样不动。对不上的同名指标只记录、不改口径。
 */
import { describe, expect, it } from "vitest";
import { 算产出比, 算成交, 算转化, 算渠道统计, 合并统计, 产出比分布, 是有效线索, 判定落定, 有效线索显示, 合计, 运营天数, type 统计用项目 } from "@/lib/enterprise/channel-stats";
import { 算看板, 算看板底数, 算分期统计, 周期起点, 商机时间, 订单时间, type 看板项目, type 看板渠道 } from "@/lib/enterprise/channel-dash";
import { 项目漏斗of } from "@/app/(app)/overview/funnel";
import { 线索节点of, 线索转商机of } from "@/app/(app)/overview/project-stats";
import { 排卡点分布, 排客户分布, 算回款, 回收条们, 按节点数 } from "@/lib/project/review-extras";
import { 合计金额 } from "@/lib/project/order-amount";
import { 是交付 } from "@/lib/project/stage-dict";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 企业版字典, 字典of } from "@/lib/project/stage-dict";
import { 历史分析来源, 仅记录用来源, 补建创建人 } from "@/lib/project/system-created";
import { rateRows } from "@/lib/report-query";
import {
  按币种合计, 产出比, 进累计成交, 是有效线索 as 层有效, 判定已落定, 有效线索格, 运营天数 as 层天数,
  渠道转化, 渠道列表数, 合并渠道数, 产出比分布数, 周期起点 as 层周期, 商机时间 as 层商机时间, 订单时间 as 层订单时间,
  渠道分期数, 看板底数, 看板一屏,
  新建项目数, 留痕转化数, 赢单额, 成交笔数, 现状转商机数, 漏斗, 线索瀑布, 一段合计,
  问数据线索, 问数据签约, 合同签约额, 按维汇总, 沟通条数, 卡点分布, 回款, 客户分布, 按节点数 as 层按节点, 回收提醒,
  type 一段项目, type 留痕, type 结局项目,
} from "@/lib/review/metrics";

const 日 = (s: string) => new Date(`${s}T00:00:00+08:00`);
const 今 = 日("2026-06-15");
const 字典 = 字典of(true);

describe("和渠道页现在的算法一致", () => {
  const 渠道们 = [
    { id: "a", createdAt: 日("2026-05-01"), endDate: null },
    { id: "b", createdAt: 日("2026-06-01"), endDate: 日("2026-06-10") },
  ];
  const 项 = (p: Partial<统计用项目> & Pick<统计用项目, "channelId" | "phase">): 统计用项目 => ({
    result: null, amount: 0, currency: "CNY", ...p,
  });
  const 项目们: 统计用项目[] = [
    项({ channelId: "a", phase: "线索", 判定: "有效线索", 起步阶段: "线索", createdAt: 日("2026-06-02"), 在列表: true, 在公海: false }),
    项({ channelId: "a", phase: "线索", result: "线索流失", 判定: "无效线索", 起步阶段: "线索", createdAt: 日("2026-06-03"), 在列表: false, 在公海: true }),
    项({ channelId: "a", phase: "商机", amount: 500, 起步阶段: "线索", createdAt: 日("2026-06-04"), 到过阶段们: ["线索", "商机"], 节点们: [{ toPhase: "商机", at: 日("2026-06-08") }], 在列表: true }),
    项({ channelId: "a", phase: "订单", amount: 1000, 起步阶段: "订单", createdAt: 日("2026-05-20"), 节点们: [{ toPhase: "订单", at: 日("2026-06-09") }], 在列表: true, amountPending: true }),
    项({ channelId: "a", phase: "订单", amount: 200, result: "异常状态", 起步阶段: "线索", createdAt: 日("2026-06-05"), 在列表: true }),
    项({ channelId: "a", phase: "线索", 待认领: true, createdAt: 日("2026-06-06"), 在列表: false }),
    项({ channelId: "a", phase: "线索", 补建: true, createdAt: 日("2026-01-02"), 在列表: true }),
    项({ channelId: "b", phase: "订单", amount: 50, currency: "USD", result: "交付结清", 起步阶段: "线索", createdAt: 日("2026-06-06"), 到过阶段们: ["线索", "商机", "订单"], 在列表: true }),
    项({ channelId: null, phase: "订单", amount: 99999 }),
  ];
  // main 不认种类：带「充值」的一笔照加。L4c 才会把它拿掉
  const 投入们 = [
    { channelId: "a", amount: 300, currency: "CNY", date: 日("2026-06-02") },
    { channelId: "a", amount: 40, currency: "CNY", date: 日("2026-05-02"), kind: "充值" },
    { channelId: "b", amount: 10, currency: "USD", date: 日("2026-06-03") },
  ];

  it("列表统计、合并、产出比分布和算渠道统计一致，充值那一笔也加进投入", () => {
    const 页 = 算渠道统计(渠道们, 项目们, 投入们, 今, 字典);
    const 层 = 渠道列表数(渠道们, 项目们, 投入们, 今, 字典);
    expect(层).toEqual(页);
    expect(页.a.当前投入).toEqual([{ 币种: "CNY", 合计: 340 }]);
    expect(合并渠道数([层.a, 层.b])).toEqual(合并统计([页.a, 页.b]));
    expect(产出比分布数([层.a, 层.b])).toEqual(产出比分布([页.a, 页.b]));
  });

  it("分期、看板底数、看板一屏和 channel-dash 一致", () => {
    const 区间 = { from: 日("2026-06-01"), to: 日("2026-06-30") };
    expect(渠道分期数(渠道们, 项目们, 投入们, 今, 字典, 区间)).toEqual(算分期统计(渠道们, 项目们, 投入们, 今, 字典, 区间));
    const 板项目: 看板项目[] = 项目们.filter((p) => p.channelId).map((p) => ({
      channelId: p.channelId, phase: p.phase, result: p.result, amount: p.amount, currency: p.currency,
      createdAt: p.createdAt ?? 今, ...(p.补建 ? { 补建: true } : {}), 判定: p.判定 ?? null, 起步: p.起步阶段,
      节点们: p.节点们 ?? [], 名单: p.在列表 ? "列表" as const : p.在公海 ? "公海" as const : null,
    }));
    const 板投入 = 投入们.map(({ channelId, amount, currency, date }) => ({ channelId, amount, currency, date }));
    expect(看板底数(["a", "b"], 板项目, 板投入, 今, 区间)).toEqual(算看板底数(["a", "b"], 板项目, 板投入, 今, 区间));
    const 底 = 算看板底数(["a", "b"], 板项目, 板投入, 今);
    const 渠道: 看板渠道[] = [
      { id: "a", name: "甲", attr: "线上", channelOwnerName: "甲负责人", 投入数: 2 },
      { id: "b", name: "乙", attr: "线下", channelOwnerName: "乙负责人", 投入数: 1 },
    ];
    expect(看板一屏(渠道, 底["本月"], false)).toEqual(算看板(渠道, 底["本月"], false));
    expect(看板一屏(渠道, 底["全部"], true)).toEqual(算看板(渠道, 底["全部"], true));
  });

  it("小函数和页面里的同名函数一致", () => {
    expect(层周期("本月", 今)?.toISOString()).toBe(周期起点("本月", 今)?.toISOString());
    expect(层周期("本季", 今)?.toISOString()).toBe(周期起点("本季", 今)?.toISOString());
    expect(层周期("全部", 今)).toBeNull();
    const p = { phase: "订单", createdAt: 日("2026-05-01"), 节点们: [{ toPhase: "商机", at: 日("2026-05-02") }, { toPhase: "订单", at: 日("2026-06-01") }] };
    expect(层商机时间(p)?.toISOString()).toBe(商机时间(p)?.toISOString());
    expect(层订单时间(p)?.toISOString()).toBe(订单时间(p)?.toISOString());
    expect(进累计成交({ phase: "订单", result: null })).toBe(算成交({ phase: "订单", result: null }));
    expect(进累计成交({ phase: "订单", result: "异常状态" })).toBe(算成交({ phase: "订单", result: "异常状态" }));
    expect(层有效({ 判定: "有效线索" })).toBe(是有效线索({ 判定: "有效线索" }));
    expect(层有效({ 判定: "初验无效" })).toBe(是有效线索({ 判定: "初验无效" }));
    expect(判定已落定("无效线索")).toBe(判定落定("无效线索"));
    expect(判定已落定("初验无效")).toBe(判定落定("初验无效"));
    expect(有效线索格({ 有效线索: 0, 已判定: 2 })).toBe(有效线索显示({ 有效线索: 0, 已判定: 2 }));
    expect(有效线索格({ 有效线索: 3, 已判定: 0 })).toBe(有效线索显示({ 有效线索: 3, 已判定: 0 }));
    expect(按币种合计([{ amount: 0.1, currency: "CNY" }, { amount: 0.2, currency: "CNY" }, { amount: 0, currency: "USD" }])).toEqual(合计([{ amount: 0.1, currency: "CNY" }, { amount: 0.2, currency: "CNY" }, { amount: 0, currency: "USD" }]));
    expect(产出比([{ 币种: "CNY", 合计: 1000 }], [{ 币种: "CNY", 合计: 300 }])).toEqual(算产出比([{ 币种: "CNY", 合计: 1000 }], [{ 币种: "CNY", 合计: 300 }]));
    expect(产出比([], [])).toEqual(算产出比([], []));
    const 转化项目: 统计用项目[] = [
      { channelId: "a", phase: "商机", result: null, amount: 0, currency: "CNY", 起步阶段: "线索", 到过阶段们: ["商机"] },
      { channelId: "a", phase: "订单", result: null, amount: 0, currency: "CNY", 起步阶段: "订单" },
    ];
    expect(渠道转化(转化项目)).toEqual(算转化(转化项目));
    expect(层天数(日("2026-06-01"), null, 今)).toBe(运营天数(日("2026-06-01"), null, 今));
  });
});

describe("和个人 / 团队复盘页现在的算法一致", () => {
  const 新全: 一段项目[] = [
    { id: "p1", ownerId: "u1", createdAt: 日("2026-06-02"), phase: "线索", node: "潜客培育", result: null, 起步阶段: "线索" },
    { id: "p2", ownerId: "u1", createdAt: 日("2026-06-03"), phase: "商机", node: "痛点挖掘", result: null, pooledAt: null, 起步阶段: "线索" },
    { id: "p3", ownerId: "u2", createdAt: 日("2026-06-04"), phase: "订单", node: "生产备货", result: null, 起步阶段: "订单" },
    { id: "p4", ownerId: "u1", createdAt: 日("2026-06-01"), phase: "线索", node: "线索验证", result: "线索流失" },
    { id: "海", ownerId: "u1", createdAt: 日("2026-06-05"), phase: "线索", node: "潜客培育", result: null, pooledAt: 日("2026-06-06") },
    { id: "补", ownerId: "u1", createdAt: 日("2020-01-01"), phase: "线索", node: "潜客培育", result: null, creatorId: 补建创建人 },
    { id: "史", ownerId: "u1", createdAt: 日("2026-06-02"), phase: "线索", node: "潜客培育", result: null, source: 历史分析来源 },
    { id: "记", ownerId: "u1", createdAt: 日("2026-06-02"), phase: "线索", node: "潜客培育", result: null, source: 仅记录用来源 },
  ];
  const 留痕: 留痕[] = [
    { projectId: "p2", fromPhase: "线索", toPhase: "商机", at: 日("2026-06-03"), ownerId: "u1" },
    { projectId: "p2", fromPhase: "线索", toPhase: "商机", at: 日("2026-06-04"), ownerId: "u1" },
    { projectId: "p3", fromPhase: "商机", toPhase: "订单", at: 日("2026-06-04"), ownerId: "u2" },
  ];
  const 结局: 结局项目[] = [
    { id: "d1", ownerId: "u1", phase: "订单", result: "交付结清", closedAt: 日("2026-06-10"), amount: 100, currency: "CNY", contractAmount: 180, contractCurrency: "CNY" },
    { id: "d2", ownerId: "u2", phase: "订单", result: "成功交付", closedAt: 日("2026-06-11"), amount: 40, currency: "USD", contractAmount: null, amountPending: true },
    { id: "d3", ownerId: "u1", phase: "线索", result: "线索流失", closedAt: 日("2026-06-08"), amount: 0, currency: "CNY" },
    { id: "d4", ownerId: "u2", phase: "商机", result: "丢单", closedAt: 日("2026-06-09"), amount: 0, currency: "CNY" },
    { id: "d5", ownerId: "u1", phase: "订单", result: "异常状态", closedAt: 日("2026-06-09"), amount: 9, currency: "CNY" },
    { id: "d6", ownerId: "", phase: "订单", result: "交付结清", closedAt: 日("2026-06-12"), amount: 7, currency: "CNY", source: "history-deal-no-contract" },
  ];

  it("一段合计：新建排掉补建 / 历史分析 / 仅记录用，只看某人再丢掉公海；留痕一个项目一次；赢单额走合计金额", () => {
    const 层 = 一段合计(新全, 留痕, 结局, "CNY", true);
    const 新 = 新全.filter((p) => !["补", "史", "记", "海"].includes(p.id));
    expect(层.新建).toBe(新建项目数(新全, true));
    expect(层.新建).toBe(4);
    expect(新建项目数(新全, false)).toBe(5);
    expect(层.转商机).toBe(留痕转化数(留痕).转商机);
    expect(层.转订单).toBe(1);
    expect(层.转商机).toBe(1);
    const 页赢 = 结局.filter((p) => 是交付(p.result));
    let 金额 = 0, 外币 = 0, 待核 = 0;
    for (const p of 页赢) {
      const 钱 = 合计金额(p);
      if (钱.币种 === "CNY") { 金额 += 钱.数; if (p.amountPending) 待核++; }
      else if (钱.数 > 0) 外币++;
    }
    expect(赢单额(结局, "CNY")).toEqual({ 笔数: 页赢.length, 金额, 外币, 待核 });
    expect(层.交付金额).toBe(金额);
    expect(层.成功交付).toBe(页赢.length);
    expect(层.外币).toBe(外币);
    expect(层.线索流失).toBe(1);
    expect(层.丢单).toBe(1);
    expect(层.异常状态).toBe(1);
    expect(层.成交).toBe(成交笔数(["p3"], 页赢.map((p) => p.id)));
    expect(层.线索转商机).toBe(线索转商机of(新));
    expect(层.线索转商机).toBe(现状转商机数(新));
    expect(层.漏斗).toEqual(项目漏斗of(新));
    expect(层.漏斗).toEqual(漏斗(新));
    expect(层.按人.find((r) => r.id === "u1")?.交付金额).toBe(180);
    expect(层.按人.some((r) => r.id === "")).toBe(false);
  });

  it("线索瀑布和线索节点of一致", () => {
    const 行 = [
      { phase: "线索", node: "潜客培育", result: null, pooledAt: null },
      { phase: "线索", node: "潜客培育", result: null, pooledAt: 日("2026-06-01"), 后售: true },
      { phase: "线索", node: "线索验证", result: "线索流失", 判无效: true },
      { phase: "线索", node: "线索推进", result: "线索流失", 拆出: "重复线索" as const },
      { phase: "商机", node: "痛点挖掘", result: null },
      { phase: "线索", node: "潜客培育", result: "线索流失", n: 2 },
    ];
    expect(线索瀑布(行, 字典)).toEqual(线索节点of(行, 字典));
  });

  it("问数据线索转化率和 rateRows 一致；签约按项目 amount、一个项目一次", () => {
    const q = 问数据线索(新全);
    const 页 = 新全.filter((p) => !["补", "史", "记"].includes(p.id) && (p.起步阶段 ?? "线索") === "线索");
    expect(q.新增).toBe(页.length);
    expect(q.已转).toBe(页.filter((p) => p.phase !== "线索" && p.result !== "线索流失").length);
    const 率 = rateRows([{ key: "全部", label: "全部", created: q.新增, converted: q.已转 }]);
    expect(率[0].note).toBe(`${q.已转}/${q.新增}`);
    const 签 = 问数据签约([
      { projectId: "p3", amount: 1000, currency: "CNY" },
      { projectId: "p3", amount: 1000, currency: "CNY" },
      { projectId: "x", amount: 20, currency: "USD" },
    ]);
    expect(签).toEqual({ 笔数: 2, 按币: 按币种合计([{ amount: 1000, currency: "CNY" }, { amount: 20, currency: "USD" }]) });
  });

  it("不按项目的数据页：签约额相加，按 id 汇总不按姓名", () => {
    const 笔 = [
      { amount: 10, 维: { id: "u1", name: "同名" } },
      { amount: 30, 维: { id: "u2", name: "同名" } },
      { amount: 5, 维: null },
    ];
    expect(合同签约额(笔)).toEqual({ 笔数: 3, 金额: 45 });
    expect(按维汇总(笔, "无渠道").map((r) => r.id)).toEqual(["u2", "u1", "__none__"]);
  });

  it("沟通条数：页签有效 = 总数 − 无效；问数据只数有效", () => {
    const 条 = [{ 无效: false }, { 无效: true }, { 无效: false }];
    expect(沟通条数(条)).toEqual({ 总数: 3, 有效: 2, 无效: 1 });
    expect(沟通条数(条.filter((x) => !x.无效)).总数).toBe(2);
  });

  it("卡点、回款、客户分布、回收提醒和 review-extras 一致", () => {
    const 主体 = [
      { obstacle: "客户", _count: { _all: 2 } },
      { obstacle: "", _count: { _all: 5 } },
      { obstacle: "内部", _count: { _all: 3 } },
      { obstacle: "  ", _count: { _all: 1 } },
    ];
    const 状态 = [{ status: "处理中", _count: { _all: 4 } }, { status: "待接受", _count: { _all: 7 } }];
    expect(卡点分布(主体, 状态)).toEqual(排卡点分布(主体, 状态));
    expect(卡点分布([], [])).toEqual(排卡点分布([], []));
    const 钱 = [
      { contractAmount: 100, contractCurrency: "CNY", result: null, entPayments: [{ currency: "CNY", amount: 30 }] },
      { contractAmount: 50, contractCurrency: null, currency: "CNY", result: null, entPayments: [{ currency: "CNY", amount: 80 }] },
      { contractAmount: 200, contractCurrency: "CNY", result: "丢单", entPayments: [] },
      { contractAmount: 40, contractCurrency: "CNY", result: "线索流失", entPayments: [{ currency: "CNY", amount: 10 }] },
      { contractAmount: 300, contractCurrency: "USD", result: null, entPayments: [{ currency: "USD", amount: 100 }] },
      { contractAmount: null, contractCurrency: null, result: null, entPayments: [{ currency: "EUR", amount: 5 }, { currency: "CNY", amount: 1 }] },
    ];
    expect(回款(钱, "CNY")).toEqual(算回款(钱, "CNY"));
    const 国 = [
      { addrCountry: "中国", _count: { _all: 3 } },
      { addrCountry: " 中国 ", _count: { _all: 1 } },
      { addrCountry: null, _count: { _all: 2 } },
      { addrCountry: "日本", _count: { _all: 1 } },
    ];
    const 线 = [{ bizLine: null, _count: { _all: 4 } }, { bizLine: "食饮", _count: { _all: 2 } }];
    expect(客户分布(国, 线)).toEqual(排客户分布(国, 线));
    const 开 = { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 线索验证: 15 } } };
    expect(回收提醒(默认组织规则, 企业版字典, new Map([["潜客培育", 3]]))).toEqual(回收条们(默认组织规则, 企业版字典, new Map([["潜客培育", 3]])));
    const 数 = 层按节点([{ node: "潜客培育" }, { node: "潜客培育" }, { node: "线索验证" }], 企业版字典);
    expect([...数.entries()]).toEqual([...按节点数([{ node: "潜客培育" }, { node: "潜客培育" }, { node: "线索验证" }], 企业版字典).entries()]);
    expect(回收提醒(开, 企业版字典, 数)).toEqual(回收条们(开, 企业版字典, 数));
  });
});

describe("同名指标各页不相等，不改口径", () => {
  it("新建、问数据新增线索、渠道关联线索、看板总线索是四个数", () => {
    const 直接落订单: 一段项目 & { 起步阶段: string } = {
      id: "直", ownerId: "u", createdAt: 日("2026-06-02"), phase: "订单", node: "生产备货", result: null, 起步阶段: "订单",
    };
    const 还在线索: 一段项目 & { 起步阶段: string } = {
      id: "线", ownerId: "u", createdAt: 日("2026-06-02"), phase: "线索", node: "潜客培育", result: null, 起步阶段: "线索",
    };
    const 批 = [直接落订单, 还在线索];
    expect(新建项目数(批, false)).toBe(2);
    expect(问数据线索(批).新增).toBe(1);
    expect(现状转商机数(批)).toBe(1);
    const 渠道项: 统计用项目[] = 批.map((p) => ({
      channelId: "a", phase: p.phase, result: p.result, amount: p.phase === "订单" ? 500 : 0, currency: "CNY", 起步阶段: p.起步阶段,
    }));
    const 表 = 渠道列表数([{ id: "a", createdAt: 日("2026-01-01"), endDate: null }], 渠道项, [], 今, 字典);
    expect(表.a.关联线索).toBe(1);
    expect(表.a.关联项目).toBe(2);
    expect(表.a.线索转商机.分子).toBe(0);
    expect(表.a.线索转商机.分子).not.toBe(现状转商机数(批));
    expect(表.a.累计成交).toEqual([{ 币种: "CNY", 合计: 500 }]);
    expect(赢单额([{ id: "直", ownerId: "u", phase: "订单", result: null, closedAt: null, amount: 500, currency: "CNY" }], "CNY").笔数).toBe(0);
  });

  it("赢单额只数交付，问数据签约数商机转订单的项目金额，渠道累计成交数非异常订单", () => {
    const 在推订单: 结局项目 = { id: "o", ownerId: "u", phase: "订单", result: null, closedAt: null, amount: 500, currency: "CNY", contractAmount: 800, contractCurrency: "CNY" };
    expect(赢单额([在推订单], "CNY").金额).toBe(0);
    expect(问数据签约([{ projectId: "o", amount: 在推订单.amount, currency: "CNY" }]).按币).toEqual([{ 币种: "CNY", 合计: 500 }]);
    const 映射后 = { ...在推订单, amount: 合计金额(在推订单).数, currency: 合计金额(在推订单).币种 };
    const 表 = 渠道列表数(
      [{ id: "a", createdAt: 日("2026-01-01"), endDate: null }],
      [{ channelId: "a", phase: "订单", result: null, amount: 映射后.amount, currency: 映射后.currency }],
      [], 今, 字典,
    );
    expect(表.a.累计成交).toEqual([{ 币种: "CNY", 合计: 800 }]);
    expect(表.a.累计成交[0].合计).not.toBe(问数据签约([{ projectId: "o", amount: 500, currency: "CNY" }]).按币[0].合计);
  });
});
