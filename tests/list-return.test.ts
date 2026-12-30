/**
 * 列表记住位置 + 「返回列表」（员工反馈 1A，lib/list-return.ts）：纯函数和读写。
 * 真浏览器里回来后筛选、页码、滚动还在，见 e2e-ent/list-return.spec.ts。
 * 这里没有 window：读写走模块里的内存兜底（和存储被禁时同一条路）。
 */
import { 跟随晚开毫秒 } from "@/lib/scroll-follow";
import { describe, it, expect, vi } from "vitest";
import { 列表种of, 是详情页, 页码of, 回列表文字, 记地址, 地址快照, 解析地址们, 订阅地址, 读滚动, 记滚动, 读勾选, 记勾选, 记横滚, 记本地页, 当前列表地址, 设列表主人, 清列表记忆, 记进入, 记后退, 进来可还原, 清勾选, 滚回, 滚回最多等毫秒, 滚回总上限毫秒, 列表行已出现 } from "@/lib/list-return";

describe("认路径", () => {
  it("七张列表：客户 / 公海 / 项目，11-20 起加线索 / 渠道 / 联系人 / 跟进计划；子路径、别的页都不算", () => {
    expect(列表种of("/customers")).toBe("客户");
    expect(列表种of("/pool")).toBe("公海");
    expect(列表种of("/projects")).toBe("项目");
    expect(列表种of("/leads")).toBe("线索");
    expect(列表种of("/channels")).toBe("渠道");
    expect(列表种of("/contacts")).toBe("联系人");
    expect(列表种of("/follow-ups/plans")).toBe("跟进");
    for (const p of ["/customers/abc", "/projects/new", "/pool/x", "/dashboard", "/overview", "/settings", "/follow-ups", "/customersX", ""]) expect(列表种of(p)).toBeNull();
  });

  it("详情页：客户详情、项目详情；项目的新建 / 交接 / 挂靠不算", () => {
    expect(是详情页("/customers/c1")).toBe(true);
    expect(是详情页("/projects/p1")).toBe(true);
    for (const p of ["/projects/new", "/projects/handover", "/projects/attach", "/customers", "/customers/c1/x", "/pool", null, undefined]) expect(是详情页(p)).toBe(false);
  });
});

describe("页码和文字", () => {
  it("页码：没写、乱写、第 1 页都是 1", () => {
    expect(页码of("/customers")).toBe(1);
    expect(页码of("/customers?page=7&keyword=a")).toBe(7);
    expect(页码of("/customers?page=abc")).toBe(1);
    expect(页码of("/customers?page=-3")).toBe(1);
    expect(页码of("/customers?page=2.5")).toBe(1);
  });

  it("「返回客户列表（第 7 页）」；第 1 页不写页码；客户跟着业务叫法；公海、项目", () => {
    expect(回列表文字("客户", "/customers?page=7")).toBe("返回客户列表（第 7 页）");
    expect(回列表文字("客户", "/customers?keyword=a")).toBe("返回客户列表");
    expect(回列表文字("客户", "/customers", "学员")).toBe("返回学员列表");
    expect(回列表文字("公海", "/pool?page=3")).toBe("返回公海（第 3 页）");
    expect(回列表文字("项目", "/projects")).toBe("返回项目列表");
    expect(回列表文字("线索", "/leads?page=2")).toBe("返回线索列表（第 2 页）");
    // 项目模式页名叫「新线索」，返回字和页名一致（#381 实操）
    expect(回列表文字("线索", "/leads", "客户", "新线索")).toBe("返回新线索列表");
    expect(回列表文字("渠道", "/channels")).toBe("返回渠道列表");
    expect(回列表文字("联系人", "/contacts?keyword=a")).toBe("返回联系人列表");
    expect(回列表文字("跟进", "/follow-ups/plans")).toBe("返回跟进计划");
  });
});

describe("记地址", () => {
  it("每种记最近一次的完整地址（筛选、排序、页码、页签原样），最近看的那种记成「最近」；变了才通知", () => {
    let 次 = 0;
    const 退 = 订阅地址(() => 次++);
    记地址("客户", "/customers?keyword=%E5%BC%A0&sort=level-desc&page=3&pageSize=20");
    记地址("公海", "/pool?tab=project&page=2");
    expect(次).toBe(2);
    记地址("公海", "/pool?tab=project&page=2");
    expect(次).toBe(2);
    const 表 = 解析地址们(地址快照());
    expect(表.客户).toBe("/customers?keyword=%E5%BC%A0&sort=level-desc&page=3&pageSize=20");
    expect(表.公海).toBe("/pool?tab=project&page=2");
    expect(表.最近).toBe("公海");
    记地址("客户", "/customers?page=4");
    expect(解析地址们(地址快照())).toMatchObject({ 客户: "/customers?page=4", 公海: "/pool?tab=project&page=2", 最近: "客户" });
    退();
  });

  it("不是这种列表的地址不记（防把人带去别处）；坏数据当没记", () => {
    记地址("客户", "https://evil.example/customers");
    记地址("客户", "/pool?page=9");
    记地址("公海", "/customers/abc");
    expect(解析地址们(地址快照()).客户).toBe("/customers?page=4");
    expect(解析地址们("not json")).toEqual({});
    expect(解析地址们("[1,2]")).toEqual({});
    expect(解析地址们(JSON.stringify({ 客户: "//evil.example", 公海: 3, 最近: "项目" }))).toEqual({});
  });
});

describe("记滚动", () => {
  it("按种记位置和当时的地址；取整、负数当 0；没记过 = null", () => {
    expect(读滚动("项目")).toBeNull();
    记滚动("客户", "/customers?page=4", 1234.6);
    expect(读滚动("客户")).toEqual({ href: "/customers?page=4", y: 1235 });
    记滚动("公海", "/pool", -5);
    expect(读滚动("公海")).toEqual({ href: "/pool", y: 0 });
    expect(读滚动("客户")).toEqual({ href: "/customers?page=4", y: 1235 });
  });
});

describe("勾选和横滚（29R：进详情再回来、刷新后还原）", () => {
  it("同一张表、同一个地址读回勾选；地址不一样不还原；别的表互不影响", () => {
    记勾选("customers", "/customers?page=2", ["c1", "c2"]);
    expect(读勾选("customers", "/customers?page=2")).toEqual({ href: "/customers?page=2", ids: ["c1", "c2"], x: 0 });
    expect(读勾选("customers", "/customers?page=3")).toBeNull();
    expect(读勾选("pool", "/customers?page=2")).toBeNull();
    记勾选("pool", "/pool", ["p1"]);
    expect(读勾选("customers", "/customers?page=2")?.ids).toEqual(["c1", "c2"]);
    expect(读勾选("pool", "/pool")?.ids).toEqual(["p1"]);
  });

  it("横滚位置：同一个地址上和勾选互相留着；换了地址另起一份（勾选清空）", () => {
    记勾选("ent-projects", "/projects?keyword=a", ["x1"]);
    记横滚("ent-projects", "/projects?keyword=a", 312.6);
    expect(读勾选("ent-projects", "/projects?keyword=a")).toEqual({ href: "/projects?keyword=a", ids: ["x1"], x: 313 });
    记勾选("ent-projects", "/projects?keyword=a", ["x1", "x2"]);
    expect(读勾选("ent-projects", "/projects?keyword=a")?.x).toBe(313);
    记横滚("ent-projects", "/projects?keyword=b", 80);
    expect(读勾选("ent-projects", "/projects?keyword=b")).toEqual({ href: "/projects?keyword=b", ids: [], x: 80 });
    expect(读勾选("ent-projects", "/projects?keyword=a")).toBeNull();
    // 负数、NaN 当 0；取消全部勾选也记下（回来不再冒出旧勾选）
    记横滚("ent-projects", "/projects?keyword=b", Number.NaN);
    expect(读勾选("ent-projects", "/projects?keyword=b")?.x).toBe(0);
    记勾选("ent-projects", "/projects?keyword=b", []);
    expect(读勾选("ent-projects", "/projects?keyword=b")?.ids).toEqual([]);
  });

  it("浏览器里分页的表：第几页、每页几条跟着地址记；勾选、横滚改了照留；坏值不认", () => {
    记本地页("contacts", "/contacts", 3, 50);
    记勾选("contacts", "/contacts", ["k1"]);
    记横滚("contacts", "/contacts", 40);
    expect(读勾选("contacts", "/contacts")).toEqual({ href: "/contacts", ids: ["k1"], x: 40, 本地: { 当前: 3, 每页: 50 } });
    expect(读勾选("contacts", "/contacts?keyword=a")).toBeNull();
    记本地页("contacts", "/contacts", 0, 50);
    expect(读勾选("contacts", "/contacts")?.本地).toBeUndefined();
  });

  it("没有 window（服务端）：当前地址是空串，不抛", () => {
    expect(当前列表地址()).toBe("");
  });
});

describe("按人分、退出清（#381）", () => {
  it("换了人：同一张表同一个地址读不到上一个人的勾选、记住的列表地址；换回来还在；清列表记忆 后都没了", () => {
    设列表主人("A");
    记勾选("customers", "/customers?keyword=x", ["c1"]);
    记地址("客户", "/customers?keyword=x");
    设列表主人("B");
    expect(读勾选("customers", "/customers?keyword=x")).toBeNull();
    expect(解析地址们(地址快照()).客户).toBeUndefined();
    设列表主人("A");
    expect(读勾选("customers", "/customers?keyword=x")?.ids).toEqual(["c1"]);
    expect(解析地址们(地址快照()).客户).toBe("/customers?keyword=x");
    清列表记忆();
    expect(读勾选("customers", "/customers?keyword=x")).toBeNull();
    expect(解析地址们(地址快照()).客户).toBeUndefined();
    设列表主人(null);
  });
});

describe("什么时候还原（#381：和客户列表对齐）", () => {
  it("从详情页回来还原；从别的页（左栏、首页）点进来不还原；ListMemory 先报了新路径也照样认", () => {
    记进入("/customers/c1");
    expect(进来可还原("/contacts")).toBe(true);
    记进入("/contacts");
    expect(进来可还原("/contacts")).toBe(true);
    记进入("/dashboard");
    expect(进来可还原("/contacts")).toBe(false);
    记进入("/contacts");
    expect(进来可还原("/contacts")).toBe(false);
    记进入("/projects/p1");
    expect(进来可还原("/channels")).toBe(true);
    记进入("/channels");
    记进入("/follow-ups/plans");
    expect(进来可还原("/channels")).toBe(false);
  });

  it("浏览器后退 / 前进进来的还原（不管从哪页退回来）", () => {
    记进入("/dashboard");
    记后退();
    expect(进来可还原("/channels")).toBe(true);
    记进入("/channels");
    expect(进来可还原("/channels")).toBe(true);
    记进入("/contacts");
    expect(进来可还原("/contacts")).toBe(false);
  });

  it("#381 复审：渲染那一下地址栏还是详情（Next 提交阶段才 pushState）也按传进来的路径判，不看 window.location", () => {
    vi.stubGlobal("window", { location: { pathname: "/customers/c1", search: "" } });
    try {
      // 列表 → 详情 → 60 秒内点左栏回联系人：ListMemory 还没报 /contacts，地址栏也还是详情
      记进入("/contacts");
      记进入("/customers/c1");
      expect(进来可还原("/contacts")).toBe(true);
      // 反过来：详情 → 首页 → 左栏渠道，地址栏还停在首页
      (window as unknown as { location: { pathname: string } }).location.pathname = "/dashboard";
      记进入("/dashboard");
      expect(进来可还原("/channels")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("#381 复审：同一路径里后退（只换查询串）用掉「后退」，之后从左栏进别的列表不误判；后退到同一路径照样认", () => {
    记进入("/customers");
    记后退();
    记进入("/customers");
    expect(进来可还原("/customers")).toBe(true);
    记进入("/dashboard");
    expect(进来可还原("/channels")).toBe(false);
    // 后退进来的列表里再换筛选（同一路径 push）：这一页仍算后退来的
    记后退();
    记进入("/contacts");
    记进入("/contacts");
    expect(进来可还原("/contacts")).toBe(true);
  });
});

describe("不还原时清掉这张表的记录（#381 复审）", () => {
  it("清勾选：这张表的勾选、横滚、本地页都没了；别的表不动", () => {
    记勾选("客户列表x", "/customers", ["a"]);
    记横滚("客户列表x", "/customers", 300);
    记本地页("客户列表x", "/customers", 3, 20);
    记勾选("联系人x", "/contacts", ["b"]);
    清勾选("客户列表x");
    expect(读勾选("客户列表x", "/customers")).toBeNull();
    expect(读勾选("联系人x", "/contacts")?.ids).toEqual(["b"]);
    清勾选("没记过的表");
  });
});

/*
  T-0452：滚回等数据的上限（原来 3 秒，CI 慢机上列表 3.5 秒才出来、位置永远停在 0）。
  固定注入的时钟 + 手动推进的帧，页面高度「过了 N 毫秒才够高」
*/
describe("滚回：数据迟到也滚得回去", () => {
  type 桩 = { 帧们: Array<() => void>; 到: number[]; 高: number; 滚: number };
  function 装(): 桩 {
    const s: 桩 = { 帧们: [], 到: [], 高: 800, 滚: 0 };
    const g = globalThis as Record<string, unknown>;
    g.window = {
      innerHeight: 700,
      get scrollY() { return s.滚; },
      scrollTo: (_x: number, y: number) => { s.滚 = y; s.到.push(y); },
      addEventListener() {}, removeEventListener() {},
    };
    g.document = { get scrollingElement() { return { scrollHeight: s.高, scrollTop: s.滚 }; } };
    g.requestAnimationFrame = (f: () => void) => { s.帧们.push(f); return s.帧们.length; };
    g.cancelAnimationFrame = () => {};
    return s;
  }
  function 推(s: 桩) { const f = s.帧们.shift(); f?.(); }

  it("页面 4 秒后才够高：照样滚到位", () => {
    const s = 装();
    let 钟 = 0;
    let 完 = 0;
    滚回(900, () => 完++, () => 钟);
    for (钟 = 0; 钟 <= 4000; 钟 += 16) { if (钟 === 4000) s.高 = 1700; 推(s); }
    for (let i = 0; i < 5; i++) { 钟 += 16; 推(s); }
    expect(s.到.length).toBeGreaterThan(0);
    expect(s.滚).toBe(900);
    expect(完).toBe(1);
  });

  it("到上限还不够高：放弃、不乱滚、收尾一次", () => {
    const s = 装();
    let 钟 = 0;
    let 完 = 0;
    滚回(900, () => 完++, () => 钟);
    for (钟 = 0; 钟 <= 滚回最多等毫秒 + 100; 钟 += 100) 推(s);
    expect(s.到).toEqual([]);
    expect(完).toBe(1);
  });

  it("列表行 20 秒后才出来（项目页服务端慢）：行出来后才起算 15 秒，照样滚到位", () => {
    const s = 装();
    let 钟 = 0;
    let 完 = 0;
    let 行在 = false;
    滚回(900, () => 完++, () => 钟, () => 行在);
    for (钟 = 0; 钟 <= 20000; 钟 += 100) { if (钟 === 20000) { 行在 = true; s.高 = 1700; } 推(s); }
    for (let i = 0; i < 5; i++) { 钟 += 16; 推(s); }
    expect(s.滚, `期望滚到 900，实际 ${s.滚}`).toBe(900);
    expect(完).toBe(1);
  });

  it("行始终不出来：到总上限（30 秒）放弃、收尾一次", () => {
    const s = 装();
    let 钟 = 0;
    let 完 = 0;
    滚回(900, () => 完++, () => 钟, () => false);
    for (钟 = 0; 钟 <= 滚回总上限毫秒 + 100; 钟 += 100) 推(s);
    expect(s.到).toEqual([]);
    expect(完).toBe(1);
  });

  it("滚回时关掉浏览器的滚动跟随，到位后再留 1 秒才放开：上方筛选条折一下又收回不带偏（T-1776）", () => {
    vi.useFakeTimers();
    try {
      const s = 装();
      const 样 = new Map<string, string>();
      (globalThis as Record<string, unknown>).document = {
        scrollingElement: { scrollHeight: 1700, scrollTop: 0 },
        documentElement: { style: { setProperty: (k: string, v: string) => 样.set(k, v), removeProperty: (k: string) => 样.delete(k) } },
      };
      let 钟 = 0;
      滚回(230, () => {}, () => 钟);
      expect(样.get("overflow-anchor")).toBe("none");
      for (let i = 0; i < 5; i++) { 钟 += 16; 推(s); }
      expect(s.滚).toBe(230);
      vi.advanceTimersByTime(跟随晚开毫秒 - 1);
      expect(样.get("overflow-anchor")).toBe("none");
      vi.advanceTimersByTime(1);
      expect(样.has("overflow-anchor")).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});

describe("看板视图也认得「数据到了」", () => {
  // 只有 .pipe-card 的看板：按选择器里的各段匹配，没有表格行
  const 假文档 = (有: string[]) => ({ querySelector: (sel: string) => (sel.split(",").map((x) => x.trim()).some((x) => 有.includes(x)) ? {} : null) });
  it("无表格行、有看板卡片：算行已出现", () => expect(列表行已出现(假文档([".pipe-card"]))).toBe(true));
  it("表格行 / 手机卡片照旧算", () => {
    expect(列表行已出现(假文档(["tr.ant-table-row"]))).toBe(true);
    expect(列表行已出现(假文档(["[data-row-key]"]))).toBe(true);
  });
  it("什么都没有：不算", () => expect(列表行已出现(假文档([]))).toBe(false));
});
