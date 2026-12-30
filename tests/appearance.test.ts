/**
 * 外观（设置 → 外观）。本地存的值不可信；首次绘制前那段脚本和设置页读的是同一套规矩。
 * 两边对不上的后果：刷新时先按脚本认的挂一个样子，React 起来后又换成另一个——闪一下。
 */
import { 读全局样式 } from "./css-read";
import { describe, it, expect, vi } from "vitest";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { 读外观, 外观预设脚本, 外观键, 默认外观, 解明暗, 明暗表, 听实底 } from "@/lib/appearance";
import { 少动, 滚法 } from "@/lib/reduced-motion";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

/** 系统暗：undefined = 环境里根本没有 matchMedia（老浏览器 / 测试 vm），脚本得照样跑完 */
function 跑(存的: string | null, ua = MAC, 系统暗?: boolean) {
  const dataset: Record<string, string> = {};
  const 类 = new Set<string>();
  vm.runInNewContext(外观预设脚本, {
    localStorage: { getItem: (k: string) => (k === 外观键 ? 存的 : null) },
    navigator: { userAgent: ua },
    ...(系统暗 === undefined ? {} : { matchMedia: (q: string) => ({ matches: 系统暗 && q === "(prefers-color-scheme: dark)" }) }),
    document: { documentElement: { dataset, classList: { add: (c: string) => 类.add(c) } } },
  });
  return { dataset, 类 };
}

describe("外观", () => {
  it("没存过、坏 JSON、认不出的值，一律回到默认（浅色）；<html> 上只挂 data-mode", () => {
    for (const raw of [null, "", "{", '"white"', "null", "3", '{"mode":"night"}']) {
      expect(读外观(raw)).toEqual(默认外观);
      expect(跑(raw).dataset).toEqual({ mode: "light" });
    }
  });

  it("明暗：三档两边认法一样，跟随系统按 prefers-color-scheme 解，挂上去的只有 light / dark", () => {
    expect(明暗表.map((x) => x.key)).toEqual(["light", "dark", "system"]);
    expect(默认外观).toEqual({ mode: "light" });
    for (const mode of ["light", "dark", "system"] as const)
      for (const 系统暗 of [false, true]) {
        const raw = JSON.stringify({ mode });
        expect(读外观(raw)).toEqual({ mode });
        const 该挂 = mode === "system" ? (系统暗 ? "dark" : "light") : mode;
        expect(解明暗(mode, 系统暗)).toBe(该挂);
        expect(跑(raw, MAC, 系统暗).dataset).toEqual({ mode: 该挂 });
      }
    // 没有 matchMedia 时 system 解成亮色：和 解明暗(…, false) 一致
    expect(跑(JSON.stringify({ mode: "system" })).dataset).toEqual({ mode: "light" });
    for (const mode of ["night", 1, null, "DARK"]) {
      const raw = JSON.stringify({ mode });
      expect(读外观(raw)).toEqual({ mode: "light" });
      expect(跑(raw, MAC, true).dataset).toEqual({ mode: "light" });
    }
    // matchMedia 抛错也不能拖垮整段脚本
    const dataset: Record<string, string> = {};
    vm.runInNewContext(外观预设脚本, {
      localStorage: { getItem: () => JSON.stringify({ mode: "system" }) },
      navigator: { userAgent: MAC },
      matchMedia: () => {
        throw new Error("x");
      },
      document: { documentElement: { dataset, classList: { add: () => {} } } },
    });
    expect(dataset).toEqual({ mode: "light" });
  });

  it("11-23 外观只留一套：以前存的主题、底色、底色版、网页毛玻璃一律不认，不报错，明暗照旧；两边认出来的一样（不闪）", () => {
    for (const 旧 of [
      { paper: "tone", skin: "ledger", mode: "dark", paperV: 2 },
      { paper: "white", skin: "tech", mode: "system" },
      { paper: "tone", mode: "light", paperV: 1 },
      { skin: "pixel" },
    ]) {
      const raw = JSON.stringify(旧);
      const v = 读外观(raw);
      expect(v).toEqual({ mode: 旧.mode ?? "light" });
      expect(跑(raw, MAC, false).dataset, raw).toEqual({ mode: 解明暗(v.mode, false) });
    }
    // 网页毛玻璃存在另一个键里：存着 true 也不挂 glass / web-glass
    const 类 = new Set<string>();
    vm.runInNewContext(外观预设脚本, {
      localStorage: { getItem: (k: string) => (k === "daedalus.webGlass" ? "true" : null) },
      navigator: { userAgent: MAC },
      matchMedia: () => ({ matches: false }),
      document: { documentElement: { dataset: {}, classList: { add: (c: string) => 类.add(c) } } },
    });
    expect([...类]).toEqual([]);
    // 脚本里不再碰 data-skin / data-paper / 毛玻璃
    expect(外观预设脚本).not.toMatch(/skin|paper|glass/);
    // 设置页存的就是认出来的那份（整份重存，旧的主题、底色一并丢掉）
    const 页 = fs.readFileSync(path.join(process.cwd(), "src/app/(app)/settings/AppearanceTab.tsx"), "utf8");
    expect(页).toContain("存(a)");
    expect(页).not.toMatch(/appr-paper|appr-skin|appr-glass/);
  });

  it("Windows 上（网页也算）首次绘制前挂 os-win，浅灰字和桌面端一样压深；Mac 不挂", () => {
    expect(跑(null, WIN).类.has("os-win")).toBe(true);
    expect(跑(null, `${WIN.replace(" Safari/", " daedalus-crm/0.46.27 Electron/38.2.0 Safari/")}`).类.has("os-win")).toBe(true);
    expect(跑(null, MAC).类.has("os-win")).toBe(false);
    // 挂 os-win 不影响认外观
    expect(跑(JSON.stringify({ mode: "dark" }), WIN).dataset).toEqual({ mode: "dark" });
  });

  // 原来这里还断言「低配机不挂 lite-fx、脚本里不出现核数」：那是 11-23 毛玻璃全删时的约定。12-25 毛玻璃回来了（T-1763），
  // 老电脑重新按机器退回实底，见下面「轻量显示」几条；本条只留毛玻璃能用在哪的名单
  it("毛玻璃只许用在名单里的地方（含行内 style）", () => {
    const 源 = path.resolve(__dirname, "../src");
    const 文件 = (fs.readdirSync(源, { recursive: true }) as string[]).filter((f) => /\.(css|tsx?)$/.test(f));
    const 去注释 = (f: string) => fs.readFileSync(path.join(源, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const 残 = 文件.filter((f) => f !== "app/globals.css" && !f.startsWith("app/styles/") && /backdrop-?filter|backdropFilter/i.test(去注释(f)));
    expect(残).toEqual([]);
    // 12-07 方案 C：整页 / 左栏 / 卡片的毛玻璃仍然全删；只有浮出来的小浮层（黑底悬停提示换的浅色磨砂浮层、左栏收成图标时的名字提示、对话菜单、筛选浮层）
    // 用 --sc-glass 底 + backdrop-filter。逐条规则核：带 backdrop-filter 的规则，选择器只许落在这几种浮层上，且底色是 --sc-glass
    const 允许 = /^(:root:root )?(\.ant-tooltip :is\(\.ant-tooltip-inner, \.ant-tooltip-container\)|\.trunc-tip|\.shell \[data-rail-tip\]:is\(:hover, :focus-visible\)::after|\.chat-row-menu \.ant-dropdown-menu|\.fp-pop)$/;
    const 规则 = [...读全局样式().replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /backdrop-?filter\s*:(?!\s*none)/i.test(m[2]))
      .filter((m) => !m[1].trim().startsWith("html:root:root :is(.ant-modal-container")); // 12-25：默认外观就是玻璃，浮层半透明加模糊
    expect(规则.length).toBeGreaterThan(0);
    // 12-25 用户要「微雾玻璃」版：外壳的左栏、中栏可带模糊，值只走 --shell-blur（减少透明度时是 none）
    const 外壳 = /^(:root:root \.(rail|pane)|\.msg-side|\.list-sel\.list-sel-float)$/; // 消息页名单栏（12-26 三栏同一种半透底）、批量浮条同一套：底和模糊都走变量
    for (const m of 规则) {
      const 选 = m[1].split(/,(?![^()]*\))/).map((x) => x.trim());
      if (选.every((x) => 外壳.test(x))) { expect(m[2]).toMatch(/backdrop-filter: var\(--shell-blur, none\)/); continue; }
      for (const sel of m[1].split(/,(?![^()]*\))/).map((x) => x.trim())) expect(sel, `带 backdrop-filter 的选择器 ${sel} 不在小浮层名单里`).toMatch(允许);
      expect(m[2], m[1].trim()).toMatch(/background\s*:\s*var\(--sc-glass\)/);
    }
  });

  it("os-win 在网页上只改字色：其余 os-win 规则都得限在 .shell-desktop 里", () => {
    const 全部 = (fs.readdirSync(path.resolve(__dirname, "../src"), { recursive: true }) as string[])
      .filter((f) => f.endsWith(".css"))
      .map((f) => fs.readFileSync(path.resolve(__dirname, "../src", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
      .join("\n");
    // 运营台的 opx-os-win 是另一回事，不算
    const 是它 = (x: string) => /(?<![\w-])os-win\b/.test(x);
    const 选择器 = [...全部.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, sel]) => 是它(sel));
    expect(选择器.length).toBeGreaterThan(1);
    for (const [, sel, body] of 选择器)
      for (const 一个 of sel.split(",").map((x) => x.trim()).filter(是它))
        if (!一个.includes(".shell-desktop")) {
          expect(一个).toBe("html.os-win[data-mode]");
          expect(body.replace(/--text-(muted|faint)\s*:[^;]*;?/g, "").trim()).toBe("");
        }
  });

  it("根布局把脚本放在 <head> 里（放进 body 就晚了一帧，会闪）", () => {
    const layout = fs.readFileSync(path.resolve(__dirname, "../src/app/layout.tsx"), "utf8");
    expect(layout).toMatch(/<head>[\s\S]*外观预设脚本[\s\S]*<\/head>/);
    // 服务端先按默认挂上 data-mode，脚本再改；少了这一项，没开 JS 的人看到的是一半亮一半暗
    expect(layout).toMatch(/data-mode=\{默认外观\.mode\}/);
  });
});

it("界面质感撤了：存过白瓷 / 玻璃的照常读出明暗，不挂 data-surface", () => {
  for (const raw of [`{"mode":"dark","surface":"ceramic"}`, `{"mode":"dark","surface":"frost"}`, `{"mode":"dark","surface":"x"}`]) {
    expect(读外观(raw)).toEqual({ mode: "dark" });
    const el = { dataset: {} as Record<string, string>, classList: { add() {} }, style: { setProperty() {} } };
    vm.runInNewContext(外观预设脚本, { localStorage: { getItem: (k: string) => (k === 外观键 ? raw : null) }, document: { documentElement: el }, navigator: { userAgent: "" }, matchMedia: () => ({ matches: false }) });
    expect(el.dataset).toEqual({ mode: "dark" });
  }
});

describe("轻量显示（T-1763：老电脑不画毛玻璃和动画）", () => {
  const 少透明 = "(prefers-reduced-transparency: reduce)";
  function 机(nav: Record<string, unknown>, 中: string[] = ["(pointer: fine)"], dataset: Record<string, string> = {}) {
    const 类 = new Set<string>();
    vm.runInNewContext(外观预设脚本, {
      localStorage: { getItem: () => null },
      navigator: { userAgent: MAC, ...nav },
      matchMedia: (q: string) => ({ matches: 中.includes(q) }),
      document: { documentElement: { dataset, classList: { add: (c: string) => 类.add(c) } } },
    });
    return [...类].sort();
  }
  it("电脑且核数 ≤ 4 或内存 ≤ 4：首次绘制前挂 lite-fx 和实底", () => {
    for (const nav of [{ hardwareConcurrency: 4, deviceMemory: 8 }, { hardwareConcurrency: 4 }, { hardwareConcurrency: 8, deviceMemory: 4 }])
      expect(机(nav), JSON.stringify(nav)).toEqual(["lite-fx", "solid-bg"]);
  });
  it("手机平板、好电脑、取不到核数：什么都不挂", () => {
    expect(机({ hardwareConcurrency: 4, deviceMemory: 2 }, [])).toEqual([]);
    expect(机({ hardwareConcurrency: 8, deviceMemory: 8 })).toEqual([]);
    expect(机({ hardwareConcurrency: 8 })).toEqual([]);
    expect(机({ deviceMemory: 2 })).toEqual([]);
    expect(机({})).toEqual([]);
  });
  it("服务端关了轻量显示（data-lite=off）：4 核也不挂；减少透明度的实底不受影响", () => {
    expect(机({ hardwareConcurrency: 4 }, undefined, { lite: "off" })).toEqual([]);
    expect(机({ hardwareConcurrency: 4 }, ["(pointer: fine)", 少透明], { lite: "off" })).toEqual(["solid-bg"]);
    expect(fs.readFileSync(path.resolve(__dirname, "../src/app/layout.tsx"), "utf8")).toContain('data-lite={process.env.CRM_LITE_FX === "0" ? "off" : undefined}');
  });
  it("系统开了减少透明度只挂实底；减弱动态归样式表的 @media，不挂类", () => {
    expect(机({ hardwareConcurrency: 8 }, [少透明])).toEqual(["solid-bg"]);
    expect(机({ hardwareConcurrency: 8 }, ["(prefers-reduced-motion: reduce)"])).toEqual([]);
  });
  const css = 读全局样式().replace(/\/\*[\s\S]*?\*\//g, "");
  it("实底只有一份写法：减少透明度和 lite-fx 都走 .solid-bg，不另有 reduce 媒体块", () => {
    expect(css).not.toContain("@media (prefers-reduced-transparency: reduce)");
    expect(css).toMatch(/html:root:where\(\.solid-bg\):not\(\[data-mode="dark"\]\) \{[^}]*--shell-blur: none;[^}]*--pop-bg: var\(--panel\)/);
    expect(css).toMatch(/html:root:where\(\.solid-bg\)\[data-mode="dark"\] \{[^}]*--shell-blur: none/);
  });
  it("毛玻璃的值收在变量里，lite-fx 时是 none；没开时和原来一样", () => {
    expect(css).toContain("--float-blur: blur(14px) saturate(1.4); --modal-blur: blur(22px) saturate(1.4);");
    expect(css).toContain("html:root:where(.lite-fx) { --float-blur: none; --modal-blur: none; }");
    expect(css).not.toMatch(/backdrop-filter:\s*blur\(/);
  });
  it("lite-fx 关动画过渡只改时长变量：七档都压到 1ms，不加 !important；antd 三个时长另给 0.001s", async () => {
    const 档 = ["--t-press", "--t-fast", "--t", "--t-morph", "--t-pop", "--t-leave", "--t-seal"];
    expect(css).toContain(`html.lite-fx { ${档.map((x) => `${x}: 1ms;`).join(" ")} }`);
    expect(css).not.toMatch(/\.lite-fx\)?[^{}]*\{[^}]*!important/);
    expect(css).not.toContain("less-motion");
    const { themeConfig, 轻量主题 } = await import("@/lib/theme");
    expect(轻量主题.token).toEqual({ ...themeConfig.token, motionDurationFast: "0.001s", motionDurationMid: "0.001s", motionDurationSlow: "0.001s" });
    expect({ ...轻量主题, token: 0 }).toEqual({ ...themeConfig, token: 0 });
  });
  it("一直转的动画，时长不用被 lite-fx 压短的变量（1ms 一圈会乱闪）", () => {
    const 转 = [...css.matchAll(/animation(?:-duration)?\s*:([^;}]*)/g)].flatMap((m) => m[1].split(/,(?![^(]*\))/)).filter((x) => /\binfinite\b/.test(x));
    expect(转.length).toBeGreaterThan(5);
    expect(转.filter((x) => /var\(--t(-press|-fast|-morph|-pop|-leave|-seal)?\)/.test(x))).toEqual([]);
    expect(css).toContain(".att-ring-fg { animation-duration: 2560ms; }");
  });
  it("滚法() / 少动() 认 lite-fx", () => {
    const 有 = new Set<string>();
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    vi.stubGlobal("document", { documentElement: { classList: { contains: (c: string) => 有.has(c) } } });
    try {
      expect(滚法()).toBe("smooth");
      有.add("lite-fx");
      expect(少动()).toBe(true);
      expect(滚法()).toBe("auto");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("开着页面切系统的减少透明度：实底跟着换；lite-fx 的机器一直挂着", () => {
    const 类 = new Set<string>();
    const q = { matches: false, f: () => {}, addEventListener(_: string, f: () => void) { this.f = f; }, removeEventListener() {} };
    vi.stubGlobal("matchMedia", () => q);
    const el = { classList: { contains: (c: string) => 类.has(c), toggle: (c: string, on: boolean) => (on ? 类.add(c) : 类.delete(c)) } } as unknown as HTMLElement;
    try {
      听实底(el);
      q.matches = true; q.f(); expect(类.has("solid-bg")).toBe(true);
      q.matches = false; q.f(); expect(类.has("solid-bg")).toBe(false);
      类.add("lite-fx"); q.f(); expect(类.has("solid-bg")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it("JS 动画认老电脑：不直接用 motion 的 useReducedMotion（它只读系统设置），走 useSystemReducedMotion", () => {
  const 源 = path.resolve(__dirname, "../src");
  const 直用 = (fs.readdirSync(源, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("generated"))
    .filter((f) => /import \{[^}]*\buseReducedMotion\b[^}]*\} from "motion\/react"/.test(fs.readFileSync(path.join(源, f), "utf8")));
  expect(直用).toEqual([]);
});
