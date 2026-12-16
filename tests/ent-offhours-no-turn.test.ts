/**
 * E-1141 / E-1243 / E-1240：夜间、休息日接到的线索「占额度、不占轮次」（lib/enterprise/assign-slot.ts + lead-assign.ts 排序数）。
 * 口径：额度满没满数全部条数；轮次分两个——日常轮次只比日常条数；夜间和休息日合用一个非日常轮次，不比条数，
 * 比「本月最近一次非日常分到的时刻」（最早的先，没分到过的最先），不做起算补（只从排序数里去掉、或比条数，都会让夜里一直挑中同几个人）。时段在分配那一刻记下（EntLeadAssign.slot），不事后按日历推。
 * 时钟全部注入：周几、钟点按公司日历现扫出来（find 一个这样的日子），不写死任何日期；期望值跟着输入走。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "市场", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 自动分配线索, 设线部门 } from "@/app/(app)/leads/assign-actions";
import { 按行数已分, 起算补, 挑接手人, 前面几条, 满了, 排序数, 不设配额key, 自动分配不参与key, type 候选人, type 分配行 } from "@/lib/enterprise/lead-assign";
import { 时段of, 当前时段, 是非日常 } from "@/lib/enterprise/assign-slot";
import { 刷新公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";
import { 找日 } from "./offhours-clock";
import { 设接收时钟 } from "@/lib/enterprise/receive-clock";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 估算轮到, 读挑人底子, 快轮到提醒 } from "@/lib/enterprise/assign-eta";
import { 读组织 } from "@/lib/enterprise/org";
import { 规则 } from "@/lib/enterprise/rules";
import { 快轮到kind } from "@/lib/enterprise/assign-eta";

const 日 = 24 * 3600 * 1000;
/** 模拟用的固定起点（毫秒数，远早于任何「近期」；只当相对时间用，不是日历日期） */
const 基 = 1e12;
/** 按公司日历现扫「一个这样的日子」的北京钟点时刻（tests/offhours-clock.ts），不写死日期 */
const 找 = 找日;
afterEach(() => { 设免打扰(null); }); // 接收时钟的全局钉（setup-receive-clock.ts）不动，用例自己按需覆盖

describe("时段判定（纯函数，注入时钟）", () => {
  it("工作日白天 = 日常；工作日夜里（含零点后、早 8:30 前）= 夜间；休息日整天 = 休息日", async () => {
    await 刷新公司自定日();
    expect(时段of(await 找(true, "10:00"))).toBe("日常");
    expect(时段of(await 找(true, "23:00"))).toBe("夜间");
    expect(时段of(await 找(true, "07:30"))).toBe("夜间");
    expect(时段of(await 找(true, "08:30"))).toBe("日常");
    expect(时段of(await 找(false, "10:00"))).toBe("休息日");
    expect(时段of(await 找(false, "23:30"))).toBe("休息日");
    expect([是非日常("日常"), 是非日常("夜间"), 是非日常("休息日"), 是非日常(null), 是非日常(undefined)]).toEqual([false, true, true, false, false]);
  });

  it("免打扰关着 = 没有夜间：夜里仍是日常；休息日不受影响", async () => {
    await 刷新公司自定日();
    设免打扰(undefined, false);
    expect(时段of(await 找(true, "23:00"))).toBe("日常");
    expect(时段of(await 找(false, "23:00"))).toBe("休息日");
  });

  it("免打扰改了起止，按改后的算（时段在分配那一刻记下，之后改设置不动老行）", async () => {
    await 刷新公司自定日();
    设免打扰({ 起: 20, 止: 7 });
    expect(时段of(await 找(true, "20:30"))).toBe("夜间");
    expect(时段of(await 找(true, "07:30"))).toBe("日常");
  });

  it("当前时段 走注入的接收时钟", async () => {
    const 周六 = await 找(false, "11:00");
    设接收时钟(() => 周六);
    expect(await 当前时段()).toBe("休息日");
    expect(await 当前时段(await 找(true, "10:00"))).toBe("日常");
  });
});

// —— 纯模拟：和真分配同一套（按行数已分 → 起算补 → 挑接手人），分一条就记一行，时段由「这一刻」定 ——
const 十人 = Array.from({ length: 10 }, (_, i) => `P${i + 1}`);
const 候选们 = (ids: string[], 非日常轮: boolean): 候选人[] => ids.map((userId, i) => ({ userId, 已分: 0, 配额: null, 进池: new Date(基 + i * 日), ...(非日常轮 ? { 本次非日常: true } : {}) }));
const 月初 = new Date(基 + 400 * 日); // 候选的进池都在月初之前（相对起点 + 0..9 天），不触发起算补；要测起算补的用例自己给 起算
function 分(行们: 分配行[], 能接: string[], 非日常轮: boolean, 起算 = new Map<string, Date>(), 在池 = 十人, 配额?: Record<string, number>): string | null {
  const 不参与 = new Set(在池.filter((id) => !能接.includes(id)));
  const 底 = 候选们(在池, 非日常轮).map((c) => ({ ...c, 配额: 配额?.[c.userId] ?? null }));
  const 排 = 起算补(按行数已分(底, 行们), 起算, 行们, 不参与, 月初);
  const 谁 = 挑接手人(排, 不参与, true, !配额);
  if (谁) 行们.push({ toUserId: 谁, at: new Date(基 + 500 * 日 + 行们.length * 1000), ...(非日常轮 ? { 非日常: true } : {}) });
  return 谁;
}
const 数 = (行们: readonly 分配行[]) => { const m: Record<string, number> = {}; for (const r of 行们) m[r.toUserId] = (m[r.toUserId] ?? 0) + 1; return m; };

describe("占额度、不占轮次（10 人例：3 人周末开着）", () => {
  it("周末来 15 条：3 人各 5 条；周一 10 条：10 人各 1 条，不给另外 7 人补差", () => {
    const 行们: 分配行[] = [];
    // 周五日常先分 10 条（10 人各 1）
    for (let i = 0; i < 10; i++) 分(行们, 十人, false);
    expect(Object.values(数(行们))).toEqual(Array(10).fill(1));
    const 周末开 = ["P2", "P5", "P9"];
    for (let i = 0; i < 15; i++) expect(周末开).toContain(分(行们, 周末开, true));
    const 周末后 = 数(行们);
    expect(周末开.map((id) => 周末后[id])).toEqual([6, 6, 6]); // 1 + 5：周末的 5 条占额度（已分照算）
    expect(十人.filter((id) => !周末开.includes(id)).map((id) => 周末后[id])).toEqual(Array(7).fill(1));
    // 周一 10 条日常：每人一条（老算法会先给另外 7 人补 5 条差）
    const 前 = { ...周末后 };
    for (let i = 0; i < 10; i++) 分(行们, 十人, false);
    const 周一得 = 十人.map((id) => 数(行们)[id] - 前[id]);
    expect(周一得).toEqual(Array(10).fill(1));
  });

  it("不是只去掉：非日常时段不会一直挑中同一个人（夜间 + 休息日合用一个轮次，在当时能接的人里轮流）", () => {
    const 行们: 分配行[] = [];
    // 他们日常条数不一样：A 3、B 3、C 8
    const 人 = ["A", "B", "C"];
    for (const [id, n] of [["A", 3], ["B", 3], ["C", 8]] as const) for (let i = 0; i < n; i++) 行们.push({ toUserId: id, at: new Date(基 + 500 * 日 + 行们.length * 1000) });
    const 序: (string | null)[] = [];
    for (let i = 0; i < 3; i++) 序.push(分(行们, 人, true, undefined, 人)); // 工作日夜间
    for (let i = 0; i < 3; i++) 序.push(分(行们, 人, true, undefined, 人)); // 休息日
    expect(序).toEqual(["A", "B", "C", "A", "B", "C"]);
    const n = 数(行们);
    expect([n.A, n.B, n.C]).toEqual([5, 5, 10]);
    // 日常轮次回来：日常数 A、B 3，C 8 → 日常只比日常条数
    expect(分(行们, 人, false, undefined, 人)).toBe("A");
  });

  it("额度满没满照算全部条数：周末分的也占额度；日常轮次到满额的人被跳过", () => {
    const 行们: 分配行[] = [];
    const 人 = ["A", "B"];
    const 配额 = { A: 3, B: 10 };
    for (let i = 0; i < 3; i++) 行们.push({ toUserId: "A", at: new Date(基 + 500 * 日 + i * 1000), 非日常: true }); // A 周末 3 条
    // 排序数：日常轮次 A 的日常 = 0（没占轮次）；但已分 3 = 配额 3，满了
    const 底 = 按行数已分(候选们(人, false).map((c) => ({ ...c, 配额: 配额[c.userId as "A" | "B"] })), 行们);
    expect(排序数(底[0])).toBe(0);
    expect(满了(底[0].已分, 3)).toBe(true);
    expect(挑接手人(底, new Set(), true, false)).toBe("B"); // A 比例排序数 0 本最低，但满了不挑
    expect(满了(底[1].已分, 10)).toBe(false);
  });

  it("老数据（没有非日常标记）行为不变：排序数 = 已分，和旧写法同一结果", () => {
    const 行们: 分配行[] = [];
    for (const [id, n] of [["A", 2], ["B", 0], ["C", 1]] as const) for (let i = 0; i < n; i++) 行们.push({ toUserId: id, at: new Date(基 + 500 * 日 + 行们.length * 1000) });
    const 底 = 按行数已分(候选们(["A", "B", "C"], false), 行们);
    expect(底.map(排序数)).toEqual([2, 0, 1]);
    expect(底.map((c) => c.非日常)).toEqual([0, 0, 0]);
    expect(挑接手人(底, new Set(), true, true)).toBe("B");
    expect(前面几条(底, new Set(), true, true, "A")).toBe(3);
  });
});

describe("起算补：两个轮次各补各的", () => {
  it("日常轮次：中途回来的 D 只和同池日常条数比（同池的周末条数不算基数）", () => {
    const 行们: 分配行[] = [];
    const 加 = (id: string, n: number, 非 = false) => { for (let i = 0; i < n; i++) 行们.push({ toUserId: id, at: new Date(基 + 500 * 日 + i * 1000), ...(非 ? { 非日常: true } : {}) }); };
    加("A", 6); 加("B", 4); 加("B", 9, true); // B 日常 4、周末 9
    const 回来 = new Map([["D", new Date(基 + 600 * 日)]]);
    const 池 = ["A", "B", "D"];
    const 底 = 起算补(按行数已分(候选们(池, false), 行们), 回来, 行们, new Set(), 月初);
    const D = 底.find((c) => c.userId === "D")!;
    expect(D.补).toBe(4); // 基数 = 同池日常最少的 B 的 4，不是 13
    expect(排序数(D)).toBe(4);
    expect(满了(D.已分 - (D.补 ?? 0), 3)).toBe(false); // 额度数 = 实数 0
  });

  it("非日常轮次不做起算补：D 回来不补条数（补 = 空）；按时刻轮流，没分到过的最先", () => {
    const 行们: 分配行[] = [];
    const 加 = (id: string, n: number, 非 = false) => { for (let i = 0; i < n; i++) 行们.push({ toUserId: id, at: new Date(基 + 500 * 日 + 行们.length * 1000), ...(非 ? { 非日常: true } : {}) }); };
    加("A", 7, true); 加("B", 5, true); 加("B", 20);
    const 回来 = new Map([["D", new Date(基 + 600 * 日)]]);
    const 池 = ["A", "B", "D", "E"];
    const 底 = 起算补(按行数已分(候选们(池, true), 行们), 回来, 行们, new Set(["E"]), 月初);
    const D = 底.find((c) => c.userId === "D")!;
    expect(D.补).toBeUndefined();
    expect(D.已分).toBe(0);
    expect(挑接手人(底, new Set(["E"]), true, true)).toBe("D"); // 没分到过的最先
  });
});

describe("非日常轮次：按最近一次非日常分到的时刻轮流（不比条数）", () => {
  it("① 周末 3 人各接 5 条后，工作日夜间来 20 条、10 人都能接：每人 2 条（不是全给另外 7 人）", () => {
    const 行们: 分配行[] = [];
    for (let i = 0; i < 10; i++) 分(行们, 十人, false); // 周五日常 10 条
    const 周末开 = ["P2", "P5", "P9"];
    for (let i = 0; i < 15; i++) 分(行们, 周末开, true); // 周末每人 5 条
    const 前 = { ...数(行们) };
    const 夜得: (string | null)[] = [];
    for (let i = 0; i < 20; i++) 夜得.push(分(行们, 十人, true));
    const 后 = 数(行们);
    expect(十人.map((id) => 后[id] - 前[id])).toEqual(Array(10).fill(2));
    // 前 7 条是没在非日常分到过的 7 人（按进池先后），再轮到周末接过的 3 人（上一次分到的最早的先）
    expect(夜得.slice(0, 7)).toEqual(十人.filter((id) => !周末开.includes(id)));
    expect(夜得.slice(7, 10)).toEqual(["P2", "P5", "P9"]);
  });

  it("② 下个周末第 4 人新打开接收：不连收，只比大家多 1 条（补差最多 1 条）", () => {
    const 行们: 分配行[] = [];
    const 开 = ["P2", "P5", "P9"];
    for (let i = 0; i < 15; i++) 分(行们, 开, true); // 上个周末
    const 前 = { ...数(行们) };
    const 四人 = [...开, "P4"];
    for (let i = 0; i < 10; i++) 分(行们, 四人, true); // 下个周末 10 条，P4 新打开
    const 后 = 数(行们);
    const 得 = Object.fromEntries(四人.map((id) => [id, (后[id] ?? 0) - (前[id] ?? 0)]));
    expect(得.P4).toBe(3);
    expect(Math.max(...开.map((id) => 得[id]))).toBe(3);
    expect(得.P4 - Math.min(...开.map((id) => 得[id]))).toBeLessThanOrEqual(1);
  });

  it("③ 估算与真分配逐条一致：每一步每个人的「前面几条」都等于他在后续真分配里第一次被挑中的位置", () => {
    const 行们: 分配行[] = [];
    for (let i = 0; i < 6; i++) 分(行们, 十人, false);
    for (let i = 0; i < 4; i++) 分(行们, ["P2", "P5", "P9"], true);
    for (let 步 = 0; 步 < 12; 步++) {
      const 不参与 = new Set(["P7"]);
      const 底 = 起算补(按行数已分(候选们(十人, true), 行们), new Map(), 行们, 不参与, 月初);
      const 估 = Object.fromEntries(十人.filter((id) => !不参与.has(id)).map((id) => [id, 前面几条(底, 不参与, true, true, id)]));
      const 试: 分配行[] = [...行们];
      const 序: (string | null)[] = [];
      for (let i = 0; i < 12; i++) 序.push(分(试, 十人.filter((id) => !不参与.has(id)), true, undefined, 十人));
      for (const [id, n] of Object.entries(估)) expect(序.indexOf(id)).toBe(n);
      分(行们, 十人.filter((id) => !不参与.has(id)), true, undefined, 十人); // 往下走一条真分配
    }
  });
});

describe("判无效待补：两个轮次里都优先，补发不进条数", () => {
  it("有待补的人先挑（日常、非日常都一样）；补发那条不写算数行，不进已分，也就不进任何轮次", () => {
    for (const 非日常轮 of [false, true]) {
      const 底 = 候选们(["A", "B"], 非日常轮).map((c) => (c.userId === "B" ? { ...c, 已分: 9, ...(非日常轮 ? { 非日常: 9 } : {}), 待补: [new Date(基)] } : c));
      expect(挑接手人(底, new Set(), true, true)).toBe("B");
    }
    // 补发 counted=false → 不在 本月分配行（counted: true 才读）里：已分不变
    expect(按行数已分(候选们(["B"], true), []).map((c) => [c.已分, c.非日常])).toEqual([[0, 0]]);
  });
});

describe("快轮到我估算与真分配一致（非日常轮次）", () => {
  it("估算 N：真分配前 N 条都不给他、第 N+1 条给他", () => {
    const 人 = ["A", "B", "C"];
    const 行们: 分配行[] = [];
    for (const [id, n] of [["A", 4], ["B", 1], ["C", 6]] as const) for (let i = 0; i < n; i++) 行们.push({ toUserId: id, at: new Date(基 + 500 * 日 + 行们.length * 1000), ...(i % 2 ? { 非日常: true } : {}) });
    for (const 非日常轮 of [false, true]) for (const 我 of 人) {
      const 底 = 起算补(按行数已分(候选们(人, 非日常轮), 行们), new Map(), 行们, new Set(), 月初);
      const N = 前面几条(底, new Set(), true, true, 我)!;
      const 真: 分配行[] = [...行们];
      const 得: (string | null)[] = [];
      for (let i = 0; i <= N; i++) 得.push(分(真, 人, 非日常轮, undefined, 人));
      expect(得.slice(0, N)).not.toContain(我);
      expect(得[N]).toBe(我);
    }
  });
});

// —— 走真分配：自动分配线索 记 slot、周末只分给开着的人、周一不补差、估算一致 ——
let 市场: string, 老板: string;
let 内: string[] = [];
let 客户号 = 0;
const 当 = (id: string, name: string) => { mocks.user = { ...mocks.user, id, name }; };
const 建项目 = async (name: string) => {
  const 客户 = (await prisma.customer.create({ data: { name: `客户${++客户号}`, phone: `1390000${String(客户号).padStart(4, "0")}`, salesOwnerId: 市场, addrCountry: "中国", addrProvince: "浙江省" } })).id;
  return (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 市场, creatorId: 市场, bizLine: "内贸" } })).id;
};
const 自动分一条 = async () => {
  当(市场, "市场");
  const r = await 自动分配线索(await 建项目(`线索${客户号 + 1}`), { 项目: true });
  if (!r.ok) throw new Error(r.error);
  return r.toUserId;
};

describe("真分配：时段随分配那一刻记下，周末只分给开着的人，周一不补差", () => {
  let 工作日白天: Date, 休息日白天: Date, 工作日夜里: Date;
  beforeEach(async () => {
    await resetDb();
    客户号 = 0;
    工作日白天 = await 找(true, "10:00");
    休息日白天 = await 找(false, "10:00");
    工作日夜里 = await 找(true, "23:00");
    const 部 = async (name: string) => (await prisma.entDept.create({ data: { name } })).id;
    const 内贸部 = await 部("内贸部");
    const 外贸部 = await 部("外贸部");
    let 第几 = 0;
    const 人 = async (name: string, bizRole: string, deptId: string | null, line: string | null) => {
      第几++;
      const id = (await prisma.user.create({ data: { email: `u${第几}@x`, name, title: "", role: "SALES", password: "x", createdAt: new Date(基 + 第几 * 日) } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole, deptId, line } });
      return id;
    };
    老板 = await 人("老板", "director", null, null);
    市场 = await 人("市场", "marketing_mgr", null, "内贸");
    内 = [];
    for (let i = 1; i <= 6; i++) 内.push(await 人(`内贸销售${i}`, "sales", 内贸部, "内贸"));
    for (const k of [规则.按组织看客户.key, 规则.线索分配.key]) await setSetting(k, true);
    await setSetting(不设配额key, true);
    await setSetting(自动分配不参与key, {});
    当(老板, "老板");
    expect(await 设线部门({ 内贸: [内贸部], 外贸: [外贸部] })).toEqual({ ok: true });
  });

  it("休息日只有开了周末接收的 2 人拿到，各 3 条、记「休息日」；周一 6 条 6 人各 1 条；额度数照算全部条数", async () => {
    // 周末只有 内[1]、内[4] 开着接收
    // 默认已改成「开」（E-1240，12-12）：别的人显式关，不靠默认值
    for (const id of 内) await 存本人接收(id, { 周末假日接收: id === 内[1] || id === 内[4] });
    设接收时钟(() => 休息日白天);
    const 周末得: string[] = [];
    for (let i = 0; i < 6; i++) 周末得.push(await 自动分一条());
    expect(new Set(周末得)).toEqual(new Set([内[1], 内[4]]));
    expect(周末得.filter((x) => x === 内[1]).length).toBe(3);
    expect((await prisma.entLeadAssign.findMany({ select: { slot: true } })).map((r) => r.slot)).toEqual(Array(6).fill("休息日"));

    设接收时钟(() => 工作日白天);
    const 周一得: string[] = [];
    for (let i = 0; i < 6; i++) 周一得.push(await 自动分一条());
    expect([...周一得].sort()).toEqual([...内].sort()); // 6 人各 1 条，不给另外 4 人补差
    expect((await prisma.entLeadAssign.count({ where: { slot: "日常" } }))).toBe(6);
    // 额度数 = 全部条数：内[1] 周末 3 + 周一 1
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 内[1], counted: true } })).toBe(4);
  });

  it("工作日夜里全员都能收：记「夜间」，只在夜里分到的条数里轮流，白天回来的排序不受影响；估算与真分配对得上", async () => {
    设接收时钟(() => 工作日夜里);
    const 夜得: string[] = [];
    for (let i = 0; i < 4; i++) 夜得.push(await 自动分一条());
    expect(夜得).toEqual(内.slice(0, 4)); // 夜里按非日常条数轮流（一直是同一个人 = 失败）
    expect((await prisma.entLeadAssign.findMany({ select: { slot: true } })).every((r) => r.slot === "夜间")).toBe(true);

    设接收时钟(() => 工作日白天);
    const 底 = await 读挑人底子(内);
    expect(底.时段).toBe("日常");
    const 排 = 内.map((id) => 底.排位().find((c) => c.userId === id)!);
    expect(排.map(排序数)).toEqual([0, 0, 0, 0, 0, 0]); // 夜里的 4 条不占日常轮次
    expect(排.map((c) => c.已分)).toEqual([1, 1, 1, 1, 0, 0]); // 但额度数照算
    const m = await 估算轮到(await 读组织());
    const N = (m.get(内[5]) as { 数: number }).数;
    const 真: string[] = [];
    for (let i = 0; i <= N; i++) 真.push(await 自动分一条());
    expect(真.slice(0, N)).not.toContain(内[5]);
    expect(真[N]).toBe(内[5]);
  });

  it("和判无效补发叠加：夜里有待补的人先拿（补发行不算数、不进非日常轮次）；补发不推动夜间轮流，也不抢走白天轮次", async () => {
    设接收时钟(() => 工作日夜里);
    expect([await 自动分一条(), await 自动分一条()]).toEqual(内.slice(0, 2)); // 夜里轮流：内[0]、内[1]
    // 内[4] 有一个待补（判无效记的）：夜里下一条先给他，补发行 counted=false、记「夜间」
    await prisma.entLeadMakeup.create({ data: { userId: 内[4], projectId: "判无效-1", line: "内贸" } });
    expect(await 自动分一条()).toBe(内[4]);
    const 补行 = await prisma.entLeadAssign.findFirst({ where: { toUserId: 内[4] }, select: { counted: true, slot: true } });
    expect(补行).toEqual({ counted: false, slot: "夜间" });
    expect(await prisma.entLeadMakeup.count({ where: { userId: 内[4], usedAt: null } })).toBe(0);
    // 补发那条不进夜间轮次：接下来夜里接着从内[2]、内[3]、内[4]（内[4] 夜里还没算数地分到过，仍是没分到过的最先）轮
    expect([await 自动分一条(), await 自动分一条(), await 自动分一条()]).toEqual([内[2], 内[3], 内[4]]);
    // 白天：内[4] 的补发那条、夜里那条都不占日常轮次
    设接收时钟(() => 工作日白天);
    const 底 = await 读挑人底子(内);
    expect(底.排位().map(排序数)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(底.排位().find((c) => c.userId === 内[4])!.已分).toBe(1); // 额度数只数算数的 1 条，补发那条不数
  });

  it("快轮到提醒：夜里 / 休息日分一条不推；白天进入「前面 3 条内」照推（和白天共用去重键，夜里不占键）", async () => {
    设接收时钟(() => 工作日夜里);
    for (let i = 0; i < 2; i++) await 自动分一条();
    expect(await 快轮到提醒(await 读组织())).toBe(0);
    expect(await prisma.entNotice.count({ where: { kind: 快轮到kind } })).toBe(0);
    设接收时钟(() => 休息日白天);
    for (const id of 内) await 存本人接收(id, { 周末假日接收: true });
    expect(await 快轮到提醒(await 读组织())).toBe(0);
    设接收时钟(() => 工作日白天);
    expect(await 快轮到提醒(await 读组织())).toBeGreaterThan(0);
    expect(await prisma.entNotice.count({ where: { kind: 快轮到kind } })).toBeGreaterThan(0);
  });
});
