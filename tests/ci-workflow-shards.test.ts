import { describe, it, expect, vi } from "vitest";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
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
    for (const j of ["e2e-web-ent-build", "e2e-ent-flow", "e2e-layout"]) {
      expect(wf.jobs[j].needs, j).toBe("unit-first");
      expect(wf.jobs[j].if, j).toBe("${{ !cancelled() && needs.unit-first.outputs.reuse != 'true' }}"); // 单测范围红了也照跑，别被跳过
    }
    for (const j of ["lint", "gitleaks"]) expect(wf.jobs[j].needs, j).toBeUndefined();
    for (const j of ["perf", "perf-b"]) expect(wf.jobs[j].needs, j).toBe("select");
  });

  it("网页·企业版开：next build 只在打包任务跑一次，六片下载产物直接起服务；打包红了六片不跑、E2E 汇总红", () => {
    type 步 = { run?: string; uses?: string; with?: Record<string, string>; env?: Record<string, string> };
    const 打包 = wf.jobs["e2e-web-ent-build"], 片 = wf.jobs["e2e-web-ent"];
    expect(打包.strategy).toBeUndefined();
    expect(打包.container).toEqual(片.container); // 产物里有绝对路径，两边得在同一种机器上
    expect(打包.env).toEqual(片.env);
    const 打 = (打包.steps as 步[]).find((x) => x.run?.includes("scripts/ci/e2e-build.ts"))!;
    const 跑 = (片.steps as 步[]).find((x) => x.run?.includes("playwright test"))!;
    expect(跑.env).toEqual({ ...打.env, E2E_PREBUILT: "1" });
    expect((打包.steps as 步[]).some((x) => x.run?.includes("--exclude=.next/cache"))).toBe(true);
    const 传 = (打包.steps as 步[]).find((x) => x.uses?.startsWith("actions/upload-artifact"))!.with!;
    const 下 = (片.steps as 步[]).find((x) => x.uses?.startsWith("actions/download-artifact"))!.with!;
    expect(下.name).toBe(传.name);
    expect(JSON.stringify(片.steps)).not.toContain(".next/cache");
    expect(JSON.stringify(打包.steps)).toContain(".next/cache");
    expect(片.needs).toEqual(["unit-first", "e2e-web-ent-build"]);
    expect(片.if).toBe("${{ !cancelled() && needs.unit-first.outputs.reuse != 'true' && needs.e2e-web-ent-build.result == 'success' }}");
    expect(wf.jobs.e2e.needs).toContain("e2e-web-ent-build");
    expect(wf.jobs.e2e.steps[0].run).toContain(`[ "\${{ needs.e2e-web-ent-build.result }}" = success ]`);
  });

  it.each([["", true], ["1", false]])("playwright.config：E2E_PREBUILT=%j 时起服务命令带不带打包 = %s", async (值, 带) => {
    vi.stubEnv("E2E_PROD", "1");
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("E2E_PREBUILT", 值);
    vi.resetModules();
    const { default: config } = await import("../playwright.config");
    const 命令 = (config.webServer as { command: string }).command;
    vi.unstubAllEnvs();
    expect(命令.includes("next build")).toBe(带);
    expect(命令).toContain("e2e/global-setup.ts");
    expect(命令).toContain("next start");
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
  it("打包不查类型只在两个「速度闸门重测」那一步：主打包、正式打包、批末比漂移照查", () => {
    const 名 = "CRM_PERF_SKIP_TYPECHECK";
    const 带的 = Object.entries(wf.jobs).flatMap(([j, job]) => (job.steps ?? []).filter((x: { env?: Record<string, string> }) => x.env?.[名] !== undefined).map((x: { name: string }) => `${j}｜${x.name}`));
    expect(带的).toEqual(["perf-retry｜A：同机比前后（重测）", "perf-b-retry｜B：同机比前后（重测）"]);
    expect(原文.match(new RegExp(名, "g"))).toHaveLength(2); // job 级、工作流级的 env 也没有
    const 别处 = execFileSync("git", ["grep", "-l", 名], { cwd: ROOT, encoding: "utf8" }).trim().split("\n").sort();
    expect(别处).toEqual([".github/workflows/ci.yml", "next.config.ts", "tests/ci-workflow-shards.test.ts"]);
  });

  it.each([[undefined, undefined], ["", undefined], ["1", true]])("next.config：CRM_PERF_SKIP_TYPECHECK=%j 时打包跳过类型检查 = %s", async (值, 跳) => {
    vi.stubEnv("CRM_PERF_SKIP_TYPECHECK", 值);
    vi.stubEnv("NEXT_TSCONFIG_PATH", undefined);
    vi.resetModules();
    const { nextConfig } = await import("../next.config");
    vi.unstubAllEnvs();
    expect(nextConfig.typescript?.ignoreBuildErrors).toBe(跳);
  }, 240_000); // 头一次引 next.config 会顺手打识别运行库，检查机忙时 60 秒不够（PR 884 红过）

  it("改过的测试拨快 40 天、月末伦敦 18 点（北京已是下月）、当天北京 23 点各跑一遍，分几份和取几份对得上", () => {
    expect(wf.jobs.clock.strategy.matrix.days).toEqual([40, "月末", 0]);
    const 份 = wf.jobs.clock.strategy.matrix.part.length;
    expect(wf.jobs.clock.strategy.matrix.part).toEqual(Array.from({ length: 份 }, (_, i) => i + 1));
    const 步: { id?: string; if?: string; run?: string; env?: Record<string, string> }[] = wf.jobs.clock.steps;
    const 拨 = 步.find((x) => x.run?.includes("clock-chunks.sh"))!;
    expect(拨.env?.CLOCK_HOUR).toBe("${{ matrix.days == 0 && '23' || '' }}"); // 只有 0 这档定点
    // 挑文件要用 typescript：排在 npm ci 之后；挑完一份不剩就不拨钟
    const 序 = (f: (x: (typeof 步)[number]) => boolean) => 步.findIndex(f);
    const 挑 = 序((x) => x.id === "pick");
    expect(挑).toBeGreaterThan(序((x) => !!x.run?.includes("npm ci")));
    expect(步[挑].run).toContain("clock-pick.mjs");
    expect(步[挑].run).toContain(`clock-split.mjs \${{ matrix.part }} ${份} $kept`); // 份数改了取法没跟上会漏跑
    // 各份拼起来正好是全部，一份不漏不重；登记过耗时的大文件分开放
    const 全 = fs.readdirSync("tests").filter((f) => f.endsWith(".test.ts")).slice(0, 200).map((f) => `tests/${f}`);
    const 各 = Array.from({ length: 份 }, (_, i) => i + 1).map((n) => execFileSync("node", ["scripts/ci/clock-split.mjs", String(n), String(份), ...全], { encoding: "utf8" }).trim().split(" "));
    expect(各.flat().sort()).toEqual([...全].sort());
    expect(拨.if).toBe("steps.pick.outputs.args != ''");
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

it("拨钟切段：单份估 9 分钟以上的自成一段、时限 22 分钟，其余 13 分钟；一份不少（01-01：一份 14–17 分钟的每次都被掐断）", () => {
  const sh = fs.readFileSync("scripts/ci/clock-chunks.sh", "utf8");
  const js = sh.match(/<<'JS'[^\n]*\n([\s\S]*?)\nJS\n/)![1];
  const 大 = "tests/a-big.ui.test.ts", 小 = ["tests/b.test.ts", "tests/c.test.ts", "tests/d.ui.test.ts"];
  // 耗时表用编造的：真表里最慢那份拆开、变快，都不该让这条红
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "chunks-"));
  fs.mkdirSync(path.join(目录, "scripts/ci"), { recursive: true });
  fs.writeFileSync(path.join(目录, "scripts/ci/unit-timing.json"), JSON.stringify({ 秒: { [大]: 600, [小[0]]: 5, [小[2]]: 40 } }));
  const 段 = execFileSync("node", ["-", 大, ...小], { input: js, encoding: "utf8", cwd: 目录 }).trim().split("\n").map((l) => l.split(" "));
  expect(段.flatMap((x) => x.slice(1)).sort()).toEqual([大, ...小].sort());
  for (const [限, ...份] of 段) expect(限).toBe(份.includes(大) ? "1320" : "780");
  expect(段.find((x) => x.includes(大))!.filter((f) => f.endsWith(".ui.test.ts"))).toEqual([大]);
  expect(sh).toContain('timeout -k 20 "$cap"');
  expect(sh).toContain('[ "$rc" -eq 0 ] || bad=1'); // 超时（124）也算红
  expect(sh.trimEnd().endsWith('exit "$bad"')).toBe(true);
});
