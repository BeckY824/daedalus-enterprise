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

  it.each([["perf", "perf-retry", "A", 300], ["perf-b", "perf-b-retry", "B", 400]])("速度闸门 %s：第一台超线给出 red，重测只在 red 时跑、同机比前后，E2E 汇总该跑没跑也算红", (第一, 重, 档, 线) => {
    const b = wf.jobs[第一], r = wf.jobs[重];
    expect(b.name).toBe(`速度闸门 ${档}`);
    expect(r.name).toBe(`速度闸门 ${档} 重测`);
    expect(b.outputs.red).toContain("steps.gate.outputs.red");
    expect(r.needs).toEqual(["select", 第一]);
    expect(r.if).toContain(`needs.${第一}.outputs.red == 'true'`);
    expect(b.strategy).toBeUndefined();
    expect(wf.jobs.e2e.needs).toEqual(expect.arrayContaining([第一, 重]));
    const 汇总: string = wf.jobs.e2e.steps[0].run;
    expect(汇总).toContain(`[ "\${{ needs.${重}.result }}" = skipped ] && [ "\${{ needs.${第一}.outputs.red }}" != true ]`);
    const 第一台: string = b.steps.find((x: { id?: string }) => x.id === "gate").run;
    expect(第一台).toContain(`--limit ${线}`);
    const 重测: string = r.steps.find((x: { name?: string }) => x.name?.includes("重测")).run;
    expect(重测).toContain(`ab-gate.mjs --base /tmp/base --mode ${档}`);
    expect(重测).not.toMatch(/\|\| rc=|exit 0/); // 不吞退出码
  });
  it("改过的测试除了拨快 40 天，还要在月末伦敦 18 点（北京已是下月）跑一遍", () => {
    expect(wf.jobs.clock.strategy.matrix.days).toEqual([40, "月末"]);
    expect(wf.jobs.check.needs).toContain("clock");
  });
  it("速度闸门第一台：只有「只是页面超线」才转重测、以 0 退出，请求出错和没压成都直接红", () => {
    const 跑 = (j: string): string => wf.jobs[j].steps.find((x: { id?: string }) => x.id === "gate").run;
    for (const j of ["perf", "perf-b"]) {
      expect(跑(j), j).toMatch(/if \[ \$rc -ne 0 \] && node scripts\/perf\/ab-gate\.mjs --should-retry \/tmp\/perf\/result\.json; then\s+echo "red=true"/);
      expect(跑(j), j).toMatch(/echo "red=false" >> "\$GITHUB_OUTPUT"; exit \$rc/);
      expect(跑(j).match(/red=true/g), j).toHaveLength(1);
    }
    expect(命令数(原文)).toBe(1);
  });
});
