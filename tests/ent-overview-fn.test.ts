/**
 * UI-03 /overview 功能（2-一-3a、2-一-3c）：
 *   3a 切页签时把别的页签的参数清掉（卡点 → 数据不再带着 tv=topic 之类的残留），地址栏与主体一致
 *   3c 数据页签「按负责人」表多两列「逾期任务 / 超时未跟」：数字点进该负责人的异常清单；范围同表（看板的人给的那一圈），不扩大
 * 全部用固定时钟、不写死日历日期。
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { dayjs } from "@/lib/utils";
import { 换页签查询, 逾期按人 } from "@/packs/board/lib/board-todos";
import { 按负责人数 } from "@/lib/project/review-extras";
import { 异常数格, 异常去处 } from "@/packs/board/ui/overview/OwnerAnomalyCell";

const 查 = (s: string) => new URLSearchParams(s);

describe("3a 换页签清别的页签的参数", () => {
  it("沟通（主题档）→ 数据：tv / tw / ts / t / m / p 都清掉，tab 改成 data，人员和批次留着", () => {
    const q = 换页签查询(查("tab=talk&tv=topic&tw=mine&ts=待回复&t=custom&tf=a&tt=b&m=x&p=3&ownerId=u1&batch=B1"), "data");
    expect(q.get("tab")).toBe("data");
    for (const k of ["tv", "tw", "ts", "t", "tf", "tt", "m", "p"]) expect(q.has(k), k).toBe(false);
    expect(q.get("ownerId")).toBe("u1");
    expect(q.get("batch")).toBe("B1");
  });
  it("卡点 → 数据：b 开头的筛选都清掉", () => {
    const q = 换页签查询(查("tab=block&bm=1&bo=1&br=r&bt=t&bi=i&bp=p&bv=list&ownerId=u1"), "data");
    for (const k of ["bm", "bo", "br", "bt", "bi", "bp", "bv"]) expect(q.has(k), k).toBe(false);
    expect(q.get("tab")).toBe("data");
    expect(q.get("ownerId")).toBe("u1");
  });
  it("数据 → 任务：tab 明写 todo，人员、时间视图、批次留着（切回数据还是那一段）", () => {
    const q = 换页签查询(查("tab=data&view=自定义&from=a&to=b&batch=B1&ownerId=u1&p=2"), "todo");
    expect(q.get("tab")).toBe("todo");
    expect(q.get("ownerId")).toBe("u1");
    expect(q.get("view")).toBe("自定义");
    expect(q.get("batch")).toBe("B1");
    expect(q.has("p")).toBe(false);
  });
  it("任务 → 卡点：f / lay / kind 清掉", () => {
    const q = 换页签查询(查("tab=todo&f=overdue&lay=list&kind=x&p=2"), "block");
    for (const k of ["f", "lay", "kind", "p"]) expect(q.has(k), k).toBe(false);
  });
  it("切到同一个页签（点自己）：自己的参数留着，只把页码去掉", () => {
    const q = 换页签查询(查("tab=talk&tv=topic&tw=mine&p=3"), "talk");
    expect(q.get("tv")).toBe("topic");
    expect(q.get("tw")).toBe("mine");
    expect(q.has("p")).toBe(false);
  });
  it("没带 tab 只带 view（首页链来的「本月」）切到任务：tab 明写 todo，不会再被当成要看数", () => {
    const q = 换页签查询(查("view=本月"), "todo");
    expect(q.get("tab")).toBe("todo");
  });
});

describe("3c 逾期任务按人数（范围同按负责人表，不扩大）", () => {
  const 今 = dayjs(4_000_000_000_000); // 固定时钟，年份远在将来
  const 前 = (天: number | null) => (天 === null ? null : 今.subtract(天, "day").format("YYYY-MM-DDTHH:mm:ss"));
  const 行 = [
    { key: "a1", 时间: 前(5), ownerId: "sales1" },
    { key: "a2", 时间: 前(4), ownerId: "sales1" },
    { key: "b1", 时间: 前(3), ownerId: "sales2" },
    { key: "c1", 时间: 前(-5), ownerId: "sales1" }, // 没逾期
    { key: "d1", 时间: 前(null), ownerId: "sales2" }, // 没定时间不算逾期
    { key: "e1", 时间: 前(14), ownerId: "other" },
  ];
  it("总管理（不限人）：每个人都有数", () => {
    const m = 逾期按人(行, { now: 今 });
    expect(m.get("sales1")).toBe(2);
    expect(m.get("sales2")).toBe(1);
    expect(m.get("other")).toBe(1);
  });
  it("销售管理（自己 + 下属一圈）：圈外的人没有数", () => {
    const m = 逾期按人(行, { 只看: ["sales1", "sales2"], now: 今 });
    expect(m.get("sales1")).toBe(2);
    expect(m.get("sales2")).toBe(1);
    expect(m.has("other")).toBe(false);
  });
  it("销售（只自己）：只有自己", () => {
    const m = 逾期按人(行, { 只看: "sales1", now: 今 });
    expect([...m.keys()]).toEqual(["sales1"]);
    expect(m.get("sales1")).toBe(2);
  });
});

describe("3c 超时未跟进按人数（判定在库里用例）", () => {
  it("按负责人 id 数项目", () => {
    expect(按负责人数([{ ownerId: "a" }, { ownerId: "b" }, { ownerId: "a" }])).toEqual({ a: 2, b: 1 });
    expect(按负责人数([])).toEqual({});
  });
});

describe("3c 数字格", () => {
  const 渲 = (n: number | null | undefined, 去: string) => renderToStaticMarkup(createElement(异常数格, { 数: n, 去 }));
  it(">0 是链接去异常清单", () => {
    const h = 渲(3, "/x?y=1");
    expect(h).toContain('href="/x?y=1"');
    expect(h).toContain(">3<");
  });
  it("0 不是链接，写 0", () => {
    const h = 渲(0, "/x");
    expect(h).not.toContain("<a");
    expect(h).toContain(">0<");
  });
  it("没开 / 没数（null、undefined）写「—」", () => {
    expect(渲(null, "/x")).toContain("—");
    expect(渲(undefined, "/x")).toContain("—");
    expect(渲(null, "/x")).not.toContain("<a");
  });
  it("钻取地址：逾期去任务页签的逾期卡并带人；超时未跟去任务页签的超时未跟进清单并带人", () => {
    expect(异常去处.逾期("u 1")).toBe("/overview?tab=todo&f=overdue&ownerId=u%201");
    expect(异常去处.超时未跟("u 1")).toBe("/overview?tab=todo&f=overdue-follow&ownerId=u%201");
  });
});
