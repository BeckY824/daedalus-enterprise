/** 写 scrollbar-gutter: stable 的规则必须同时写死 overflow-y: scroll：Safari 只写 stable 时没东西可滚就不留槽，左右留白不等（12-26） */
import { expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve("src");
const 样式 = (fs.readdirSync(根, { recursive: true }) as string[]).filter((f) => f.endsWith(".css"));

/** 一份样式里只有 stable、没写死竖条的那几条（取最里层的花括号块） */
const 漏 = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)]
  .filter(([, , 体]) => /scrollbar-gutter\s*:\s*stable/.test(体!) && !/overflow-y\s*:\s*scroll/.test(体!))
  .map(([, 选]) => 选!.trim());

it("认得出漏写的", () => {
  expect(漏("@media (min-width: 1px) { .a { scrollbar-gutter: stable; } .b { overflow-y: scroll; scrollbar-gutter: stable; } .c { scrollbar-gutter: auto; } }")).toEqual([".a"]);
});

it("全站样式没有漏写的", () => {
  expect(样式.length).toBeGreaterThan(20);
  expect(样式.flatMap((f) => 漏(fs.readFileSync(path.join(根, f), "utf8")).map((s) => `${f}: ${s.slice(0, 80)}`))).toEqual([]);
});
