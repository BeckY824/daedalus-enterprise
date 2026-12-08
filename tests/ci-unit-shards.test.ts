import { describe, it, expect } from "vitest";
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
    const 文件们 = [...全部用例(path.join(ROOT, "tests")), "tests/不存在的新文件.test.ts"];
    const r = 分片(文件们, 表, 10) as { 文件: string[] }[];
    expect(r.flatMap((x) => x.文件).sort()).toEqual([...文件们].sort());
  });

  it("同样输入同样输出（各片各自算一遍要一致）", () => {
    const 文件们 = 全部用例(path.join(ROOT, "tests"));
    expect(分片(文件们, 表, 10)).toEqual(分片([...文件们].reverse(), 表, 10));
  });

  it("各片估算耗时最大最小差不超过最大单文件的耗时", () => {
    const 文件们 = 全部用例(path.join(ROOT, "tests"));
    const 秒 = (分片(文件们, 表, 10) as { 秒: number }[]).map((x) => x.秒);
    expect(Math.max(...秒) - Math.min(...秒)).toBeLessThanOrEqual(Math.max(...Object.values(表)));
  });
});
