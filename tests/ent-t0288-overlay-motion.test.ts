/**
 * T-0288：下拉 / 气泡 / 弹窗 / 抽屉的进出场时长统一在 160–200ms（用 --t = 180）；减弱动态时不覆盖（走兜底只留淡入淡出）。
 * 读样式文件断言（时长好不好看测不出，规矩测得出）
 */
import { describe, it, expect } from "vitest";
import { 读全局样式 } from "./css-read";

const css = 读全局样式();
const 根 = css.slice(css.indexOf(":root"), css.indexOf("\n}"));
const 浮层族 = ":is(.ant-dropdown, .ant-dropdown-menu-submenu-popup, .ant-select-dropdown, .ant-picker-dropdown, .ant-cascader-dropdown, .ant-tooltip, .ant-popover):is(";

describe("T-0288 浮层缓动统一", () => {
  it("--t 在 160–200 之间", () => {
    const t = Number(/--t:\s*(\d+)ms/.exec(根)?.[1]);
    expect(t).toBeGreaterThanOrEqual(160);
    expect(t).toBeLessThanOrEqual(200);
  });
  it("下拉族进场、离场的 animation-duration 都是 var(--t)，不再用 --t-pop / --t-fast", () => {
    for (const 键 of [".ant-slide-up-enter, ", ".ant-slide-up-leave, "]) {
      const 起 = css.indexOf(浮层族 + "\n  " + 键);
      expect(起, `找不到 ${键} 那条`).toBeGreaterThan(-1);
      const 块 = css.slice(起, css.indexOf("}", 起));
      expect(块).toMatch(/animation-duration: var\(--t\) !important/);
    }
  });
  it("模态 / 其余 slide、zoom 的离场也是 var(--t)", () => {
    const 起 = css.indexOf(".ant-slide-up-leave, .ant-slide-down-leave, .ant-zoom-big-leave, .ant-zoom-leave {");
    expect(css.slice(起, css.indexOf("}", 起))).toMatch(/animation-duration: var\(--t\) !important/);
  });
  it("抽屉的进出场时长 = var(--t)，且只在没开减弱动态时覆盖", () => {
    const 起 = css.indexOf('.ant-drawer :is([class*="-mask-motion-"]');
    expect(起).toBeGreaterThan(-1);
    expect(css.slice(起, css.indexOf("}", 起))).toMatch(/transition-duration: var\(--t\) !important/);
    const 前 = css.lastIndexOf("@media", 起);
    expect(css.slice(前, 起)).toMatch(/prefers-reduced-motion: no-preference/);
  });
});

describe("T-0287 客户详情切项目页签：旧内容淡到 0.6、不出骨架", () => {
  it("样式：页签等待时 .cd-zb 淡到 0.6；页面引入了这份样式", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.resolve(__dirname, "../src/app/(app)/customers/[id]");
    const c = fs.readFileSync(path.join(dir, "detail-1214.css"), "utf8");
    expect(c).toMatch(/\.rec-zone:has\(\.cd-pj-pill > \.nav-pend\) \.cd-zb \{ opacity: 0\.6; \}/);
    expect(fs.readFileSync(path.join(dir, "page.tsx"), "utf8")).toContain('import "./detail-1214.css";');
    // 切项目页签是 <Link replace scroll=false>：旧内容靠 transition 留着，不走 loading.tsx / 骨架
    expect(fs.existsSync(path.join(dir, "loading.tsx"))).toBe(false);
  });
});
