/** 服务端会把同一个文件按入口各载一份：模块里自己 new 的异步上下文，另一份代码读不到（审 0101七十五）。一律走 lib/process-als 的 全进程上下文 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 源们 = execFileSync("git", ["-c", "core.quotepath=false", "ls-files", "src"], { encoding: "utf8", maxBuffer: 1e8 })
  .split("\n").filter((f) => /\.tsx?$/.test(f) && !f.startsWith("src/generated/"));

describe("异步上下文全进程一份", () => {
  const 文 = 源们.map((f) => [f, readFileSync(f, "utf8")] as const);
  it("除 lib/process-als.ts 外不许自己 new AsyncLocalStorage", () => {
    expect(文.filter(([f, s]) => f !== "src/lib/process-als.ts" && /new AsyncLocalStorage\s*[<(]/.test(s)).map(([f]) => f)).toEqual([]);
  });
  it("名字不重：重了两处会串成一份", () => {
    const 名 = 文.flatMap(([, s]) => [...s.matchAll(/全进程上下文(?:<[^\n]*>)?\("([^"]+)"\)/g)].map((m) => m[1]));
    expect(名.length).toBeGreaterThan(10);
    expect(名.filter((n, i) => 名.indexOf(n) !== i)).toEqual([]);
  });
});
