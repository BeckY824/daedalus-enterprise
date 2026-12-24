/** T-1059：看别人视角时页面上不摆点了没用的钮。引了服务端动作的界面文件要走公用判断（useViewAs / 看别人时收）；下面名单之外的新文件没走就红。 */
import { expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import 存量 from "./view-as-write-guard.list.json";

const 读 = (p: string) => readFileSync(p, "utf8");
const 全部 = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "generated" ? [] : e.isDirectory() ? 全部(path.posix.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.posix.join(d, e.name)] : []));
const 文件 = 全部("src");
const 动作模块 = new Set(文件.filter((p) => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(读(p))));
const 找 = (从: string, spec: string) => {
  const 底 = spec.startsWith("@/") ? `src/${spec.slice(2)}` : spec.startsWith(".") ? path.posix.join(path.posix.dirname(从), spec) : null;
  return 底 && [".ts", ".tsx", "/index.ts", "/index.tsx"].map((x) => 底 + x).find((x) => existsSync(x));
};
const 引了动作 = (p: string) => [...读(p).matchAll(/^import\s+(?!type\b)[^;]*?\s+from\s+["']([^"']+)["']|import\(["']([^"']+)["']\)/gm)].some((m) => 动作模块.has(找(p, m[1] ?? m[2]) ?? ""));
const 没走 = 文件.filter((p) => p.endsWith(".tsx") && 引了动作(p) && !/\b(useViewAs|看别人时收)\b/.test(读(p)));

it("新的界面文件引了服务端动作，要走看别人视角的公用判断", () => {
  expect(没走.filter((p) => !(存量 as string[]).includes(p))).toEqual([]);
});
it("存量名单只减不增：已经走了公用判断或删掉的文件从名单里去掉", () => {
  expect((存量 as string[]).filter((p) => !没走.includes(p))).toEqual([]);
});
