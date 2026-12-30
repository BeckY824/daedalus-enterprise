import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// 守门：ci.yml 里的分片写死处不能和仓库实际脱节（新加 e2e-ent 用例悄悄不跑、改片数漏改一处）
const ROOT = path.resolve(__dirname, "..");
const 原文 = fs.readFileSync(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 工作流 YAML 结构随意，只在守卫里读
const wf = yaml.load(原文) as { jobs: Record<string, any> };

const 命令数 = (t: string) => [...t.matchAll(/--limit 300/g)].length; // 只有 A 用 300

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

  it("单测片数 20 的四处写死一致（matrix、job 名、select --shards、unit-shards.mjs）", () => {
    const unit = wf.jobs.unit;
    const n = unit.strategy.matrix.shard.length;
    expect(n).toBe(20);
    expect(unit.strategy.matrix.shard).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    expect(unit.name).toContain(`/${n}`);
    expect(/单元测试 \$\{\{ matrix\.shard \}\}\/(\d+)/.exec(unit.name)?.[1]).toBe(String(n));
    expect([...原文.matchAll(/related-tests\.mjs select [^\n]*--shards (\d+)/g)].map((m) => m[1])).toEqual([String(n)]);
    expect([...原文.matchAll(/unit-shards\.mjs \$\{\{ matrix\.shard \}\} (\d+)/g)].map((m) => m[1])).toEqual([String(n)]);
  });

  it("单测先拿机器：E2E / 排版只等「单测先排队」，它不看测试结果；速度闸门只等「单测范围」", () => {
    const 先排 = wf.jobs["unit-first"];
    expect(先排.needs).toBe(wf.jobs.unit.needs);
    expect(先排.if).toBe("${{ !cancelled() }}");
    for (const j of ["e2e-web-ent", "e2e-ent-flow", "e2e-layout"]) {
      expect(wf.jobs[j].needs, j).toBe("unit-first");
      expect(wf.jobs[j].if, j).toBe("${{ !cancelled() && needs.unit-first.outputs.reuse != 'true' }}"); // 单测范围红了也照跑，别被跳过
    }
    for (const j of ["lint", "gitleaks"]) expect(wf.jobs[j].needs, j).toBeUndefined();
    for (const j of ["perf", "perf-b"]) expect(wf.jobs[j].needs, j).toBe("select");
  });

  it("速度闸门 B：第一台恒绿并给出 red，重测 job 只在 red 时跑，E2E 汇总认三个 job，线都是 400", () => {
    const b = wf.jobs["perf-b"];
    const r = wf.jobs["perf-b-retry"];
    expect(b.name.startsWith("速度闸门")).toBe(true);
    expect(r.name.startsWith("速度闸门")).toBe(true);
    expect(b.outputs.red).toContain("steps.gate.outputs.red");
    expect(r.needs).toBe("perf-b");
    expect(r.if).toContain("needs.perf-b.outputs.red == 'true'");
    expect(wf.jobs.perf.strategy).toBeUndefined();
    expect(wf.jobs.e2e.needs).toEqual(expect.arrayContaining(["perf", "perf-b", "perf-b-retry"]));
    const 汇总: string = wf.jobs.e2e.steps[0].run;
    expect(汇总).toContain('needs.perf-b-retry.result }}" = skipped');
    // 第一台那一步无论红绿都 exit 0（否则这一行红，逐行读检查的脚本会误判）；重测那一步不吞退出码
    const 第一台: string = b.steps.find((x: { id?: string }) => x.id === "gate").run;
    expect(第一台).toMatch(/exit 0\s*$/);
    const 重测: string = r.steps.find((x: { name?: string }) => x.name?.includes("重测")).run;
    expect(重测).not.toMatch(/\|\| rc=|exit 0/);
    for (const 命令 of [第一台, 重测]) expect(命令).toContain("--limit 400");
    expect(命令数(原文)).toBe(1);
  });
});
