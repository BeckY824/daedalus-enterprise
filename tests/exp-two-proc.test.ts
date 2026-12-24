/**
 * 两进程试验（只在 exp/two-proc-unit 分支）：单测每片拆成两个进程后，任何一个进程出事整片都得红，文件一份不能多不能少。
 * 真走一遍编排（拷目录、起两个进程、收报告），只把 vitest 换成按文件内容演戏的小脚本。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import yaml from "js-yaml";
import { 分两半, 原清单, 核对, 跑一片 } from "../scripts/ci/exp-two-proc.mjs";

const ROOT = path.resolve(__dirname, "..");
const 读 = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

// 文件内容决定怎么演：绿 / 红 / 崩（退出码 0 但不出报告）/ 漏（报告里少这一份）/ 卡（一直不退）
const 假vitest = `
import fs from "node:fs"; import path from "node:path";
const 参 = process.argv.slice(2);
const 出 = 参.find((x) => x.startsWith("--outputFile.json=")).split("=")[1];
fs.writeFileSync("prisma/test.db", "");
const 演 = 参.filter((x) => x.startsWith("tests/")).map((f) => [f, fs.readFileSync(f, "utf8")]);
if (演.some(([, x]) => x === "崩")) process.exit(0);
if (演.some(([, x]) => x === "卡")) setInterval(() => {}, 1000);
else {
  fs.writeFileSync(出, JSON.stringify({ testResults: 演.filter(([, x]) => x !== "漏").map(([f, x]) => ({
    name: path.resolve(f), status: x === "红" ? "failed" : "passed", startTime: 0, endTime: 1,
    assertionResults: [{ status: x === "红" ? "failed" : "passed", fullName: "某条用例" }] })) }));
  process.exitCode = 演.some(([, x]) => x === "红") ? 1 : 0;
}
`;

describe("一片拆两个进程跑", () => {
  let 临时 = "";
  let 日志: string[] = [];
  beforeEach(() => {
    临时 = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "exp2p-test-")));
    日志 = [];
    vi.spyOn(console, "log").mockImplementation((x) => void 日志.push(String(x)));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(临时, { recursive: true, force: true });
  });

  async function 演一片(内容: Record<string, string>, 上限秒 = 30) {
    const 根 = path.join(临时, "repo");
    for (const d of ["tests", "prisma", "node_modules"]) fs.mkdirSync(path.join(根, d), { recursive: true });
    for (const [f, x] of Object.entries(内容)) fs.writeFileSync(path.join(根, f), x);
    fs.writeFileSync(path.join(临时, "假.mjs"), 假vitest);
    const r = await 跑一片({
      方式: "two", 片: 1, 轮: 1, 原: Object.keys(内容), 根, 临时根: 临时, 上限秒,
      命令: [process.execPath, path.join(临时, "假.mjs")],
    });
    return { ...r, 根 };
  }
  const 四份 = { "tests/a.test.ts": "绿", "tests/b.test.ts": "绿", "tests/c.test.ts": "绿", "tests/d.test.ts": "绿" };
  // 假文件名都不在耗时表里，权重一样：a、c 归甲，b、d 归乙

  it("两个进程都绿：整片绿，合成的耗时报告一份不少", async () => {
    const r = await 演一片(四份);
    expect(r.红因).toEqual([]);
    expect(r.绿).toBe(true);
    const 合 = JSON.parse(fs.readFileSync(path.join(r.根, "test-results/vitest-timing-1.json"), "utf8")).testResults;
    expect(合.map((t: { name: string }) => path.relative(r.根, t.name)).sort()).toEqual(Object.keys(四份));
  });

  it.each([["甲", "tests/a.test.ts"], ["乙", "tests/b.test.ts"]])("只有%s那一半有用例失败：整片红，日志写明是哪条", async (名, 文件) => {
    const r = await 演一片({ ...四份, [文件]: "红" });
    expect(r.绿).toBe(false);
    expect(日志.join("\n")).toContain(`红 ${名}：${文件} > 某条用例`);
  });

  it.each([["甲", "tests/a.test.ts"], ["乙", "tests/b.test.ts"]])("%s那一半退出码 0 但没产出结果：整片红", async (名, 文件) => {
    const r = await 演一片({ ...四份, [文件]: "崩" });
    expect(r.绿).toBe(false);
    expect(日志.join("\n")).toContain(`红 ${名}：没有产出结果`);
  });

  it("一半少跑了一份文件：整片红，写明少了哪份", async () => {
    const r = await 演一片({ ...四份, "tests/d.test.ts": "漏" });
    expect(r.绿).toBe(false);
    expect(日志.join("\n")).toContain("红 乙：该跑 2 份、实际 1 份；少 tests/d.test.ts");
  });

  it("一半卡住不退：到上限停掉，整片红", async () => {
    const r = await 演一片({ ...四份, "tests/b.test.ts": "卡" }, 2);
    expect(r.绿).toBe(false);
    expect(日志.join("\n")).toContain("红 乙：退出码 超过 2 秒没跑完，已停");
  });
});

describe("分文件和接线", () => {
  it("12 片每片：两半加最后单独跑的，合起来和原清单一字不差、不重不漏", () => {
    const 表 = JSON.parse(读("scripts/ci/exp-two-proc-timing.json")).秒;
    const 名单 = 读("scripts/ci/exp-two-proc-serial.txt").split("\n").map((x) => x.trim()).filter((x) => x && !x.startsWith("#"));
    for (let 片 = 1; 片 <= 12; 片++) {
      const 原 = 原清单(片, 12);
      const 分 = 分两半(原, 表, 名单);
      expect([...分.甲, ...分.乙, ...分.串行].sort(), `片 ${片}`).toEqual([...原].sort());
      expect(() => 核对(原, 分)).not.toThrow();
      expect(() => 核对(原, { ...分, 甲: 分.甲.slice(1) })).toThrow();
      expect(() => 核对(原, { ...分, 乙: [...分.乙, 分.甲[0]] })).toThrow();
    }
  });

  it("ci.yml 单测那一步走两进程，文件清单用「算这片的文件」给的那份，步骤不吞退出码", () => {
    const wf = yaml.load(读(".github/workflows/ci.yml")) as { jobs: { unit: { steps: { run?: string; env?: Record<string, string>; "continue-on-error"?: boolean }[] } } };
    const 步 = wf.jobs.unit.steps.filter((s) => /vitest run|exp-two-proc/.test(s.run ?? ""));
    expect(步.map((s) => s.run)).toEqual(["node scripts/ci/exp-two-proc.mjs run two ${{ matrix.shard }} 12 1"]);
    expect(步[0].env?.UNIT_FILES).toBe("${{ steps.files.outputs.args }}");
    expect(步[0]["continue-on-error"]).toBeUndefined();
  });
});
