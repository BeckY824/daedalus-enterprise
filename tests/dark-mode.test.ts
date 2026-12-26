/**
 * 暗黑（P10）的守卫：app/dark.css 怎么盖、盖没盖全、对比度够不够。
 *
 * 漏一个颜色变量不会报错，只会在暗底上留一块浅色。这里叠一遍 token 层：根块 → dark.css 里的暗块（:root[data-mode="dark"]）。
 * 凡是最后落在亮色层、且值里写着色值（hex / rgb）的变量，或阴影/底纹变量，都算漏了。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 拆块, 变量, 根变量, 源 } from "./css-read";

const 暗文 = fs.readFileSync(path.join(源, "app/dark.css"), "utf8");
const 暗块 = 拆块(暗文);
const 根 = 根变量();

const 选择器们 = (s: string) => s.split(",").map((x) => x.trim());
/** 只数属性选择器和 :root（:not 本身不算、括号里的算），够这几种选择器用 */
const 权重 = (s: string) => (s.match(/\[/g) ?? []).length + (s.match(/:root/g) ?? []).length;

function 层(选择器: (x: string) => boolean, 块们: ReturnType<typeof 拆块>): Map<string, string> {
  const r = new Map<string, string>();
  for (const b of 块们) if (b.token块 && 选择器们(b.选择器).some(选择器)) for (const [k, v] of 变量(b.体)) r.set(k, v);
  return r;
}

const 暗层 = 层((x) => x === ':root[data-mode="dark"]', 暗块);
const 亮小样 = 层((x) => x === '[data-mode-preview="light"]', 暗块);

type 层 = { 名: string; 暗: boolean; 值: Map<string, string> };
function 叠(暗: boolean): 层[] {
  const 层们: 层[] = [{ 名: "根块", 暗: false, 值: 根 }];
  if (暗) 层们.push({ 名: "暗块", 暗: true, 值: 暗层 });
  return 层们;
}

function 解(层们: 层[]): Map<string, { 值: string; 层: 层 }> {
  const r = new Map<string, { 值: string; 层: 层 }>();
  for (const l of 层们) for (const [k, v] of l.值) r.set(k, { 值: v, 层: l });
  return r;
}

function 取色(表: Map<string, { 值: string }>, 名: string, 深 = 0): string {
  const v = 表.get(名)?.值;
  if (v === undefined) throw new Error(`${名} 没定义`);
  const m = /^var\((--[\w-]+)\)$/.exec(v);
  if (m) {
    if (深 > 10) throw new Error(`${名} 的 var() 链太深`);
    return 取色(表, m[1], 深 + 1);
  }
  return v;
}

function 亮度(hex: string): number {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`不是 6 位 hex：${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const 对比 = (a: string, b: string) => {
  const [x, y] = [亮度(a), 亮度(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const 有色值 = (v: string) => /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(v);
const 必盖 = new Set(["--shadow-card", "--shadow-pop", "--page-pattern"]);

describe("暗黑：选择器与优先级", () => {
  it("layout 在 globals.css、antd-dark.css 之后才引入 dark.css", () => {
    const l = fs.readFileSync(path.join(源, "app/layout.tsx"), "utf8");
    const 暗 = l.indexOf('import "./dark.css"');
    expect(暗).toBeGreaterThan(0);
    for (const s of ["globals", "antd-dark"]) {
      const i = l.indexOf(`import "./${s}.css"`);
      expect(i, s).toBeGreaterThan(0);
      expect(i, s).toBeLessThan(暗);
    }
    // dark.css 之后不许再引别的样式表
    expect(l.slice(暗 + 1)).not.toMatch(/import "\.\/[^"]+\.css"/);
  });

  it("dark.css 只有 token 块，:root 选择器都是 :root[data-mode=\"dark\"]（压过 globals.css 的 :root）", () => {
    expect(暗块.length).toBeGreaterThan(0);
    for (const b of 暗块) {
      expect(b.token块, b.选择器).toBe(true);
      for (const s of 选择器们(b.选择器)) {
        if (s.startsWith("[data-mode-preview=")) continue;
        expect(s, s).toBe(':root[data-mode="dark"]');
        expect(权重(s), s).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it("dark.css 里的变量名根块里都有", () => {
    const 多 = 暗块.flatMap((b) => [...变量(b.体).keys()]).filter((k) => !根.has(k));
    expect(多).toEqual([]);
  });

  it("「浅色」小样的值和根块一致", () => {
    expect(亮小样.size).toBeGreaterThan(0);
    for (const [k, v] of 亮小样) expect(v, k).toBe(根.get(k));
  });
});

describe("暗黑：盖全、对比度够", () => {
  const 表 = 解(叠(true));
  it("带色值的变量最后都落在暗层", () => {
    const 漏 = [...表]
      .filter(([k, x]) => !x.层.暗 && (有色值(x.值) || 必盖.has(k)))
      .map(([k, x]) => `${k}（${x.层.名}：${x.值}）`);
    expect(漏).toEqual([]);
  });
  it("WCAG 对比度", () => {
    const 对 = (a: string, b: string, 线 = 4.5) => {
      const r = 对比(取色(表, a), 取色(表, b));
      expect(r, `${a} / ${b} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(线);
    };
    对("--ink", "--panel");
    对("--ink-soft", "--panel");
    对("--text-muted", "--panel");
    对("--brand-deep", "--brand-bg");
    for (const s of ["success", "warning", "danger"]) 对(`--${s}-text`, `--${s}-bg`);
    对("--on-ink", "--brand");
    expect(取色(表, "--panel")).not.toBe(取色(表, "--ink"));
  });
});

describe("亮色：根块对比度", () => {
  const 表 = 解(叠(false));
  it("ink / panel、text-muted / panel ≥ 4.5", () => {
    for (const a of ["--ink", "--text-muted"]) {
      const r = 对比(取色(表, a), 取色(表, "--panel"));
      expect(r, `${a} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("UI-01 · 视觉底盘 token", () => {
  it("底盘 token 都在 :root，值照规范（16px 大卡、32px 胶囊、选中环、柔影）", () => {
    expect(根.get("--canvas")).toBe("var(--workbench)");
    expect(根.get("--r-surface")).toBe("var(--r-hero)");
    expect(根.get("--r-hero")).toBe("16px");
    expect(根.get("--pill-h")).toBe("32px");
    expect(根.get("--r-pill")).toBe("var(--r-tag)");
    expect(根.get("--ring-select")).toBe("0 0 0 2px var(--brand-line)");
    expect(根.get("--shadow-soft")).toMatch(/^0 1px 2px rgb\(0 0 0 \/ 0\.03\), 0 4px 16px rgb\(0 0 0 \/ var\(--soft-a\)\)$/);
    expect(根.get("--soft-a")).toBe("0.05");
  });
  it("深色柔影透明度比浅色重（暗底上才看得出浮起）", () => {
    expect(Number(暗层.get("--soft-a"))).toBeGreaterThan(Number(根.get("--soft-a")));
  });

  it("穿帮 1（复盘 全周期漏斗）：深色柱条是 brand 混 ≥50%，不再是 18%（#26324d 贴卡底）；轨道抬到 --line", () => {
    // 深浅两套只差百分比：公式写一处，深色只改 --funnel-*-p（color-mix 只减不增）
    const 混 = (v: string | undefined) => Number(/^(\d+)%$/.exec(v ?? "")?.[1] ?? 0);
    expect(根.get("--funnel-bar")).toBe("color-mix(in srgb, var(--brand) var(--funnel-bar-p), var(--panel))");
    expect(暗层.get("--funnel-bar")).toBeUndefined();
    expect(混(根.get("--funnel-bar-p"))).toBe(18);
    expect(混(暗层.get("--funnel-bar-p"))).toBeGreaterThanOrEqual(50);
    expect(暗层.get("--funnel-bar-line")).toBe("var(--brand)");
    expect(暗层.get("--funnel-track")).toBe("var(--line)");
    const 样 = fs.readFileSync(path.join(源, "app/styles/06-visual-system.css"), "utf8");
    expect(样).toMatch(/\.pfun-s1 \{ stop-color: var\(--chart-blue-1\); \}/);
  });

  it("穿帮 2（渠道 转化漏斗 + 低效渠道预警）：四档漏斗柱深色都 ≥42%；预警琥珀深色亮于文字底；样式表走 token", () => {
    for (const i of [0, 1, 2, 3]) {
      expect(根.get(`--funnel-l${i}`)).toBe(`color-mix(in srgb, var(--brand) var(--funnel-l${i}-p), var(--panel))`);
      const m = /^(\d+)%$/.exec(暗层.get(`--funnel-l${i}-p`) ?? "");
      expect(Number(m?.[1]), `--funnel-l${i}`).toBeGreaterThanOrEqual(42);
    }
    const 表 = 解(叠(true));
    expect(对比(取色(表, "--warn-mark"), 取色(表, "--panel"))).toBeGreaterThanOrEqual(7);
    const 列 = fs.readFileSync(path.join(源, "app/styles/08-lists.css"), "utf8");
    for (const i of [0, 1, 2, 3]) expect(列).toContain(`.chan-fun-l${i} { background: var(--chart-blue-${Math.min(i + 2, 4)}); }`);
    const 详 = fs.readFileSync(path.join(源, "app/styles/14-cust-detail-d.css"), "utf8");
    expect(详).toMatch(/\.chan-dot\.is-warn \{ background: var\(--warn-mark\); \}/);
    expect(详).toMatch(/\.chan-dash-fun-track \{[^}]*background: var\(--chart-track\)/);
  });

  it("穿帮 3（滚动条）：深色根声明 color-scheme: dark，滚动条拇指 / 轨道专配，thin 容器也吃 scrollbar-color", () => {
    expect(暗文).toMatch(/:root\[data-mode="dark"\][^{]*\{\s*color-scheme: dark;/);
    expect(暗层.get("--scrollbar-thumb")).toBeTruthy();
    expect(暗层.get("--scrollbar-thumb")).not.toBe(根.get("--scrollbar-thumb"));
    const 通 = fs.readFileSync(path.join(源, "app/styles/04-common.css"), "utf8");
    expect(通).toContain('::-webkit-scrollbar-thumb {\n  background: var(--scrollbar-thumb);');
    expect(通).toContain(':root[data-mode="dark"] * { scrollbar-color: var(--scrollbar-thumb) var(--scrollbar-track); }');
  });
});
