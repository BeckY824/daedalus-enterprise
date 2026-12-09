/**
 * 守卫（源码约定）：测试环境必须全局关动画，免得抽屉滑入中途量位置导致 CI 偶红（12-08）。
 * - vitest.config.ts 必须把 tests/setup-no-motion.ts 挂进 setupFiles；
 * - setup 文件里必须含 `transition:none!important` 和 `animation:none!important`；
 * - Playwright e2e（playwright.config.ts、playwright.enterprise.config.ts）的 use 里必须有 reducedMotion: "reduce"。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (f: string) => fs.readFileSync(path.resolve(f), "utf8");

describe("测试环境全局关动画", () => {
  it("vitest 配置挂了 setup-no-motion", () => {
    expect(读("vitest.config.ts")).toMatch(/setupFiles:\s*\[[^\]]*tests\/setup-no-motion\.ts/);
  });
  it("setup 文件里含关动画样式，且是 !important", () => {
    const s = 读("tests/setup-no-motion.ts");
    expect(s).toContain("transition:none!important");
    expect(s).toContain("animation:none!important");
  });
  it.each(["playwright.config.ts", "playwright.enterprise.config.ts"])("%s 开了 reducedMotion", (f) => {
    expect(读(f)).toMatch(/reducedMotion:\s*"reduce"/);
  });
});
