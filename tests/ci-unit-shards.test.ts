import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { 分片 } from "../scripts/ci/unit-shards.mjs";

const ROOT = path.resolve(__dirname, "..");

function 全部用例(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) 全部用例(p, out);
    else if (e.name.endsWith(".test.ts")) out.push(path.relative(ROOT, p).split(path.sep).join("/"));
  }
  return out;
}

describe("CI 单测按实测耗时分片（scripts/ci/unit-shards.mjs）", () => {
  const 表 = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/ci/unit-timing.json"), "utf8")).秒 as Record<string, number>;

  it("每个用例文件恰好落在一片里，不漏不重（新文件不在耗时表里也一样）", () => {
    const 文件们 = [...全部用例(path.join(ROOT, "tests")), "tests/不存在的新文件.test.ts", "tests/不存在的新界面.ui.test.ts"];
    const r = 分片(文件们, 表, 20) as { 文件: string[] }[];
    expect(r.flatMap((x) => x.文件).sort()).toEqual([...文件们].sort());
  });

  it("命令行逐片打出来的文件合起来就是全部用例，不漏不重（CI 实际走的就是这条）", () => {
    const 各片 = Array.from({ length: 20 }, (_, i) =>
      execFileSync("node", ["scripts/ci/unit-shards.mjs", String(i + 1), "20"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
        .trim()
        .split(" "),
    );
    expect(各片.flat().sort()).toEqual(全部用例(path.join(ROOT, "tests")).sort());
  });

  it("很短的文件也算启动时间；新界面用例按界面类的中位数估，不按全表", () => {
    const 小表 = { "a.ui.test.ts": 40, "b.test.ts": 0, "c.test.ts": 0 };
    const 秒 = (f: string) => (分片([f], 小表, 1) as { 秒: number }[])[0].秒;
    expect(秒("b.test.ts")).toBeGreaterThan(1);
    expect(秒("新.ui.test.ts")).toBe(秒("a.ui.test.ts"));
    expect(秒("新.test.ts")).toBe(秒("b.test.ts"));
  });

  it("同样输入同样输出（各片各自算一遍要一致）", () => {
    const 文件们 = 全部用例(path.join(ROOT, "tests"));
    expect(分片(文件们, 表, 20)).toEqual(分片([...文件们].reverse(), 表, 20));
  });

  it("各片估算耗时最大最小差不超过最大单文件的耗时", () => {
    const 文件们 = 全部用例(path.join(ROOT, "tests"));
    const 秒 = (分片(文件们, 表, 20) as { 秒: number }[]).map((x) => x.秒);
    expect(Math.max(...秒) - Math.min(...秒)).toBeLessThanOrEqual(Math.max(...Object.values(表)));
  });
});
