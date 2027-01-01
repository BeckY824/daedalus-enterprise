/**
 * 推送前加跑名单（hooks/select-map.txt）里点名的文件要真在：文件搬家后名单没跟着改，该加跑的用例会悄悄少掉（T-1798）。
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const 行们 = readFileSync("hooks/select-map.txt", "utf8").split("\n").filter((l) => l.trim() && !/^[#@]/.test(l.trim())).map((l) => l.split("\t")[0]);

it("每条路径规则至少还认得一个现有文件", () => {
  const 文件们 = execFileSync("git", ["-c", "core.quotepath=off", "ls-files"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\n");
  expect(行们.length).toBeGreaterThan(5);
  expect(行们.filter((r) => !文件们.some((f) => new RegExp(r).test(f)))).toEqual([]);
});

it("逐个点名的 src/lib 文件都在", () => {
  const 少: string[] = [];
  for (const r of 行们) {
    const m = /^\^src\/lib\/(?:\(([\w-]+)\/\)\?)?\(([\w|-]+)\)\\\.ts\$$/.exec(r);
    for (const 名 of m?.[2].split("|") ?? []) if (!["", ...(m?.[1] ? [`${m[1]}/`] : [])].some((夹) => existsSync(`src/lib/${夹}${名}.ts`))) 少.push(名);
  }
  expect(少, "改 hooks/select-map.txt：文件搬到哪就写哪").toEqual([]);
});
