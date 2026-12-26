// 依据：用户 12-25 一轮审看（跟进计划换公用清单件）：行是 .kit-row。
import { describe, it, expect, beforeEach, vi } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { 记进入, 记后退, 设列表主人, 清列表记忆 } from "@/lib/list-return";
import { 抽屉里, 记沟通链接, 记抽屉去, 读抽屉回程, 抽屉走到, 要开回抽屉, 存完回抽屉 } from "@/lib/drawer-return";
import PlansProjectGroup from "@/app/(app)/follow-ups/plans/PlansProjectGroup";

/** T-1071：从抽屉点客户进去，回来抽屉开回原样 */
const 现场 = { y: 320, n: "100,50,50,50", 项目显: { "我的:逾期": 200 } };
function 点(href: string, 改: Record<string, unknown> = {}) {
  const a = { getAttribute: (k: string) => (k === "href" ? href : null) };
  记抽屉去({ target: { closest: () => a } as unknown as EventTarget, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...改 }, 现场);
}
/** 外壳换页：列表记忆和抽屉回程各报一声 */
const 走 = (p: string) => { 记进入(p); 抽屉走到(p); };

// 测试环境是 node：只补用到的地址栏和 sessionStorage
const 地址 = { pathname: "/", search: "" };
const 存 = new Map<string, string>();
const sessionStorage = {
  getItem: (k: string) => 存.get(k) ?? null, setItem: (k: string, v: string) => void 存.set(k, v), removeItem: (k: string) => void 存.delete(k),
  get length() { return 存.size; }, key: (i: number) => [...存.keys()][i] ?? null,
};
const 换地址 = (href: string) => { const [p, q] = href.split("?"); 地址.pathname = p; 地址.search = q ? `?${q}` : ""; };

beforeEach(() => {
  vi.stubGlobal("window", { location: 地址, sessionStorage });
  清列表记忆();
  存.clear();
  设列表主人("u1");
  换地址("/customers?q=a");
  走("/settings");
  走("/customers");
});

describe("抽屉回程", () => {
  it("点客户名的地址带开记沟通框和 focus", () => {
    expect(记沟通链接("c1", "plan:p1")).toBe("/customers/c1?do=followup&focus=plan:p1");
  });
  it("进详情再后退回来：要开回，带着滚动、n、项目组条数", () => {
    点(记沟通链接("c1", "plan:p1"));
    走("/customers/c1");
    记后退();
    走("/customers");
    expect(要开回抽屉("/customers")).toEqual({ 从: "/customers?q=a", 去: "/customers/c1", ...现场 });
  });
  it("中途走到别的页：这一趟作废", () => {
    点("/customers/c1");
    走("/customers/c1");
    走("/dashboard");
    走("/customers");
    expect(要开回抽屉("/customers")).toBeNull();
  });
  it("从别处进列表（不是从详情回来）不开", () => {
    点("/customers/c1");
    expect(要开回抽屉("/customers")).toBeNull();
  });
  it("新标签页打开、非记录页链接都不记", () => {
    点("/customers/c1", { metaKey: true });
    点("/customers/c1", { button: 1 });
    点("/follow-ups/plans?scope=mine");
    expect(读抽屉回程()).toBeNull();
  });
  it("地址栏直接进原列表：不开，记录用掉，之后刷新、点客户再返回都不开", async () => {
    点("/customers/c1");
    走("/customers/c1");
    // 输地址 = 整页重新载入：模块里的换页记忆是空的，sessionStorage 还在
    const 新载入 = async () => {
      vi.resetModules();
      const 列 = await import("@/lib/list-return"), 屉 = await import("@/lib/drawer-return");
      列.设列表主人("u1");
      列.记进入("/customers");
      屉.抽屉走到("/customers");
      return 屉.要开回抽屉("/customers");
    };
    换地址("/customers");
    expect(await 新载入()).toBeNull();
    vi.stubGlobal("performance", { getEntriesByType: () => [{ type: "reload" }] });
    expect(await 新载入()).toBeNull();
  });
  it("抽屉进甲没记、转到乙再回甲：之后在甲新记不送回列表；返回列表照旧开回", () => {
    const 去过: string[] = [];
    点(记沟通链接("c1", "plan:p1"));
    for (const p of ["/customers/c1", "/customers/c2", "/customers/c1"]) { 换地址(p); 走(p); }
    存完回抽屉((h) => 去过.push(h));
    expect(去过).toEqual([]);
    记后退();
    走("/customers");
    expect(要开回抽屉("/customers")?.从).toBe("/customers?q=a");
  });
  it("换人读不到；退出清掉", () => {
    点("/customers/c1");
    设列表主人("u2");
    expect(读抽屉回程()).toBeNull();
    设列表主人("u1");
    清列表记忆();
    expect(读抽屉回程()).toBeNull();
  });
  it("存完沟通：只有抽屉点进来的那一位回原列表", () => {
    const 去过: string[] = [];
    点(记沟通链接("c1", "plan:p1"));
    换地址("/customers/c2");
    存完回抽屉((h) => 去过.push(h));
    换地址("/customers/c1");
    存完回抽屉((h) => 去过.push(h));
    expect(去过).toEqual(["/customers?q=a"]);
  });
});

describe("项目下一步「再看」条数", () => {
  const 项目 = Array.from({ length: 250 }, (_, i) => ({ key: `project:${i}`, id: String(i), 项目名: `项目${i}`, 下一步: null, 时间: "", ownerId: "u1", ownerName: "甲", 进不了: true }));
  it("抽屉里按记下的条数摆，整页照旧 100", () => {
    const 摆 = (记: Record<string, number> | null) =>
      renderToString(createElement(抽屉里.Provider, { value: 记 }, createElement(PlansProjectGroup, { 名: "我的:逾期", 项目, 看全部: false, 只有我: true }))).match(/class="kit-row"/g)!.length;
    expect(摆({ "我的:逾期": 200 })).toBe(200);
    expect(摆(null)).toBe(100);
  });
});
