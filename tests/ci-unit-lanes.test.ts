import { describe, it, expect, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 分路 } from "../scripts/ci/unit-shards.mjs";

// 守门 scripts/ci/unit-lanes.sh：分几路都一样，各路的文件合起来就是传入的，不重不漏；默认 2 路还是「界面／其他 + 独跑」。
// 真跑这个脚本，npx 换成替身：只记下这一路在哪个目录、拿到哪些文件，按传入的文件写 json 报告。
const ROOT = path.resolve(__dirname, "..");
const 独跑 = "tests/perf-85k-market-follow-hide.test.ts";
const 文件们 = [
  "tests/a.ui.test.ts",
  "tests/b.ui.test.ts",
  "tests/c.test.ts",
  "tests/d.test.ts",
  "tests/e.test.ts",
  "tests/f.test.ts",
  "tests/g.test.ts",
  独跑,
];
const 替身 = `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path");
const args = process.argv.slice(4);
const files = args.filter((a) => !a.startsWith("--"));
const out = args.find((a) => a.startsWith("--outputFile.json=")).split("=")[1];
fs.appendFileSync(process.env.LANE_LOG, JSON.stringify({ name: path.basename(out, ".json"), dir: process.cwd(), tmp: process.env.TMPDIR, files }) + "\\n");
const ran = files.filter((f) => f !== process.env.LANE_SKIP);
fs.writeFileSync(out, JSON.stringify({ testResults: ran.map((f) => ({ name: path.join(process.cwd(), f) })) }));
process.exit(files.includes(process.env.LANE_FAIL) ? 1 : 0);
`;

type 一路 = { name: string; dir: string; tmp: string; files: string[] };
let 临时 = "";
afterEach(() => fs.rmSync(临时, { recursive: true, force: true }));

function 跑(路数: string | undefined, env: Record<string, string> = {}, files = 文件们) {
  临时 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "unit-lanes-")));
  const 仓 = path.join(临时, "repo");
  for (const d of ["repo/scripts/ci", "repo/node_modules", "bin", "tmp"]) fs.mkdirSync(path.join(临时, d), { recursive: true });
  for (const f of ["unit-lanes.sh", "unit-shards.mjs", "unit-timing.json"]) fs.copyFileSync(path.join(ROOT, "scripts/ci", f), path.join(仓, "scripts/ci", f));
  fs.writeFileSync(path.join(临时, "bin/npx"), 替身, { mode: 0o755 });
  const 记录 = path.join(临时, "lanes.log");
  const 环境: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${path.join(临时, "bin")}${path.delimiter}${process.env.PATH}`,
    TMPDIR: path.join(临时, "tmp"),
    LANE_LOG: 记录,
    ...env,
  };
  delete 环境.UNIT_LANES;
  if (路数 !== undefined) 环境.UNIT_LANES = 路数;
  const r = spawnSync("bash", ["scripts/ci/unit-lanes.sh", "7", ...files], { cwd: 仓, env: 环境, encoding: "utf8" });
  const 路: 一路[] = fs.existsSync(记录)
    ? fs.readFileSync(记录, "utf8").trim().split("\n").map((l) => JSON.parse(l) as 一路).sort((a, b) => (a.name < b.name ? -1 : 1))
    : [];
  return { 码: r.status, 输出: r.stdout + r.stderr, 路, 仓 };
}

describe("CI 单测一片里分几路（scripts/ci/unit-lanes.sh）", () => {
  it.each([undefined, "2"])("路数 %s：界面在本目录、其他在第二份目录、独跑那份最后单独跑", (路数) => {
    const { 码, 输出, 路, 仓 } = 跑(路数);
    expect(码, 输出).toBe(0);
    expect(路.map((x) => [x.name, x.dir, x.files])).toEqual([
      ["vitest-timing-7", 仓, 文件们.slice(0, 2)],
      ["vitest-timing-7-b", `${仓}-lane2`, 文件们.slice(2, 7)],
      ["vitest-timing-7-c", 仓, [独跑]],
    ]);
  });

  it.each(["1", "3", "4", "8"])("路数 %s：合起来就是传入的，不重不漏，各路各有目录和临时目录", (路数) => {
    const { 码, 输出, 路 } = 跑(路数);
    expect(码, 输出).toBe(0);
    expect(路.flatMap((x) => x.files).sort()).toEqual([...文件们].sort());
    const 并行 = 路.filter((x) => x.name !== "vitest-timing-7-c");
    expect(并行).toHaveLength(Math.min(Number(路数), 文件们.length - 1));
    expect(new Set(并行.map((x) => x.dir)).size).toBe(并行.length);
    expect(new Set(并行.map((x) => x.tmp)).size).toBe(并行.length);
    expect(路.find((x) => x.name === "vitest-timing-7-c")?.files).toEqual([独跑]);
    expect(输出).toContain(`实跑合计 ${文件们.length} / 应跑 ${文件们.length}`);
  });

  it.each(["2", "4"])("路数 %s：任一路红，整步红", (路数) => {
    for (const 红的 of [文件们[0], 文件们[6], 独跑]) {
      const { 码, 输出 } = 跑(路数, { LANE_FAIL: 红的 });
      expect(码, `${红的}\n${输出}`).not.toBe(0);
      fs.rmSync(临时, { recursive: true, force: true });
    }
  });

  it.each(["2", "4"])("路数 %s：少跑一份就红", (路数) => {
    const { 码, 输出 } = 跑(路数, { LANE_SKIP: 文件们[5] });
    expect(码).not.toBe(0);
    expect(输出).toContain(`没跑到的：${文件们[5]}`);
  });

  it("路数写错、清单为空都红，一路不跑", () => {
    for (const [路数, files] of [["0", 文件们], ["x", 文件们], ["3", []]] as const) {
      const { 码, 路 } = 跑(路数, {}, [...files]);
      expect(码).not.toBe(0);
      expect(路).toEqual([]);
      fs.rmSync(临时, { recursive: true, force: true });
    }
  });

  it("按耗时均分：长的先放，放进当前最空的一路", () => {
    const 表 = { "a.test.ts": 100, "b.test.ts": 40, "c.test.ts": 30, "d.test.ts": 20 };
    const 路 = 分路(Object.keys(表), 表, 2) as { 文件: string[] }[];
    expect(路.map((x) => x.文件)).toEqual([["a.test.ts"], ["b.test.ts", "c.test.ts", "d.test.ts"]]);
  });
});
