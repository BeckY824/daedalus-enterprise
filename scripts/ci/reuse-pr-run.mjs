#!/usr/bin/env node
/**
 * 推 main 时判断能不能复用 PR 的那一轮全套（T-0953）：合进来的代码和已经跑绿的是同一棵树，就只跑快检。
 * 全部满足才复用，任何一项对不上、查不到、出错都照跑全套（宁可多跑）：
 *   这是第一次尝试（点 Re-run all jobs = 要全套）→ 本提交是某个本仓库已合并 PR 的合并提交 → PR 头的树和本提交相同
 *   → PR 头最近一次 CI success → 那一轮「单测范围」日志的标记是「全套」且测试代码树就是这棵树
 * 只读查 GitHub。输出 reuse=true|false 到 GITHUB_OUTPUT。
 */
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export function 可复用({ repo, sha, attempt, gh, treeOf }) {
  const 不 = (why) => ({ reuse: false, why });
  try {
    if (attempt !== "1") return 不("手动重跑");
    const tree = treeOf(sha);
    const 查 = (接口) => JSON.parse(gh(`repos/${repo}/${接口}`));
    const prs = 查(`commits/${sha}/pulls`).filter(
      (p) => p.merged_at && p.base.ref === "main" && p.merge_commit_sha === sha && p.head.repo?.full_name === repo,
    );
    if (prs.length !== 1) return 不("找不到唯一对应的已合并 PR");
    const head = prs[0].head.sha;
    if (treeOf(head) !== tree) return 不("PR 头的树和 main 不同");
    const run = 查(`actions/runs?head_sha=${head}&event=pull_request&per_page=50`)
      .workflow_runs.filter((r) => r.name === "CI")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .at(-1);
    if (run?.status !== "completed" || run.conclusion !== "success") return 不("PR 头最近一次 CI 不是 success");
    const jobs = 查(`actions/runs/${run.id}/jobs?filter=latest&per_page=100`).jobs.filter((j) => j.name === "单测范围");
    if (jobs.length !== 1 || jobs[0].conclusion !== "success") return 不("找不到 success 的「单测范围」任务");
    // 只认「时间戳 CI范围=」开头的输出行，回显的脚本原文认不进来（和部署脚本 ci_pr_full_ok 同一套认法）
    const marks = gh(`repos/${repo}/actions/jobs/${jobs[0].id}/logs`)
      .split(/\r?\n/)
      .map((l) => /^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z (CI范围=.*)$/.exec(l)?.[1])
      .filter(Boolean);
    if (marks.length !== 1 || marks[0] !== `CI范围=全套 测试代码树=${tree}`) return 不("PR 那一轮不是同一棵树的全套");
    return { reuse: true, why: `同树 ${tree} 已在 PR 全套跑绿（run ${run.id}）` };
  } catch (e) {
    return 不(`查询出错：${String(e.message).split("\n")[0]}`);
  }
}

/**
 * 直接按接口地址取，不走 gh：测试机上的新版 gh 见到日志里的颜色字符就拒绝输出（要另带参数，旧版又不认那个参数），
 * 12-31 查出这个判断上线后 4 次全因此出错、每次都照跑全套。令牌从标准输入给，不进进程参数；跳到别的主机时 curl 自己会去掉。
 */
export const 取接口 = (接口, { 根 = "https://api.github.com", 令牌 = "" } = {}) =>
  execFileSync("curl", ["-sS", "--fail", "-L", "--retry", "2", "--max-time", "50", "-K", "-", `${根}/${接口}`], {
    input: 令牌 ? `header = "Authorization: Bearer ${令牌}"\n` : "\n",
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
  const r = 可复用({
    repo: process.env.GITHUB_REPOSITORY,
    sha: process.env.GITHUB_SHA,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    gh: (接口) => 取接口(接口, { 令牌: process.env.GH_TOKEN }),
    treeOf: (sha) => {
      try {
        return run("git", ["rev-parse", "--verify", `${sha}^{tree}`]).trim();
      } catch {
        run("git", ["fetch", "-q", "--no-tags", "--depth=1", "origin", sha]); // squash 合并时 PR 头不在 main 历史里
        return run("git", ["rev-parse", "--verify", `${sha}^{tree}`]).trim();
      }
    },
  });
  console.log(`${r.reuse ? "只跑快检" : "照跑全套"}：${r.why}`);
  if (r.why.startsWith("查询出错")) console.log(`::warning title=复用判断没跑成::${r.why}`); // 出错会照跑全套，不显眼就一直没人知道
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `reuse=${r.reuse}\n`);
}
