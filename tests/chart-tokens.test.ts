/** 图表色只从令牌取：lib/palette.ts 的 chartColors 和 01-tokens.css 两处一致，暗黑另有一套（app/dark.css） */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chartColors } from "@/lib/palette";

const css = readFileSync(path.join(__dirname, "../src/app/styles/01-tokens.css"), "utf8");
const dark = readFileSync(path.join(__dirname, "../src/app/dark.css"), "utf8");
const 段 = (头: string) => css.slice(css.indexOf(头), css.indexOf("\n}", css.indexOf(头)));
const 名 = (k: string) => `--chart-${k.replace(/(\d)$/, "-$1")}`;

describe("图表色令牌", () => {
  it("浅色：chartColors 和 :root 逐个一致", () => {
    for (const [k, v] of Object.entries(chartColors)) expect(段(":root {")).toContain(`${名(k)}: ${v};`);
  });
  it("暗黑：每个名字都另给了值", () => {
    for (const k of Object.keys(chartColors)) expect(dark).toContain(`${名(k)}: `);
  });
});
