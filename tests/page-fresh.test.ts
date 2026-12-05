import { describe, expect, it } from "vitest";
import { 该我问, 详情地址, 该走兜底, 缓存秒, 认页面, 页面键, 版本地址, 该后台刷新, 该兜底刷新, 清旧记录, 来了新通知, 该合并跳过, 刷新合并毫秒, 记渲染版, 撤渲染版, 取渲染版, 导航已取新, 导航取键, 记导航取, 取导航取, 装取数记录, 新取回溯毫秒, 建空了刷 } from "@/lib/page-fresh";
import fs from "node:fs";

describe("PR-D 先出缓存、后台更新：纯函数", () => {
  it("认页面：客户详情、项目详情认得；客户列表不认，走 60 秒兜底", () => {
    expect(认页面("/customers/abc123", "")).toEqual({ 种类: "customer", id: "abc123", 查询: "" });
    expect(认页面("/projects/p_9/", "x=1")).toEqual({ 种类: "project", id: "p_9", 查询: "" });
    expect(认页面("/customers", "")).toBeNull();
    expect(认页面("/customers", "tab=1&scope=mine")).toBeNull();
    expect(认页面("/customers", "keyword=a")).toBeNull();
    expect(认页面("/customers", "phone=1")).toBeNull();
    expect(认页面("/customers", "batch=b")).toBeNull();
    expect(认页面("/customers/new", "")).toBeNull();
    expect(认页面("/pool", "")).toBeNull();
    expect(认页面("/customers/a/b", "")).toBeNull();
    expect(认页面("/customers/../x", "")).toBeNull();
  });
  it("页面键、版本地址", () => {
    const p = 认页面("/customers/c1", "")!;
    expect(页面键(p)).toBe("customer:c1:");
    expect(版本地址(p)).toBe("/api/page-version?kind=customer&id=c1");
    expect(版本地址(认页面("/projects/x1", "")!)).toBe("/api/page-version?kind=project&id=x1");
  });
  it("该后台刷新：按渲染版本比——没登记 / 拿不到 / 一样不刷，不一样刷（预取 4 分钟后首次进页也刷）", () => {
    expect(该后台刷新(undefined, "b")).toBe(false);
    expect(该后台刷新("a", null)).toBe(false);
    expect(该后台刷新("a", "a")).toBe(false);
    expect(该后台刷新("a", "b")).toBe(true);
    // 预取 / 预热 4 分钟前渲染的页：登记的就是当时的版本，不论缓存多旧
    记渲染版("customer:c1:", "旧");
    expect(该后台刷新(取渲染版("customer:c1:"), "新")).toBe(true);
    // 页面换新（router.refresh 后新版本登记）后一致就不再刷；旧的卸载不会撤掉新的
    记渲染版("customer:c1:", "新");
    撤渲染版("customer:c1:", "旧");
    expect(取渲染版("customer:c1:")).toBe("新");
    expect(该后台刷新(取渲染版("customer:c1:"), "新")).toBe(false);
    撤渲染版("customer:c1:", "新");
    expect(取渲染版("customer:c1:")).toBeUndefined();
  });
  it("没纳入的页兜底：回来 >60 秒刷、<60 秒不刷、没记过不刷、到 300 秒 Next 自己重取不再刷", () => {
    const 现在 = 1_000_000;
    expect(该兜底刷新(undefined, 现在)).toBe(false);
    expect(该兜底刷新(现在 - 59_000, 现在)).toBe(false);
    expect(该兜底刷新(现在 - 60_000, 现在)).toBe(false);
    expect(该兜底刷新(现在 - 61_000, 现在)).toBe(true);
    expect(该兜底刷新(现在 - 缓存秒 * 1000, 现在)).toBe(false);
  });
  it("清旧记录：超过 5 分钟的清掉，新的留着", () => {
    const m = new Map([["/pool", 0], ["/board", 400_000]]);
    清旧记录(m, 400_000);
    expect([...m.keys()]).toEqual(["/board"]);
  });
  it("next.config：dynamic 300，static 仍 60", () => {
    const s = fs.readFileSync("next.config.ts", "utf8");
    expect(s).toMatch(new RegExp(`dynamic: ${缓存秒},\\s*static: 60,`));
  });
  it("在飞按页面键：A 在飞时切到 B，B 照样检查", () => {
    const s = fs.readFileSync("src/components/PageFreshness.tsx", "utf8");
    expect(s).toContain("new Set<string>()");
    expect(s).toContain("在飞.current.has(键)");
    expect(s).toContain("在飞.current.delete(键)");
    expect(s).not.toMatch(/在飞\.current = (true|false)/);
  });
  it("接线：客户详情、项目详情的中栏槽位页下发渲染版本；客户列表是无中栏", () => {
    for (const f of ["@pane/customers/(detail)/[id]/page.tsx", "@pane/projects/(detail)/[id]/page.tsx"]) {
      const s = fs.readFileSync(`src/app/(app)/${f}`, "utf8");
      expect(s).toContain("<RenderedVersion 版={");
    }
    const 列表 = fs.readFileSync("src/app/(app)/@pane/customers/page.tsx", "utf8");
    expect(列表).toContain("无中栏");
    expect(列表).not.toContain("RenderedVersion");
  });
  it("接线：layout 挂了 PageFreshness；铃铛来新通知发数据失效事件；刷新前判忙", () => {
    expect(fs.readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain("<PageFreshness />");
    expect(fs.readFileSync("src/components/NoticeBell.tsx", "utf8")).toContain("数据失效事件");
    expect(fs.readFileSync("src/components/PageFreshness.tsx", "utf8")).toContain("现在忙()");
  });
  it("来了新通知：看最新时间，不看未读数；第一次只记不发", () => {
    expect(来了新通知(null, 100)).toBe(false);
    expect(来了新通知(100, 100)).toBe(false);
    expect(来了新通知(100, 200)).toBe(true); // 读了几条、同时来了新的：未读数没变也触发
    expect(来了新通知(200, 100)).toBe(false);
  });
  it("刷新合并：2 秒内只刷一次", () => {
    expect(该合并跳过(0, 5000)).toBe(false);
    expect(该合并跳过(5000, 5000 + 刷新合并毫秒 - 1)).toBe(true);
    expect(该合并跳过(5000, 5000 + 刷新合并毫秒)).toBe(false);
  });
  it("接线：两份铃铛共用模块级「上次见到的最新通知」；空了刷走合并", () => {
    const b = fs.readFileSync("src/components/NoticeBell.tsx", "utf8");
    expect(b).toContain("const 上次最新通知");
    expect(b).toContain("来了新通知(上次最新通知.值, r.最新)");
    expect(fs.readFileSync("src/components/PageFreshness.tsx", "utf8")).toContain("该合并跳过(上次刷.current");
  });
  it("守卫：customers/ projects/ 下的固定子目录都不算详情页（认页面 / 骨架都判 null）", () => {
    for (const 区 of ["customers", "projects"]) {
      const 目录 = fs.readdirSync(`src/app/(app)/${区}`, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[[(@]/.test(d.name));
      expect(目录.length).toBeGreaterThan(0);
      for (const d of 目录) {
        expect(认页面(`/${区}/${d.name}`, ""), `${区}/${d.name}`).toBeNull();
        expect(详情地址(`/${区}/${d.name}`), `${区}/${d.name}`).toBeNull();
      }
    }
    for (const f of ["@pane/customers", "@pane/projects"]) {
      for (const d of fs.readdirSync(`src/app/(app)/${f}`, { withFileTypes: true }).filter((x) => x.isDirectory() && !/^[[(@]/.test(x.name))) {
        expect(认页面(`/${f.split("/")[1]}/${d.name}`, ""), `${f}/${d.name}`).toBeNull();
      }
    }
    expect(认页面("/customers/dupes", "")).toBeNull();
    expect(认页面("/projects/handover", "")).toBeNull();
    expect(认页面("/customers/c1", "")?.种类).toBe("customer");
    expect(详情地址("/projects/p1")).toEqual({ 区: "projects", 段: "p1" });
  });
  it("渲染版与现版都是 gone：走 60 秒兜底，不走版本比较", () => {
    expect(该走兜底("gone", "gone")).toBe(true);
    expect(该走兜底("gone", "x")).toBe(false);
    expect(该走兜底(undefined, "gone")).toBe(false);
    expect(该后台刷新("gone", "gone")).toBe(false);
  });
  it("接线：到过记录的键 = 路径+查询；同一路径+查询回来会刷、第一次去的不刷；路径变清上次刷；铃铛挂载即问、只让看得见的那份问", () => {
    const f = fs.readFileSync("src/components/PageFreshness.tsx", "utf8");
    expect(f).toContain("`${路径}?${查询}`");
    expect(f).toContain("兜底(上次, 现在);");
    expect(f).not.toContain("if (!同路径换查询) 兜底");
    expect(f).toContain("兜底(到过们.current.get(`${路径}?${查询}`))");
    expect(f).toContain("if (!同路径换查询) 上次刷.current = 0");
    const b = fs.readFileSync("src/components/NoticeBell.tsx", "utf8");
    expect(b).toMatch(/问\(true\);\s*const t = window\.setInterval\(\(\) => 问\(\), 60_000\)/);
    expect(b).toContain("该我问(我, 挂着的铃铛们)");
    for (const x of ["@pane/customers/(detail)/[id]/page.tsx", "@pane/projects/(detail)/[id]/page.tsx"]) {
      expect(fs.readFileSync(`src/app/(app)/${x}`, "utf8")).toContain("<Suspense fallback={null}><RenderedVersion");
    }
    expect(fs.readFileSync("src/app/(app)/@pane/customers/page.tsx", "utf8")).not.toContain("RenderedVersion");
  });
  it("同一「路径+查询」60–300 秒内回来会刷；第一次去的筛选不刷", () => {
    const m = new Map<string, number>();
    const t0 = 1_000_000;
    // 第一次去 A：没记录，不刷
    expect(该兜底刷新(m.get("/projects?a"), t0)).toBe(false);
    m.set("/projects?a", t0);
    // 去 B（第一次）：不刷
    expect(该兜底刷新(m.get("/projects?b"), t0 + 5_000)).toBe(false);
    m.set("/projects?b", t0 + 5_000);
    // 65 秒后回 A：刷；回 B（才过 60 秒）：不刷
    expect(该兜底刷新(m.get("/projects?a"), t0 + 65_000)).toBe(true);
    expect(该兜底刷新(m.get("/projects?b"), t0 + 65_000)).toBe(false);
    // 超过缓存期：不刷（Next 自己重取）
    expect(该兜底刷新(m.get("/projects?a"), t0 + 301_000)).toBe(false);
  });
  it("停在 gone 页：兜底刷新后现取记录，再切回标签页不重复刷", () => {
    const m = new Map<string, number>([["/customers/x?", 0]]);
    const t1 = 70_000;
    expect(该兜底刷新(m.get("/customers/x?"), t1)).toBe(true);
    m.set("/customers/x?", t1); // 兜底刷新时写回
    expect(该兜底刷新(m.get("/customers/x?"), t1 + 2_000)).toBe(false);
  });
  it("铃铛：两份都看不见时手机那份兜底问；有一份看得见只让它问", () => {
    const 框 = (n: number) => ({ getClientRects: () => ({ length: n }) as ArrayLike<unknown> });
    const 桌面 = (n: number) => ({ 钮: { current: 框(n) }, 手机: false });
    const 手机 = (n: number) => ({ 钮: { current: 框(n) }, 手机: true });
    for (const [d, p, 桌问, 手问] of [[1, 0, true, false], [0, 1, false, true], [0, 0, false, true]] as const) {
      const a = 桌面(d), b = 手机(p);
      expect(该我问(a, [a, b]), `桌面 ${d}/${p}`).toBe(桌问);
      expect(该我问(b, [a, b]), `手机 ${d}/${p}`).toBe(手问);
    }
    const 单 = 桌面(0);
    expect(该我问(单, [单])).toBe(true); // 只挂了电脑那份：它兜底问
  });
  it("导航已带新数据时不再兜底刷新：取于不早于判定前 5 秒才算新；没取过 / 取得太早照刷", () => {
    const t = 1_000_000;
    expect(导航已取新(undefined, t)).toBe(false);
    expect(导航已取新(t - 新取回溯毫秒, t)).toBe(true);
    expect(导航已取新(t - 新取回溯毫秒 - 1, t)).toBe(false);
    expect(导航已取新(t + 4_000, t)).toBe(true);
    expect(导航取键("/projects?a=1&_rsc=xyz")).toBe("/projects?a=1");
    expect(导航取键("/projects?_rsc=xyz")).toBe("/projects?");
  });
  it("装取数记录：只记非预取的 RSC GET；预取、非 RSC、失败的不记", async () => {
    const 回 = async () => new Response("x", { status: 200 });
    const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch };
    const 旧 = { w: g.window, f: g.fetch };
    g.window = { fetch: 回 };
    g.fetch = 回 as unknown as typeof fetch;
    try {
      装取数记录();
      const w = (g.window as { fetch: typeof fetch }).fetch;
      await w("/projects?s=a&_rsc=1", { headers: { rsc: "1", "next-router-prefetch": "1" } });
      await w("/projects?s=b&_rsc=1", { headers: { rsc: "1" } });
      await w("/projects?s=c", { headers: { accept: "application/json" } });
      await w("/projects?s=d&_rsc=1", { method: "POST", headers: { rsc: "1" } });
      await new Promise((r) => setTimeout(r, 0));
      expect(取导航取("/projects?s=a")).toBeUndefined();
      expect(取导航取("/projects?s=b")).toBeTypeOf("number");
      expect(取导航取("/projects?s=c")).toBeUndefined();
      expect(取导航取("/projects?s=d")).toBeUndefined();
      记导航取("/projects?s=e", 5);
      expect(取导航取("/projects?s=e")).toBe(5);
    } finally {
      g.window = 旧.w;
      g.fetch = 旧.f;
    }
  });
  it("问版本失败（非 2xx、不是 JSON、抛错）走 60 秒兜底，不当成没变", () => {
    const f = fs.readFileSync("src/components/PageFreshness.tsx", "utf8");
    expect(f).toContain("问失败");
    expect(f).not.toContain("当没变");
    expect(f.split("问失败()").length - 1).toBe(2);
    // 服务端算版本出错回 500（走客户端非 2xx 那条），不能回 200 {v:null}（会被当成没变）
    const r = fs.readFileSync("src/app/api/page-version/route.ts", "utf8");
    expect(r.slice(r.indexOf("} catch"))).toContain("status: 500");
    expect(r.slice(r.indexOf("} catch"))).not.toContain("v: null");
  });
  it("接线：只有兜底刷新带页记键并在每次（含判忙重试）前看导航是否已取新；失效事件不带", () => {
    const f = fs.readFileSync("src/components/PageFreshness.tsx", "utf8");
    expect(f).toContain("建空了刷(");
    expect(f).toContain("空了刷.current(现, `${路径}?${查询}`)");
    expect(f).toMatch(/到过们\.current\.clear\(\);\s*空了刷\.current\(Date\.now\(\)\);/);
    expect(f).toContain("装取数记录();");
  });
  it("排队中的强制刷新不被带键兜底覆盖：失效事件遇忙排队 → 期间带键兜底（导航已取新）→ 5 秒后仍刷", () => {
    let 时 = 1_000_000;
    let 忙 = true;
    let 刷次 = 0;
    const 钟 = new Map<number, { f: () => void; 到: number }>();
    let id = 0;
    const 走 = (毫秒: number) => {
      时 += 毫秒;
      for (const [k, v] of [...钟]) if (v.到 <= 时) { 钟.delete(k); v.f(); }
    };
    const 空了刷 = 建空了刷({
      忙: () => 忙,
      现在: () => 时,
      刷: () => { 刷次++; },
      取导航取: () => 时, // 导航刚取过新
      合并跳过: () => false,
      记刷: () => {},
      设钟: (f, 毫秒) => { 钟.set(++id, { f, 到: 时 + 毫秒 }); return id; },
      清钟: (i) => { 钟.delete(i); },
      重试毫秒: 5000,
      最多等毫秒: 120_000,
    });
    空了刷(时); // 失效事件：不带键，遇忙排队
    expect(刷次).toBe(0);
    空了刷(时, "/projects?"); // 兜底：导航已取新，本来会 return 并清掉强刷定时
    忙 = false;
    走(5000);
    expect(刷次).toBe(1);
    // 解除后：带键且导航已取新照旧跳过
    空了刷(时, "/projects?");
    expect(刷次).toBe(1);
  });
});
