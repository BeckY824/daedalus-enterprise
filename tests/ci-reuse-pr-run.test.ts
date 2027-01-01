import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { spawn } from "node:child_process";
import { 可复用, 取接口 } from "../scripts/ci/reuse-pr-run.mjs";

// T-0953：main 的树和已跑绿的 PR 全套是同一份时，推 main 那一轮只跑快检；任何一项对不上都照跑全套
const 树 = "a".repeat(40);
const 头 = "b".repeat(40);
const 合 = "c".repeat(40);
const 仓 = "o/r";
const 标记 = `2000-01-01T00:00:00.000Z CI范围=全套 测试代码树=${树}`;

function 造(改: Record<string, unknown> = {}) {
  const 答: Record<string, unknown> = {
    pulls: [{ merged_at: "x", base: { ref: "main" }, merge_commit_sha: 合, head: { sha: 头, repo: { full_name: 仓 } } }],
    runs: { workflow_runs: [{ name: "CI", id: 1, status: "completed", conclusion: "success", created_at: "1" }] },
    jobs: { jobs: [{ name: "单测范围", id: 2, conclusion: "success" }] },
    logs: `别的行\n${标记}\n`,
    headTree: 树,
    ...改,
  };
  const gh = (接口: string) => {
    const k = 接口.includes("/pulls") ? "pulls" : 接口.includes("/logs") ? "logs" : 接口.includes("/jobs") ? "jobs" : "runs";
    if (答[k] instanceof Error) throw 答[k];
    return k === "logs" ? (答[k] as string) : JSON.stringify(答[k]);
  };
  const treeOf = (sha: string) => (sha === 合 ? 树 : (答.headTree as string));
  return 可复用({ repo: 仓, sha: 合, attempt: "1", gh, treeOf, ...(改.参 as object) });
}
const 跑 = (x: object) => ({ workflow_runs: [{ name: "CI", id: 1, status: "completed", created_at: "1", ...x }] });

describe("推 main 能否复用 PR 全套（scripts/ci/reuse-pr-run.mjs）", () => {
  it("树相同、PR 全套绿、测的就是这棵树：复用", () => {
    expect(造().reuse).toBe(true);
  });

  it.each([
    ["手动重跑", { 参: { attempt: "2" } }],
    ["没有对应 PR", { pulls: [] }],
    ["别的仓库来的 PR", { pulls: [{ merged_at: "x", base: { ref: "main" }, merge_commit_sha: 合, head: { sha: 头, repo: { full_name: "x/y" } } }] }],
    ["PR 头的树不同", { headTree: "d".repeat(40) }],
    ["PR 那轮是红的", { runs: 跑({ conclusion: "failure" }) }],
    ["PR 那轮还在跑", { runs: 跑({ status: "in_progress", conclusion: null }) }],
    ["最近一次红、更早一次绿", { runs: { workflow_runs: [...跑({ conclusion: "success" }).workflow_runs, { name: "CI", id: 3, status: "completed", conclusion: "failure", created_at: "2" }] } }],
    ["PR 只跑了牵连的", { logs: `2000-01-01T00:00:00Z CI范围=牵连 测试代码树=${树}` }],
    ["全套测的是另一棵树", { logs: `2000-01-01T00:00:00Z CI范围=全套 测试代码树=${"d".repeat(40)}` }],
    ["日志读不到", { logs: new Error("410") }],
    ["接口报错", { pulls: new Error("502") }],
  ])("%s：照跑全套", (_名, 改) => {
    expect(造(改).reuse).toBe(false);
  });

  it("真取一次日志：带颜色字符、要跳转、带令牌，都取得到；取不到就抛错", async () => {
    const 见: string[] = [];
    const 日志 = "2000-01-01T00:00:00.0000000Z \u001b[36;1mecho\u001b[0m\n2000-01-01T00:00:00.0000000Z CI范围=全套 测试代码树=abc\n";
    // execFileSync 会堵住本进程，服务要另起一个进程
    const 码 = `const h=require("node:http");h.createServer((q,r)=>{
      if(q.url==="/repos/x/logs"){r.writeHead(q.headers.authorization==="Bearer t1"?302:401,{location:"/blob"});return r.end();}
      if(q.url==="/blob"){return r.end(${JSON.stringify(日志)});}
      r.writeHead(404);r.end();}).listen(0,"127.0.0.1",function(){console.log(this.address().port)});`;
    const 服 = spawn(process.execPath, ["-e", 码], { stdio: ["ignore", "pipe", "inherit"] });
    try {
      const 口 = await new Promise<string>((好) => 服.stdout.once("data", (d) => 好(String(d).trim())));
      const 根 = `http://127.0.0.1:${口}`;
      见.push(取接口("repos/x/logs", { 根, 令牌: "t1" }));
      expect(见[0]).toBe(日志);
      expect(() => 取接口("repos/x/没有", { 根, 令牌: "t1" })).toThrow();
      expect(() => 取接口("repos/x/logs", { 根 })).toThrow();
    } finally { 服.kill(); }
  });

  it("ci.yml：复用时单测 / E2E / 排版 / 速度闸门跳过，tsc、eslint、密钥扫描照跑，两个汇总认跳过", () => {
    const 原文 = fs.readFileSync(path.resolve(__dirname, "../.github/workflows/ci.yml"), "utf8");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 工作流 YAML 结构随意，只在守卫里读
    const { jobs } = yaml.load(原文) as { jobs: Record<string, any> };
    for (const j of ["unit", "e2e-web-ent-build", "e2e-web-ent", "e2e-ent-flow", "e2e-layout", "perf", "perf-b"]) expect(jobs[j].if, j).toMatch(/outputs\.reuse != 'true'/);
    for (const j of ["lint", "gitleaks"]) expect(jobs[j].if, j).toBeUndefined();
    expect(jobs["perf-b-retry"].if).toContain("!cancelled()");
    for (const j of ["check", "e2e"]) expect(jobs[j].needs, j).toContain("select");
  });
});
