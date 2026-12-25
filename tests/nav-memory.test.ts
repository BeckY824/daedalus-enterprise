/**
 * 左栏每一项记住上次停在哪（T-0903，lib/list-return.ts 末段）：纯函数和读写，没有 window 走内存兜底。
 * 点来点去、滚动、记录看不到，见 nav-memory.ui.test.ts（真壳）
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { 去一次性, 归属, 忘导航, 导航快照, 解析导航, 记一项, 记导航, 记左栏去, 记直达, 记进入, 记后退, 设列表主人, 清列表记忆, 左栏回来的根, 进来可还原, 是记录页, 记页位, 读页位, 改去, 拦左栏, 补左栏去, 送回地址 } from "@/lib/list-return";
import { 底栏亮根 } from "@/lib/enterprise/mobile-tabs";
import { 企业版亮项 } from "@/lib/enterprise/nav";

const 本来 = (p: string) => ({ 左: 企业版亮项(p, null) ?? (p === "/settings" ? p : "/dashboard"), 底: 底栏亮根(p) });
/** 停到这一页（外壳 ListMemory 做的那几件）；回左栏亮哪一项 */
const 到 = (href: string) => {
  const p = href.split("?")[0];
  记进入(p, 本来(p));
  const 谁 = 归属(p, 本来(p));
  记导航(谁, p, 去一次性(href));
  return 谁.左;
};
const 记的 = () => 解析导航(导航快照());

beforeEach(() => { 设列表主人(null); 清列表记忆(); 到("/dashboard"); 设列表主人("甲"); });

describe("记录归从哪一项点进去的", () => {
  // 左栏上能点进记录的每一项都过一遍；线索、联系人、跟进、项目不在左栏，算在「客户」里
  for (const [从, 项] of [["/pool", "/pool"], ["/channels", "/channels"], ["/overview", "/overview"], ["/invoicing", "/invoicing"], ["/coach-desk", "/coach-desk"], ["/skill-score", "/skill-score"], ["/script-library", "/script-library"], ["/customers", "/customers"], ["/leads", "/customers"], ["/contacts", "/customers"], ["/follow-ups/plans", "/customers"], ["/projects", "/customers"]] as const) {
    it(`从 ${从} 点进客户详情：归 ${项}，左栏亮它，别的项不动`, () => {
      到("/customers/own?project=p9");
      到("/dashboard");
      到(从);
      expect(到("/customers/c1?project=p1")).toBe(项);
      expect(记的()[项]).toBe("/customers/c1?project=p1");
      if (项 !== "/customers") expect(记的()["/customers"]).toBe("/customers/own?project=p9");
    });
  }
  it("首页、设置、搜索 / 通知 / 收藏、直接打开：按路径本来的那一项（客户）", () => {
    expect(到("/customers/c1")).toBe("/customers");
    到("/settings");
    expect(到("/customers/c2")).toBe("/customers");
    到("/pool");
    记直达(true);
    expect(到("/customers/c3")).toBe("/customers");
  });
  it("在公海的详情里换到另一位、换项目：还是公海；后退回到那位也认得", () => {
    到("/pool"); 到("/customers/c1");
    expect(到("/customers/c2")).toBe("/pool");
    到("/customers");
    记后退();
    expect(到("/customers/c2")).toBe("/pool");
  });
  it("疑似重复、合并申请、冷项目是工作页，不是一条记录", () => {
    for (const p of ["/customers/dupes", "/customers/merge-requests", "/projects/cold", "/projects/handover"]) expect(是记录页(p)).toBe(false);
    到("/pool");
    expect(到("/customers/dupes")).toBe("/customers");
  });
  it("两项停在同一位客户上：点另一项，地址不变、归属换过去", () => {
    到("/customers"); 到("/customers/c1"); 到("/pool"); 到("/customers/c1");
    expect(归属("/customers/c1", 本来("/customers/c1")).左).toBe("/pool");
    记左栏去("/customers/c1", "/customers");
    expect(归属("/customers/c1", 本来("/customers/c1")).左).toBe("/customers");
  });
});

describe("回来", () => {
  it("点左栏回来算「回来」（筛选、勾选还原）；下一页就不算了", () => {
    到("/channels?view=x"); 到("/dashboard");
    记左栏去("/channels?view=x", "/channels");
    expect(进来可还原("/channels")).toBe(true);
    到("/channels?view=x");
    expect(左栏回来的根("/channels")).toBe("/channels");
    到("/overview");
    expect(左栏回来的根("/overview")).toBeNull();
    expect(进来可还原("/overview")).toBe(false);
  });
  it("手机底栏自己一份：从跟进进的客户归「待办」，左栏那份归客户", () => {
    到("/follow-ups/plans"); 到("/customers/c1");
    expect(记的()).toMatchObject({ "m:/follow-ups/plans": "/customers/c1", "/customers": "/customers/c1", "外:m:/follow-ups/plans": "/follow-ups/plans" });
    expect(记的()["m:/customers"]).toBeUndefined();
  });
  it("打不开了：记着它的每一项都忘掉，别的留着", () => {
    到("/pool"); 到("/customers/c1?project=p"); 到("/overview?tab=block");
    忘导航("/customers/c1");
    expect(记的()["/pool"]).toBeUndefined();
    expect(记的()["外:/pool"]).toBe("/pool");
    expect(记的()["/overview"]).toBe("/overview?tab=block");
  });
});

it("一次性参数不记，筛选和页签留着", () => {
  for (const k of ["landed", "new", "import", "do", "focus", "giveup", "merged", "crec", "frec", "建项目", "hl", "highlight"]) expect(去一次性(`/customers/c1?project=p&${k}=1#a`)).toBe("/customers/c1?project=p");
  expect(去一次性("/dashboard?q=问一句")).toBe("/dashboard");
  expect(去一次性("/dashboard?c=t1")).toBe("/dashboard?c=t1");
  expect(去一次性("/script-library?q=报价")).toBe(`/script-library?${new URLSearchParams({ q: "报价" })}`);
  expect(去一次性("/objections?o=1&tab=mine")).toBe("/objections?tab=mine");
  expect(去一次性("/follow-ups/plans?customer=c1&new=1")).toBe("/follow-ups/plans");
});

it("换人看不到上一个人的；退出清掉；站外地址、坏数据不认", () => {
  到("/pool"); 到("/customers/c1"); 记页位("/customers/c1", 300, [[1, 40]]);
  设列表主人("乙");
  expect(记的()).toEqual({});
  expect(读页位("/customers/c1")).toBeNull();
  设列表主人("甲");
  expect(读页位("/customers/c1")).toEqual({ y: 300, 内: [[1, 40]] });
  清列表记忆();
  expect(记的()).toEqual({});
  记一项("/pool", "//evil.example"); 记一项("/pool", "https://evil.example"); 记一项("/pool", "/\\evil.example");
  expect(记的()).toEqual({});
  expect(解析导航("坏")).toEqual({});
});

it("滚动位置表里没有搜索词和号码，换了搜索词认得出不是同一页", () => {
  const 库 = new Map<string, string>();
  vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => 库.get(k) ?? null, setItem: (k: string, v: string) => void 库.set(k, v) } });
  记页位("/customers?keyword=13800000000", 300, []);
  记页位("/customers/c1?project=p1", 40, []);
  记页位("/customers", 7, []);
  const 存 = [...库.values()].join();
  expect(存).not.toContain("13800000000");
  expect(存).not.toContain("keyword");
  expect(读页位("/customers?keyword=13800000000")?.y).toBe(300);
  expect(读页位("/customers?keyword=13900000000")).toBeNull();
  expect(读页位("/customers")?.y).toBe(7);
  vi.unstubAllGlobals();
});

it("从一位的详情里点通知、搜索打开另一位：算新点开的，不套上回的沟通筛选；点正文里的照旧算接着看", () => {
  到("/customers"); 到("/customers/c1");
  expect(进来可还原("/customers/c2")).toBe(true);
  记直达(true);
  expect(进来可还原("/customers/c2")).toBe(false);
  expect(进来可还原("/customers")).toBe(true);
});

it("改去、补左栏去、送回地址", () => {
  到("/overview?tab=block"); 到("/customers/c1"); 到("/dashboard");
  记左栏去("/customers/c1", "/overview");
  改去("/customers/c1?project=p"); // 同一位：不作废
  expect(左栏回来的根("/customers/c1")).toBe("/overview");
  expect(送回地址("/overview")).toBe("/overview?tab=block");
  改去("/customers/c2");
  expect(左栏回来的根("/customers/c1")).toBeNull();
  expect(送回地址("/skill-score")).toBe("/skill-score");
  // 拦下的不是左栏那几颗：不补
  拦左栏({ getAttribute: () => null, closest: () => null } as unknown as Element);
  补左栏去("/customers/c1");
  expect(左栏回来的根("/customers/c1")).toBeNull();
  拦左栏({ getAttribute: () => "/follow-ups/plans", closest: () => ({}) } as unknown as Element);
  补左栏去("/customers/c1");
  expect(归属("/customers/c1", 本来("/customers/c1"))).toEqual({ 左: "/customers", 底: "/follow-ups/plans" });
});
