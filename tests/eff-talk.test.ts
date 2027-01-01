/**
 * T-0206 有效沟通一档：纯函数（周怎么划、分组怎么认、地址栏、拼行）。时钟一律注入固定瞬间，不看真实今天。
 * 周 = 北京时间周一零点起的七天；北京零点前后一分钟、跨年周、周一当天、周日深夜都钉。
 */
import { describe, expect, it } from "vitest";
import { 建组织 } from "@/lib/project-core/org-core";
import {
  周一of, 加天, 最近几周, 读周数, 读哪一周, 读状态, 组长of, 看得到的组们, 收到这一组, 拼人行, 数的写法, 默认周数,
} from "@/packs/board/lib/eff-talk";

const 瞬间 = (s: string) => new Date(s);
/** [UTC 瞬间, 北京所在周的周一] */
const 边界: [string, string][] = [
  ["2020-12-27T15:59:00.000Z", "2020-12-21"], // 北京周日 23:59 → 还是上一周
  ["2020-12-27T16:00:00.000Z", "2020-12-28"], // 北京周一 00:00 → 新的一周
  ["2020-12-28T00:00:00.000Z", "2020-12-28"],
  ["2020-12-31T15:59:59.999Z", "2020-12-28"], // 北京周四 23:59:59，跨年前
  ["2020-12-31T16:00:00.000Z", "2020-12-28"], // 北京 1 月 1 日周五，跨年周还是同一周
  ["2021-01-03T15:59:00.000Z", "2020-12-28"], // 北京周日 23:59，跨年周最后一分钟
  ["2021-01-03T16:00:00.000Z", "2021-01-04"],
  ["2024-02-28T16:00:00.000Z", "2024-02-26"], // 闰年：北京 2-29 周四零点，周一是 2-26
];

describe("周一of：北京时间周一为一周", () => {
  it.each(边界)("%s → 周一 %s", (s, 周一) => expect(周一of(瞬间(s))).toBe(周一));
  it("加天：跨月 / 跨年 / 闰年", () => {
    expect(加天("2020-12-28", 7)).toBe("2021-01-04");
    expect(加天("2024-03-01", -1)).toBe("2024-02-29");
    expect(加天("2021-03-01", -1)).toBe("2021-02-28");
  });
});

describe("最近几周", () => {
  it("n 周、老的在前、最后一周是本周；每周七天、首尾相接，开始是北京周一零点", () => {
    const 周们 = 最近几周(瞬间("2021-01-02T04:00:00.000Z"), 8);
    expect(周们).toHaveLength(8);
    expect(周们[7].起).toBe("2020-12-28");
    expect(周们[0].起).toBe("2020-11-09");
    for (let i = 0; i < 7; i++) expect(周们[i].止.getTime()).toBe(周们[i + 1].始.getTime());
    for (const w of 周们) expect(w.止.getTime() - w.始.getTime()).toBe(7 * 24 * 3600_000);
    expect(周们[7].始.toISOString()).toBe("2020-12-27T16:00:00.000Z");
    expect(周们[6].标).toBe("12-21");
    expect(周们[7].标).toBe("12-28");
  });
  it("本周周一当天零点那一刻：本周 = 刚开始的这一周", () => {
    const 周们 = 最近几周(瞬间("2020-12-27T16:00:00.000Z"), 4);
    expect(周们[3].起).toBe("2020-12-28");
    expect(周们[2].起).toBe("2020-12-21");
  });
  it("注入同一时钟，结果不依赖真实今天", () => {
    const a = 最近几周(瞬间("2020-12-30T04:00:00.000Z"), 8).map((w) => w.起);
    const b = 最近几周(瞬间("2020-12-30T04:00:00.000Z"), 8).map((w) => w.起);
    expect(a).toEqual(b);
  });
});

describe("地址栏", () => {
  it("周数只认 4 / 8 / 12，默认 8", () => {
    expect(读周数()).toBe(默认周数);
    expect(读周数("12")).toBe(12);
    expect(读周数("5")).toBe(默认周数);
    expect(读周数("abc")).toBe(默认周数);
  });
  it("哪一周只认区间里有的周一；状态只认 ok / bad", () => {
    const 周们 = 最近几周(瞬间("2020-12-30T04:00:00.000Z"), 4);
    expect(读哪一周("2020-12-28", 周们)).toBe("2020-12-28");
    expect(读哪一周("2020-12-29", 周们)).toBe("");
    expect(读哪一周("2020-01-06", 周们)).toBe("");
    expect(读哪一周(undefined, 周们)).toBe("");
    expect(读状态("ok")).toBe("ok");
    expect(读状态("bad")).toBe("bad");
    expect(读状态("x")).toBe("");
  });
});

describe("组：一位销售管理加 TA 带的下属", () => {
  const org = 建组织(
    ["boss", "ma", "a1", "a2", "mb", "b1", "solo"].map((id) => ({ id, role: "SALES", active: true })),
    [
      { userId: "boss", deptId: null, bizRole: "director", line: null, managerId: null, dottedManagerId: null },
      { userId: "ma", deptId: null, bizRole: "sales_mgr", line: null, managerId: "boss", dottedManagerId: null },
      { userId: "a1", deptId: null, bizRole: "sales", line: null, managerId: "ma", dottedManagerId: null },
      { userId: "a2", deptId: null, bizRole: "sales", line: null, managerId: "ma", dottedManagerId: null },
      { userId: "mb", deptId: null, bizRole: "sales_mgr", line: null, managerId: "boss", dottedManagerId: null },
      { userId: "b1", deptId: null, bizRole: "sales", line: null, managerId: "mb", dottedManagerId: null },
      { userId: "solo", deptId: null, bizRole: "sales", line: null, managerId: null, dottedManagerId: null },
    ],
    [],
  );
  it("组长 = 自己是销售管理就是自己，否则看直属上级是不是销售管理；别的 / 不在组织里（停用）= null", () => {
    expect(组长of(org, "ma")).toBe("ma");
    expect(组长of(org, "a1")).toBe("ma");
    expect(组长of(org, "b1")).toBe("mb");
    expect(组长of(org, "solo")).toBeNull();
    expect(组长of(org, "boss")).toBeNull();
    expect(组长of(org, "gone")).toBeNull();
  });
  it("看得到的组：不限人 = 全部组；销售管理 = 自己那组；销售 = 自己所在组", () => {
    expect(看得到的组们(org, undefined).sort()).toEqual(["ma", "mb"]);
    expect(看得到的组们(org, ["ma", "a1", "a2"])).toEqual(["ma"]);
    expect(看得到的组们(org, ["b1"])).toEqual(["mb"]);
    expect(看得到的组们(org, ["solo"])).toEqual([]);
  });
  it("选一组：范围收成 原范围 ∩ 这一组；组不在能看的里面 = 当没选，范围不扩大", () => {
    expect(收到这一组(org, undefined, "ma").谁?.slice().sort()).toEqual(["a1", "a2", "ma"]);
    expect(收到这一组(org, ["ma", "a1", "a2", "mb", "b1"], "mb")).toEqual({ 谁: ["mb", "b1"], 组: "mb" });
    expect(收到这一组(org, ["mb", "b1"], "ma")).toEqual({ 谁: ["mb", "b1"], 组: "" });
    expect(收到这一组(org, ["solo"], "ma")).toEqual({ 谁: ["solo"], 组: "" });
    expect(收到这一组(org, undefined, undefined).组).toBe("");
  });
});

describe("拼人行", () => {
  const 周们 = 最近几周(瞬间("2020-12-30T04:00:00.000Z"), 2);
  const 名 = new Map([["a", "甲"], ["b", "乙"], ["c", "丙"]]);
  const 组名 = new Map([["g", "管 组"]]);
  const 组of = (id: string) => (id === "a" || id === "b" ? "g" : null);
  it("没数的范围内的人也摆一行；有数的范围外的人（如停用）也摆；同组挨着、组外最后；合计对得上", () => {
    const 计数 = {
      有效: [new Map([["a", 3], ["x", 1]]), new Map([["a", 2], ["b", 6]])],
      无效: [new Map([["a", 1]]), new Map()],
      转走: [new Map(), new Map([["b", 2]])],
    };
    const r = 拼人行(周们, 计数, ["a", "b", "c"], 名, 组名, 组of);
    expect(r.人们.map((x) => x.id)).toEqual(["b", "a", "x", "c"]);
    expect(r.人们.find((x) => x.id === "c")!.合计).toEqual({ 有效: 0, 无效: 0, 转走: 0 });
    expect(r.人们.find((x) => x.id === "x")!.名).toBe("—");
    expect(r.人们.find((x) => x.id === "a")!.各周).toEqual([{ 有效: 3, 无效: 1, 转走: 0 }, { 有效: 2, 无效: 0, 转走: 0 }]);
    expect(r.周合计).toEqual([{ 有效: 4, 无效: 1, 转走: 0 }, { 有效: 8, 无效: 0, 转走: 2 }]);
    expect(r.合计).toEqual({ 有效: 12, 无效: 1, 转走: 2 });
  });
  it("写法：有效 X 条、无效 Y 条（不写百分比）；两个都是 0 写「—」", () => {
    expect(数的写法({ 有效: 12, 无效: 3 })).toBe("有效 12 条、无效 3 条");
    expect(数的写法({ 有效: 0, 无效: 4 })).toBe("有效 0 条、无效 4 条");
    expect(数的写法({ 有效: 0, 无效: 0 })).toBe("—");
    expect(数的写法({ 有效: 1, 无效: 1 })).not.toMatch(/%|率/);
  });
});
