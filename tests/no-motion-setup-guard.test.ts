/**
 * 守卫（源码约定）：测试环境提供关动画开关（按需、默认不关；全局默认关会让 antd 弹层离场卡住，12-09），量抽屉位置等要稳定的用例自己传 noMotion。
 * - vitest.config.ts 必须把 tests/setup-no-motion.ts 挂进 setupFiles；
 * - setup 文件里必须含 `transition:none!important` 和 `animation:none!important`；
 * - Playwright e2e（playwright.config.ts、playwright.enterprise.config.ts）的 use 里必须有 reducedMotion: "reduce"。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (f: string) => fs.readFileSync(path.resolve(f), "utf8");

describe("测试环境关动画开关", () => {
  it("vitest 配置挂了 setup-no-motion", () => {
    expect(读("vitest.config.ts")).toMatch(/setupFiles:\s*\[[^\]]*tests\/setup-no-motion\.ts/);
  });
  it("setup 文件里含关动画样式，且是 !important", () => {
    const s = 读("tests/setup-no-motion.ts");
    expect(s).toContain("transition:none!important");
    expect(s).toContain("animation:none!important");
  });
  it("默认不关动画：只有传 noMotion 才注入（全局关会让 antd 弹层离场卡住，12-09）", () => {
    const s = 读("tests/setup-no-motion.ts");
    expect(s).toMatch(/if \(noMotion\) await ctx\.addInitScript/);
  });
  it.each(["playwright.config.ts", "playwright.enterprise.config.ts"])("%s 开了 reducedMotion", (f) => {
    expect(读(f)).toMatch(/reducedMotion:\s*"reduce"/);
  });
});
