import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// 守门：ci.yml 里的分片写死处不能和仓库实际脱节（新加 e2e-ent 用例悄悄不跑、改片数漏改一处）
const ROOT = path.resolve(__dirname, "..");
const 原文 = fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 工作流 YAML 结构随意，只在守卫里读
const wf = yaml.load(原文) as { jobs: Record<string, any> };

describe("ci.yml 分片守卫", () => {
  it("e2e-ent-flow 各片 files 并集 = e2e-ent/*.spec.ts 全集，不多不少、不重复", () => {
    const 全集 = fs
      .readdirSync(path.join(ROOT, "e2e-ent"))
      .filter((f) => f.endsWith(".spec.ts"))
      .map((f) => "e2e-ent/" + f.replace(/\.spec\.ts$/, ""))
      .sort();
    const 各片: string[] = wf.jobs["e2e-ent-flow"].strategy.matrix.include.flatMap((x: { files: string }) =>
      x.files.trim().split(/\s+/),
    );
    expect([...各片].sort()).toEqual(全集);
  });

  it("单测片数 10 的四处写死一致（matrix、job 名、select --shards、unit-shards.mjs）", () => {
    const unit = wf.jobs.unit;
    const n = unit.strategy.matrix.shard.length;
    expect(unit.strategy.matrix.shard).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    expect(unit.name).toContain(`/${n}`);
    expect(/单元测试 \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(unit.name)?.[1]).toBe(String(n));
    expect([...原文.matchAll(/related-tests\.mjs select [^\n]*--shards (\d+)/g)].map((m) => m[1])).toEqual([String(n)]);
    expect([...原文.matchAll(/unit-shards\.mjs \$\{\{ matrix\.shard \}\} (\d+)/g)].map((m) => m[1])).toEqual([String(n)]);
  });
});
