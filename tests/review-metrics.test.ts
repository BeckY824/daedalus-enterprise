/**
 * 4.3 阶段 1：复盘指标口径层和现在页面算法 0 差异。
 * 新函数在 src/lib/review/metrics.ts，页面函数原样不动。对不上的同名指标只记录、不改口径。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { 算产出比, 算成交, 算转化, 算渠道统计, 合并统计, 产出比分布, 是有效线索, 判定落定, 有效线索显示, 合计, 运营天数, type 统计用项目 } from "@/packs/channels/lib/channel-stats";
import { 算看板, 算看板底数, 算分期统计, 周期起点, 看板各档 as 页看板各档, 商机时间, 订单时间, type 看板项目, type 看板渠道 } from "@/packs/channels/lib/channel-dash";
import { 项目漏斗of } from "@/packs/board/ui/overview/funnel";
import { 线索节点of, 线索转商机of, 加总一段, type 一段留痕行, type 一段结局行 } from "@/packs/board/ui/overview/project-stats";
import { 按id汇总, 签约总额 } from "@/packs/board/ui/overview/data";
import { 项目起步阶段, 线索已转, 每项目取第一次 } from "@/lib/agent/report-run";
import { 沟通有效数 } from "@/packs/board/lib/review-tabs";
import { 排卡点分布, 排客户分布, 算回款, 回收条们, 按节点数 } from "@/lib/project/review-extras";
import { 合计金额 } from "@/lib/project/order-amount";
import { 是交付 } from "@/lib/project-core/stage-dict";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 企业版字典, 字典of } from "@/lib/project-core/stage-dict";
import { 历史分析来源, 仅记录用来源, 补建创建人 } from "@/lib/project-core/system-created";
import { rateRows, sumRows } from "@/lib/report-query";
import {
  按币种合计, 产出比, 进累计成交, 是有效线索 as 层有效, 判定已落定, 有效线索格, 运营天数 as 层天数,
  渠道转化, 渠道列表数, 合并渠道数, 产出比分布数, 周期起点 as 层周期, 商机时间 as 层商机时间, 订单时间 as 层订单时间,
  渠道分期数, 看板底数, 看板一屏, 看板各档,
  新建项目数, 留痕转化数, 赢单额, 成交笔数, 现状转商机数, 漏斗, 线索瀑布, 一段合计,
  问数据线索, 问数据签约, 合同签约额, 按维汇总, 沟通条数, 卡点分布, 回款, 客户分布, 按节点数 as 层按节点, 回收提醒,
  type 一段项目, type 留痕, type 结局项目,
} from "@/lib/review/metrics";

// 时钟固定注入（不读真实今天）：基是固定输入，所有样例日期按「基所在北京月 1 日 00:00 + N 天」推算，期望值由输入算出
const 基 = Date.now(); // 模块加载时取一次，随后注入冻住
const 八时 = 8 * 3600_000;
const 北京年月 = (t: number) => { const d = new Date(t + 八时); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; };
const 月初 = Date.UTC(北京年月(基).y, 北京年月(基).m, 1) - 八时;
const 日 = (n: number) => new Date(月初 + n * 86400_000);
const 今 = 日(14);
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基); });
afterAll(() => { vi.useRealTimers(); });
const 字典 = 字典of(true);

describe("和渠道页现在的算法一致", () => {
  const 渠道们 = [
    { id: "a", createdAt: 日(-31), endDate: null },
    { id: "b", createdAt: 日(0), endDate: 日(9) },
  ];
  const 项 = (p: Partial<统计用项目> & Pick<统计用项目, "channelId" | "phase">): 统计用项目 => ({
    result: null, amount: 0, currency: "CNY", ...p,
  });
  const 项目们: 统计用项目[] = [
    项({ channelId: "a", phase: "线索", 判定: "有效线索", 起步阶段: "线索", createdAt: 日(1), 在列表: true, 在公海: false }),
    项({ channelId: "a", phase: "线索", result: "线索流失", 判定: "无效线索", 起步阶段: "线索", createdAt: 日(2), 在列表: false, 在公海: true }),
    项({ channelId: "a", phase: "商机", amount: 500, 起步阶段: "线索", createdAt: 日(3), 到过阶段们: ["线索", "商机"], 节点们: [{ toPhase: "商机", at: 日(7) }], 在列表: true }),
    项({ channelId: "a", phase: "订单", amount: 1000, 起步阶段: "订单", createdAt: 日(-12), 节点们: [{ toPhase: "订单", at: 日(8) }], 在列表: true, amountPending: true }),
    项({ channelId: "a", phase: "订单", amount: 200, result: "异常状态", 起步阶段: "线索", createdAt: 日(4), 在列表: true }),
    项({ channelId: "a", phase: "线索", 待认领: true, createdAt: 日(5), 在列表: false }),
    项({ channelId: "a", phase: "线索", 补建: true, createdAt: 日(-150), 在列表: true }),
    项({ channelId: "b", phase: "订单", amount: 50, currency: "USD", result: "交付结清", 起步阶段: "线索", createdAt: 日(5), 到过阶段们: ["线索", "商机", "订单"], 在列表: true }),
    项({ channelId: null, phase: "订单", amount: 99999 }),
  ];
  // main（L4c 已合）只加消耗：带「充值」的一笔不进投入
  const 投入们 = [
    { channelId: "a", amount: 300, currency: "CNY", date: 日(1) },
    { channelId: "a", amount: 40, currency: "CNY", date: 日(-30), kind: "充值" },
    { channelId: "b", amount: 10, currency: "USD", date: 日(2) },
  ];

  it("列表统计、合并、产出比分布和算渠道统计一致，充值那一笔不进投入", () => {
    const 页 = 算渠道统计(渠道们, 项目们, 投入们, 今, 字典);
    const 层 = 渠道列表数(渠道们, 项目们, 投入们, 今, 字典);
    expect(层).toEqual(页);
    expect(页.a.当前投入).toEqual([{ 币种: "CNY", 合计: 300 }]);
    expect(合并渠道数([层.a, 层.b])).toEqual(合并统计([页.a, 页.b]));
    expect(产出比分布数([层.a, 层.b])).toEqual(产出比分布([页.a, 页.b]));
  });

  it("分期、看板底数、看板一屏和 channel-dash 一致", () => {
    const 区间 = { from: 日(0), to: 日(29) };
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
    const p = { phase: "订单", createdAt: 日(-31), 节点们: [{ toPhase: "商机", at: 日(-30) }, { toPhase: "订单", at: 日(0) }] };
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
    expect(层天数(日(0), null, 今)).toBe(运营天数(日(0), null, 今));
  });
});

describe("和个人 / 团队复盘页现在的算法一致", () => {
  const 新全: 一段项目[] = [
    { id: "p1", ownerId: "u1", createdAt: 日(1), phase: "线索", node: "潜客培育", result: null, 起步阶段: "线索" },
    { id: "p2", ownerId: "u1", createdAt: 日(2), phase: "商机", node: "痛点挖掘", result: null, pooledAt: null, 起步阶段: "线索" },
    { id: "p3", ownerId: "u2", createdAt: 日(3), phase: "订单", node: "生产备货", result: null, 起步阶段: "订单" },
    { id: "p4", ownerId: "u1", createdAt: 日(0), phase: "线索", node: "线索验证", result: "线索流失" },
    { id: "海", ownerId: "u1", createdAt: 日(4), phase: "线索", node: "潜客培育", result: null, pooledAt: 日(5) },
    { id: "补", ownerId: "u1", createdAt: 日(-2000), phase: "线索", node: "潜客培育", result: null, creatorId: 补建创建人 },
    { id: "史", ownerId: "u1", createdAt: 日(1), phase: "线索", node: "潜客培育", result: null, source: 历史分析来源 },
    { id: "记", ownerId: "u1", createdAt: 日(1), phase: "线索", node: "潜客培育", result: null, source: 仅记录用来源 },
  ];
  const 留痕: 留痕[] = [
    { projectId: "p2", fromPhase: "线索", toPhase: "商机", at: 日(2), ownerId: "u1" },
    { projectId: "p2", fromPhase: "线索", toPhase: "商机", at: 日(3), ownerId: "u1" },
    { projectId: "p3", fromPhase: "商机", toPhase: "订单", at: 日(3), ownerId: "u2" },
  ];
  const 结局: 结局项目[] = [
    { id: "d1", ownerId: "u1", phase: "订单", result: "交付结清", closedAt: 日(9), amount: 100, currency: "CNY", contractAmount: 180, contractCurrency: "CNY" },
    { id: "d2", ownerId: "u2", phase: "订单", result: "成功交付", closedAt: 日(10), amount: 40, currency: "USD", contractAmount: null, amountPending: true },
    { id: "d3", ownerId: "u1", phase: "线索", result: "线索流失", closedAt: 日(7), amount: 0, currency: "CNY" },
    { id: "d4", ownerId: "u2", phase: "商机", result: "丢单", closedAt: 日(8), amount: 0, currency: "CNY" },
    { id: "d5", ownerId: "u1", phase: "订单", result: "异常状态", closedAt: 日(8), amount: 9, currency: "CNY" },
    { id: "d6", ownerId: "", phase: "订单", result: "交付结清", closedAt: 日(11), amount: 7, currency: "CNY", source: "history-deal-no-contract" },
  ];

  /** 页面查库那段 SQL（不算补建 + 只看某人时 pooledAt: null）在内存里的样子：新全 里补建 / 历史分析 / 仅记录用的页面根本取不到 */
  const 页取到 = (只看某人: boolean) => 新全.filter((p) => !["补", "史", "记"].includes(p.id) && !(只看某人 && p.pooledAt));
  const 页变 = (): 一段留痕行[] => 留痕.map((l) => ({ projectId: l.projectId, fromPhase: l.fromPhase, at: l.at, project: { ownerId: l.ownerId, result: l.现结局 } }));
  const 页排序 = (人: ReturnType<typeof 加总一段>["人"]) => [...人.values()]
    .sort((a, b) => b.交付金额 - a.交付金额 || b.成功交付 - a.成功交付 || b.转订单 - a.转订单 || b.转商机 - a.转商机 || b.新建 - a.新建)
    .map(({ name: _n, ...r }) => r);

  it.each([true, false])("一段合计（只看某人=%s）和页面原函数 加总一段 逐项相等（守卫证明）", (只看) => {
    const 页 = 加总一段(页取到(只看), 页变(), 结局 as 一段结局行[], "CNY", () => {});
    const 层 = 一段合计(新全, 留痕, 结局, "CNY", 只看);
    expect({
      新建: 层.新建, 转商机: 层.转商机, 转订单: 层.转订单, 成功交付: 层.成功交付, 交付金额: 层.交付金额,
      线索流失: 层.线索流失, 丢单: 层.丢单, 异常状态: 层.异常状态,
      ...(层.交付金额待核 !== undefined ? { 交付金额待核: 层.交付金额待核 } : {}),
    }).toEqual({ ...页.合计, ...(页.交付待核 > 0 ? { 交付金额待核: 页.交付待核 } : {}) });
    expect(层.成交).toBe(页.成交了.size);
    expect(层.外币).toBe(页.外币);
    expect(层.按人).toEqual(页排序(页.人));
    expect(层.线索转商机).toBe(线索转商机of(页取到(只看)));
    expect(层.漏斗).toEqual(项目漏斗of(页取到(只看)));
    // 样例本身的形状（防止两边一起变成空）
    expect(层.新建).toBe(只看 ? 4 : 5);
    expect(层.转商机).toBe(1);
    expect(层.转订单).toBe(1);
    expect(层.成功交付).toBe(3);
    expect(层.线索流失).toBe(1);
    expect(层.丢单).toBe(1);
    expect(层.异常状态).toBe(1);
    expect(层.按人.some((r) => r.id === "")).toBe(false);
    expect(层.按人.find((r) => r.id === "u1")?.交付金额).toBe(180);
  });

  it("E-789：转订单的项目现在结局是异常状态，成交不算它（转订单数照旧），层和页面一致", () => {
    const 异常留痕: 留痕[] = 留痕.map((l) => (l.projectId === "p3" ? { ...l, 现结局: "异常状态" } : l));
    const 页 = 加总一段(页取到(false), 异常留痕.map((l) => ({ projectId: l.projectId, fromPhase: l.fromPhase, at: l.at, project: { ownerId: l.ownerId, result: l.现结局 } })), 结局 as 一段结局行[], "CNY", () => {});
    const 层 = 一段合计(新全, 异常留痕, 结局, "CNY", false);
    const 原 = 一段合计(新全, 留痕, 结局, "CNY", false);
    expect(层.成交).toBe(页.成交了.size);
    expect(层.成交).toBe(原.成交 - 1);
    expect(层.转订单).toBe(原.转订单);
  });

  it("留痕转化数、赢单额、成交笔数和 加总一段 一致", () => {
    const 页 = 加总一段(页取到(false), 页变(), 结局 as 一段结局行[], "CNY", () => {});
    const 层转 = 留痕转化数(留痕);
    expect(层转).toEqual({ 转商机: 页.合计.转商机, 转订单: 页.合计.转订单 });
    expect(赢单额(结局, "CNY")).toEqual({ 笔数: 页.合计.成功交付, 金额: 页.合计.交付金额, 外币: 页.外币, 待核: 页.交付待核 });
    expect(成交笔数(["p3"], 结局.filter((p) => 是交付(p.result)).map((p) => p.id))).toBe(页.成交了.size);
    expect(新建项目数(新全, true)).toBe(加总一段(页取到(true), 页变(), [], "CNY", () => {}).合计.新建);
    expect(新建项目数(新全, false)).toBe(页.合计.新建);
  });

  it("线索瀑布和线索节点of一致", () => {
    const 行 = [
      { phase: "线索", node: "潜客培育", result: null, pooledAt: null },
      { phase: "线索", node: "潜客培育", result: null, pooledAt: 日(0), 后售: true },
      { phase: "线索", node: "线索验证", result: "线索流失", 判无效: true },
      { phase: "线索", node: "线索推进", result: "线索流失", 拆出: "重复线索" as const },
      { phase: "商机", node: "痛点挖掘", result: null },
      { phase: "线索", node: "潜客培育", result: "线索流失", n: 2 },
    ];
    expect(线索瀑布(行, 字典)).toEqual(线索节点of(行, 字典));
  });

  it("问数据线索和页面原函数（项目起步阶段 / 线索已转）、rateRows 一致（守卫证明）", () => {
    const q = 问数据线索(新全);
    // 页面：SQL 先 不算补建，再按建项目那条日志的起步阶段筛；没有日志当线索。样例的 起步阶段 还原成日志，同时喂一条更晚的日志确认取最早
    const 日志 = (p: 一段项目) => (p.起步阶段 ? [{ toPhase: p.起步阶段, at: 日(-151) }, { toPhase: "订单", at: 日(183) }] : []);
    const 页们 = 新全.filter((p) => !["补", "史", "记"].includes(p.id)).filter((p) => 项目起步阶段(日志(p)) === "线索");
    expect(q.新增).toBe(页们.length);
    expect(q.已转).toBe(页们.filter((p) => 线索已转(p)).length);
    expect(q.新增).toBeGreaterThan(0);
    expect(q.已转).toBeGreaterThan(0);
    const 率 = rateRows(页们.map((p) => ({ key: "全部", label: "全部", created: 1, converted: 线索已转(p) ? 1 : 0 })));
    expect(率[0].note).toBe(`${q.已转}/${q.新增}`);
    expect(项目起步阶段([{ toPhase: "订单", at: 日(2) }, { toPhase: "线索", at: 日(0) }])).toBe("线索");
    expect(问数据线索([])).toEqual({ 新增: 0, 已转: 0 });
  });

  it("问数据签约和页面原函数（每项目取第一次 + sumRows）一致；一个项目一次、按币种分行（守卫证明）", () => {
    const 变 = [
      { at: 日(0), project: { id: "p3", amount: 1000, currency: "CNY" } },
      { at: 日(1), project: { id: "p3", amount: 1000, currency: "CNY" } },
      { at: 日(2), project: { id: "x", amount: 20, currency: "USD" } },
      { at: 日(3), project: { id: "y", amount: 5, currency: "CNY" } },
    ];
    const 单们 = 每项目取第一次(变, (l) => l.project.id);
    const 页 = sumRows(单们.map((l) => ({ key: l.project.currency, label: l.project.currency, value: l.project.amount, currency: l.project.currency })));
    const 层 = 问数据签约(变.map((l) => ({ projectId: l.project.id, amount: l.project.amount, currency: l.project.currency })));
    expect(层.笔数).toBe(单们.length);
    expect(层.笔数).toBe(3);
    expect(层.按币.map((x) => ({ currency: x.币种, value: x.合计 }))).toEqual(页.map((r) => ({ currency: r.currency, value: r.value })));
    expect(问数据签约([])).toEqual({ 笔数: 0, 按币: [] });
  });

  it("问数据签约：金额不算的项目（E-846）单数不变、金额少掉它；金额为 0 的行保留、不取整，与页面原写法对账", () => {
    const 变 = [
      { at: 日(0), project: { id: "a", amount: 100.004, currency: "CNY" } },
      { at: 日(1), project: { id: "a", amount: 100.004, currency: "CNY" } },
      { at: 日(2), project: { id: "b", amount: 50, currency: "CNY" } },
      { at: 日(3), project: { id: "z", amount: 0, currency: "EUR" } },
      { at: 日(4), project: { id: "u", amount: 7, currency: "USD" } },
    ];
    const 集 = new Set(["b"]);
    const 入 = 变.map((l) => ({ projectId: l.project.id, amount: l.project.amount, currency: l.project.currency }));
    const 页单 = 每项目取第一次(变, (l) => l.project.id).filter((l) => !集.has(l.project.id));
    const 页 = sumRows(页单.map((l) => ({ key: l.project.currency, label: l.project.currency, value: l.project.amount, currency: l.project.currency })));
    const 无集 = 问数据签约(入);
    const 有集 = 问数据签约(入, 集);
    expect(有集.笔数).toBe(无集.笔数);
    expect(有集.笔数).toBe(4);
    expect(无集.按币.find((x) => x.币种 === "CNY")?.合计).toBeCloseTo(150.004, 6);
    expect(有集.按币.find((x) => x.币种 === "CNY")?.合计).toBe(100.004);
    expect(有集.按币.find((x) => x.币种 === "EUR")).toEqual({ 币种: "EUR", 合计: 0 });
    expect(有集.按币.map((x) => ({ currency: x.币种, value: x.合计 }))).toEqual(页.map((r) => ({ currency: r.currency, value: r.value })));
    expect(每项目取第一次([], (x: { id: string }) => x.id)).toEqual([]);
  });

  it("不按项目的数据页：签约额、按 id 汇总和 data.ts 原函数（签约总额 / 按id汇总）一致，不按姓名（守卫证明）", () => {
    const 笔 = [
      { amount: 10, 维: { id: "u1", name: "同名" } },
      { amount: 30, 维: { id: "u2", name: "同名" } },
      { amount: 5, 维: null },
      { amount: 7, 维: { id: "u1", name: "同名" } },
    ];
    expect(合同签约额(笔)).toEqual({ 笔数: 4, 金额: 52 });
    expect(合同签约额(笔)).toEqual({ 笔数: 签约总额(笔).count, 金额: 签约总额(笔).amount });
    expect(按维汇总(笔, "无渠道")).toEqual(按id汇总(笔, (c) => c.维, "无渠道"));
    expect(按维汇总(笔, "无渠道").map((r) => r.id)).toEqual(["u2", "u1", "__none__"]);
    expect(按维汇总([], "无渠道")).toEqual(按id汇总([], (c: { amount: number; 维: null }) => c.维, "无渠道"));
    expect(合同签约额([])).toEqual({ 笔数: 0, 金额: 0 });
  });

  it("沟通条数：标题上的有效 = 总数 − 无效数，和页面原函数（沟通有效数）一致；问数据只数有效（守卫证明 + 人工核过 SQL）", () => {
    const 条 = [{ 无效: false }, { 无效: true }, { 无效: false }];
    const 层 = 沟通条数(条);
    expect(层).toEqual({ 总数: 3, 有效: 2, 无效: 1 });
    expect(沟通有效数({ 总数: 层.总数, 无效数: 层.无效 })).toEqual(层);
    expect(沟通有效数({ 总数: 5 })).toEqual(沟通条数([{}, {}, {}, {}, {}]));
    // 问数据 followups_count：SQL 里 invalid is null，在内存里就是丢掉无效再数（SQL 本身没法在这里跑，人工核过 report-run.ts）
    expect(沟通条数(条.filter((x) => !x.无效)).总数).toBe(层.有效);
    expect(沟通条数([])).toEqual({ 总数: 0, 有效: 0, 无效: 0 });
  });

  it("卡点、回款、客户分布、回收提醒和 review-extras 一致", () => {
    const 主体 = [
      { obstacle: "客户", _count: { _all: 2 } },
      { obstacle: "", _count: { _all: 5 } },
      { obstacle: "内部", _count: { _all: 3 } },
      { obstacle: "  ", _count: { _all: 1 } },
      { obstacle: "未分类（老数据）", _count: { _all: 9 } },
    ];
    const 状态 = [{ status: "处理中", _count: { _all: 4 } }, { status: "待接受", _count: { _all: 7 } }];
    expect(卡点分布(主体, 状态)).toEqual(排卡点分布(主体, 状态));
    // 垫底顺序固定：即使「未分类」数最多，也在「没填」之后、排在最后
    expect(卡点分布(主体, 状态).按主体.map((x) => x.主体)).toEqual(["内部", "客户", "没填", "未分类（老数据）"]);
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
      id: "直", ownerId: "u", createdAt: 日(1), phase: "订单", node: "生产备货", result: null, 起步阶段: "订单",
    };
    const 还在线索: 一段项目 & { 起步阶段: string } = {
      id: "线", ownerId: "u", createdAt: 日(1), phase: "线索", node: "潜客培育", result: null, 起步阶段: "线索",
    };
    const 批 = [直接落订单, 还在线索];
    expect(新建项目数(批, false)).toBe(2);
    expect(问数据线索(批).新增).toBe(1);
    expect(现状转商机数(批)).toBe(1);
    const 渠道项: 统计用项目[] = 批.map((p) => ({
      channelId: "a", phase: p.phase, result: p.result, amount: p.phase === "订单" ? 500 : 0, currency: "CNY", 起步阶段: p.起步阶段,
    }));
    const 表 = 渠道列表数([{ id: "a", createdAt: 日(-151), endDate: null }], 渠道项, [], 今, 字典);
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
      [{ id: "a", createdAt: 日(-151), endDate: null }],
      [{ channelId: "a", phase: "订单", result: null, amount: 映射后.amount, currency: 映射后.currency }],
      [], 今, 字典,
    );
    expect(表.a.累计成交).toEqual([{ 币种: "CNY", 合计: 800 }]);
    expect(表.a.累计成交[0].合计).not.toBe(问数据签约([{ projectId: "o", amount: 500, currency: "CNY" }]).按币[0].合计);
  });
});

describe("边界：空输入、北京时间跨月跨季", () => {
  it("渠道列表、看板、一段合计、漏斗、线索瀑布喂空数组，和页面原函数一致", () => {
    expect(渠道列表数([], [], [], 今, 字典)).toEqual(算渠道统计([], [], [], 今, 字典));
    const 渠道们 = [{ id: "a", createdAt: 日(-31), endDate: null }];
    expect(渠道列表数(渠道们, [], [], 今, 字典)).toEqual(算渠道统计(渠道们, [], [], 今, 字典));
    expect(渠道分期数(渠道们, [], [], 今, 字典)).toEqual(算分期统计(渠道们, [], [], 今, 字典));
    expect(看板底数(["a"], [], [], 今)).toEqual(算看板底数(["a"], [], [], 今));
    expect(看板底数([], [], [], 今)).toEqual(算看板底数([], [], [], 今));
    expect(看板一屏([], {}, false)).toEqual(算看板([], {}, false));
    const 底 = 算看板底数(["a"], [], [], 今);
    const 渠 = [{ id: "a", name: "甲", attr: "线上", channelOwnerName: "甲负责人", 投入数: 0 }];
    expect(看板一屏(渠, 底["本月"], true)).toEqual(算看板(渠, 底["本月"], true));
    expect(合并渠道数([])).toEqual(合并统计([]));
    expect(产出比分布数([])).toEqual(产出比分布([]));
    const 页 = 加总一段([], [], [], "CNY", () => {});
    const 层 = 一段合计([], [], [], "CNY", false);
    expect(层.新建).toBe(页.合计.新建);
    expect(层.交付金额).toBe(页.合计.交付金额);
    expect(层.成交).toBe(页.成交了.size);
    expect(层.外币).toBe(页.外币);
    expect(层.按人).toEqual([]);
    expect(层.线索转商机).toBe(线索转商机of([]));
    expect(层.漏斗).toEqual(项目漏斗of([]));
    expect(漏斗([])).toEqual(项目漏斗of([]));
    expect(线索瀑布([], 字典)).toEqual(线索节点of([], 字典));
    expect(现状转商机数([])).toBe(线索转商机of([]));
  });

  // 边界按「基」所在北京年推算：某月最后一秒 / 下月第一秒，期望值用独立算术（月初、季初的 UTC 毫秒）
  const 北京 = (y: number, m: number, d: number, 秒 = 0) => new Date(Date.UTC(y, m, d, 0, 0, 秒) - 八时);
  const { y: 年 } = 北京年月(基);
  const 边界 = [
    { 名: "6 月末", 末: 北京(年, 6, 1, -1), 月: 5 }, { 名: "12 月末跨年", 末: 北京(年 + 1, 0, 1, -1), 月: 11 },
    { 名: "3 月末", 末: 北京(年, 3, 1, -1), 月: 2 }, { 名: "1 月末", 末: 北京(年, 1, 1, -1), 月: 0 },
  ];
  it.each(边界)("周期起点 $名 前后一秒和页面原函数一致", ({ 末 }) => {
    for (const t of [末, new Date(末.getTime() + 1000)]) {
      for (const 期 of ["本月", "本季", "全部"] as const) {
        expect(层周期(期, t)?.toISOString()).toBe(周期起点(期, t)?.toISOString());
      }
    }
  });

  it("周期起点：跨月、跨季的具体日子", () => {
    for (const { 末, 月 } of 边界) {
      const 年内 = 北京年月(末.getTime()).y;
      const 季首 = Math.floor(月 / 3) * 3;
      const 下 = new Date(末.getTime() + 1000);
      const 下年月 = 北京年月(下.getTime());
      const 下季首 = Math.floor(下年月.m / 3) * 3;
      expect(层周期("本月", 末)?.toISOString()).toBe(北京(年内, 月, 1).toISOString());
      expect(层周期("本季", 末)?.toISOString()).toBe(北京(年内, 季首, 1).toISOString());
      expect(层周期("本月", 下)?.toISOString()).toBe(北京(下年月.y, 下年月.m, 1).toISOString());
      expect(层周期("本季", 下)?.toISOString()).toBe(北京(下年月.y, 下季首, 1).toISOString());
    }
  });

  it("时钟已固定：Date.now() 等于注入的基，不随真实今天变", () => {
    expect(Date.now()).toBe(基);
    expect(北京年月(Date.now())).toEqual({ y: 北京年月(基).y, m: 北京年月(基).m });
  });

  // 三组边界：期望值只由输入的（年、月）按独立算术推出——月初 / 季初 = 北京当月、当季 1 日零点
  describe.each([0, 3, 6, 9])("季度第一天（月 %i）", (月) => {
    const 年 = 北京年月(基).y;
    it("零点整：本月 = 本季 = 当天零点；前一秒回到上一季", () => {
      const 首 = 北京(年, 月, 1);
      expect(层周期("本月", 首)?.toISOString()).toBe(首.toISOString());
      expect(层周期("本季", 首)?.toISOString()).toBe(首.toISOString());
      const 前 = new Date(首.getTime() - 1000);
      const 前年月 = 北京年月(前.getTime());
      expect(层周期("本月", 前)?.toISOString()).toBe(北京(前年月.y, 前年月.m, 1).toISOString());
      expect(层周期("本季", 前)?.toISOString()).toBe(北京(月 === 0 ? 年 - 1 : 年, 月 === 0 ? 9 : 月 - 3, 1).toISOString());
      expect(层周期("全部", 首)).toBeNull();
    });
    it("当天 23:59:59 仍在本季第一个月；本季首月 1 日起 90 天内同一季起点", () => {
      const 晚 = new Date(北京(年, 月, 2).getTime() - 1000);
      expect(层周期("本月", 晚)?.toISOString()).toBe(北京(年, 月, 1).toISOString());
      expect(层周期("本季", 晚)?.toISOString()).toBe(北京(年, 月, 1).toISOString());
      expect(层周期("本季", 晚)?.toISOString()).toBe(周期起点("本季", 晚)?.toISOString());
    });
  });

  describe("年末最后一天", () => {
    const 年 = 北京年月(基).y;
    it.each([["零点", 0], ["中午", 12 * 3600], ["最后一秒", 86400 - 1]])("12 月 31 日%s：本月 = 12 月 1 日，本季 = 10 月 1 日，年份不进位", (_n, 秒) => {
      const t = 北京(年, 11, 31, 秒);
      expect(层周期("本月", t)?.toISOString()).toBe(北京(年, 11, 1).toISOString());
      expect(层周期("本季", t)?.toISOString()).toBe(北京(年, 9, 1).toISOString());
      expect(层周期("本月", t)?.toISOString()).toBe(周期起点("本月", t)?.toISOString());
      expect(层周期("本季", t)?.toISOString()).toBe(周期起点("本季", t)?.toISOString());
    });
    it("年末当天：看板各档的本月 / 本季起点与周期起点一致，终点无穷", () => {
      const t = 北京(年, 11, 31, 12 * 3600);
      const 档 = 看板各档(t);
      expect(档.map((x) => x[0])).toEqual(["本月", "本季", "全部"]);
      expect(档[0]).toEqual(["本月", 北京(年, 11, 1).getTime(), Infinity]);
      expect(档[1]).toEqual(["本季", 北京(年, 9, 1).getTime(), Infinity]);
      expect(档[2]).toEqual(["全部", -Infinity, Infinity]);
      expect(档).toEqual(页看板各档(t));
    });
  });

  describe("跨年", () => {
    const 年 = 北京年月(基).y;
    it("12 月 31 日 23:59:59 与次年 1 月 1 日 00:00:00 相差一秒，起点相差整整跨年", () => {
      const 旧 = 北京(年, 11, 31, 86400 - 1), 新 = new Date(旧.getTime() + 1000);
      expect(新.toISOString()).toBe(北京(年 + 1, 0, 1).toISOString());
      expect(层周期("本月", 旧)?.toISOString()).toBe(北京(年, 11, 1).toISOString());
      expect(层周期("本月", 新)?.toISOString()).toBe(北京(年 + 1, 0, 1).toISOString());
      expect(层周期("本季", 旧)?.toISOString()).toBe(北京(年, 9, 1).toISOString());
      expect(层周期("本季", 新)?.toISOString()).toBe(北京(年 + 1, 0, 1).toISOString());
    });
    it("跨年的看板各档、分期底数：新年第一秒起点是新年 1 月 1 日，旧年最后一秒的数据落在旧档", () => {
      const 旧 = 北京(年, 11, 31, 86400 - 1), 新 = new Date(旧.getTime() + 1000);
      expect(看板各档(新)).toEqual(页看板各档(新));
      expect(看板各档(旧)).toEqual(页看板各档(旧));
      const 项: 看板项目[] = [{ channelId: "a", phase: "线索", result: null, amount: 0, currency: "CNY", createdAt: 旧, 判定: null, 节点们: [] }];
      const 新底 = 看板底数(["a"], 项, [], 新), 旧底 = 看板底数(["a"], 项, [], 旧);
      expect(新底).toEqual(算看板底数(["a"], 项, [], 新));
      expect(旧底).toEqual(算看板底数(["a"], 项, [], 旧));
      // 旧年最后一秒创建的线索：旧年那一秒的本月里有，新年第一秒的本月里没有，「全部」两边都有
      expect(旧底["本月"]!.a.线索).toBe(1);
      expect(新底["本月"]!.a.线索).toBe(0);
      expect(新底["全部"]!.a.线索).toBe(1);
    });
  });
});
