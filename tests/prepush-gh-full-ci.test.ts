/** hooks/pre-push：由 GitHub 跑全套的推送（标记 + hotfix/* + ent 都对）本机只跑快检并打印「已跳过」；缺一样照旧；静态守门红照样拦（12-15）。临时仓库 + 假 npx。 */
import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const Z = "0".repeat(40);
let S = "";
let 仓 = "";
let 记录 = "";
let 空回执 = "";

function 跑(stdin: string, 环境: Record<string, string> = {}, 远端 = "ent", 假失败 = "") {
  writeFileSync(记录, "");
  const r = spawnSync("sh", ["hooks/pre-push", 远端, "git@example.invalid:x.git"], {
    cwd: 仓, input: stdin, encoding: "utf8",
    env: { ...process.env, PATH: `${join(仓, "bin")}:${process.env.PATH}`, BUSY_CHECK_SKIP: "1", NPX_LOG: 记录, MINI_RECEIPT_DIR: 空回执, FAKE_FAIL: 假失败, PREPUSH_GH_FULL_CI: "", PREPUSH_FULL: "", ...环境 },
  });
  return { ...r, 调用: readFileSync(记录, "utf8") };
}

beforeAll(() => {
  仓 = mkdtempSync(join(tmpdir(), "prepush-ghfull-"));
  for (const d of ["hooks", "bin", "tests", "scripts/ci"]) mkdirSync(join(仓, d), { recursive: true });
  for (const f of ["pre-push", "busy-check.sh"]) copyFileSync(join(process.cwd(), "hooks", f), join(仓, "hooks", f));
  writeFileSync(join(仓, "hooks/static-guards.txt"), "tests/g.test.ts\n");
  writeFileSync(join(仓, "hooks/e2e-copy-check.mjs"), "");
  writeFileSync(join(仓, "hooks/select-map.mjs"), "");
  writeFileSync(join(仓, "tests/g.test.ts"), "");
  记录 = join(仓, "npx.log");
  空回执 = mkdtempSync(join(tmpdir(), "prepush-ghfull-rc-"));
  // 假 npx：记录参数；FAKE_FAIL 非空且参数含它时失败
  writeFileSync(join(仓, "bin/npx"), '#!/bin/sh\necho "$*" >> "$NPX_LOG"\n[ -n "$FAKE_FAIL" ] && case "$*" in *"$FAKE_FAIL"*) exit 1;; esac\nexit 0\n');
  chmodSync(join(仓, "bin/npx"), 0o755);
  const g = (...a: string[]) => spawnSync("git", a, { cwd: 仓, encoding: "utf8" });
  g("init", "-q");
  const c = (...a: string[]) => g("-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a);
  c("add", "-A"); c("commit", "-q", "-m", "base");
  g("update-ref", "refs/remotes/ent/main", "HEAD");
  writeFileSync(join(仓, "tests/new.test.ts"), "// x\n");
  c("add", "-A"); c("commit", "-q", "-m", "feat");
  S = g("rev-parse", "HEAD").stdout.trim();
});

const 跳过句 = "已跳过，GitHub 跑全套";

describe("pre-push：GitHub 跑全套时跳过本机选测", () => {
  it("标记 + hotfix/* + ent：跳过，只跑 tsc 和静态守门，不跑 eslint / 全套 / 相关用例", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(跳过句);
    expect(r.调用).toContain("tsc --noEmit");
    expect(r.调用).toContain("tests/g.test.ts");
    expect(r.调用).not.toContain("eslint");
    expect(r.调用).not.toContain("vitest run --reporter=dot");
    expect(r.调用).not.toContain("related");
  });
  it("有标记但不是 hotfix/*（普通功能分支）：不跳，照旧跑相关用例", () => {
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" });
    expect(r.stdout).not.toContain(跳过句);
    expect(r.stdout).toContain("功能分支：只跑相关用例");
  });
  it("有标记但推的是 int/*（GitHub 不给它跑全套）：不跳，照旧全套", () => {
    const r = 跑(`refs/heads/int/x ${S} refs/heads/int/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" });
    expect(r.stdout).not.toContain(跳过句);
    expect(r.stdout).toContain("预推送：全套");
  });
  it("有标记但推的是 main：不跳，照旧全套", () => {
    const r = 跑(`refs/heads/x ${S} refs/heads/main ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" });
    expect(r.stdout).not.toContain(跳过句);
    expect(r.stdout).toContain("预推送：全套");
  });
  it("hotfix/* 但没有标记（人手直推）：不跳，照旧走功能分支档", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`);
    expect(r.stdout).not.toContain(跳过句);
    expect(r.stdout).toContain("功能分支：只跑相关用例");
  });
  it("int/* 没有标记：不跳，照旧全套", () => {
    const r = 跑(`refs/heads/int/x ${S} refs/heads/int/x ${Z}\n`);
    expect(r.stdout).not.toContain(跳过句);
    expect(r.stdout).toContain("预推送：全套");
  });
  it("标记不是 1（例如 yes）：不跳", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "yes" });
    expect(r.stdout).not.toContain(跳过句);
  });
  it("一次推 hotfix/* 又推别的分支：不跳", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\nrefs/heads/x ${S} refs/heads/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" });
    expect(r.stdout).not.toContain(跳过句);
  });
  it("远端不是 ent：不跳", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" }, "origin");
    expect(r.stdout).not.toContain(跳过句);
  });
  it("PREPUSH_FULL=1：不跳", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1", PREPUSH_FULL: "1" });
    expect(r.stdout).not.toContain(跳过句);
  });
  it("跳过时静态守门红：照样拦（退出码非 0）", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" }, "ent", "tests/g.test.ts");
    expect(r.status).not.toBe(0);
    expect(r.stdout).toContain("静态守门");
    expect(r.stdout).toContain("没过");
  });
  it("跳过时类型检查红：照样拦", () => {
    const r = 跑(`refs/heads/hotfix/x ${S} refs/heads/hotfix/x ${Z}\n`, { PREPUSH_GH_FULL_CI: "1" }, "ent", "tsc");
    expect(r.status).not.toBe(0);
  });
});
