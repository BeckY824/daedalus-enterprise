/** hooks/pre-push：推测试引用 refs/mini/* 本机零检查；其余引用有 mini 绿回执只跑快检，否则走原逻辑（12-08）。临时仓库 + 假 npx，不真跑 tsc / vitest。 */
import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const Z = "0".repeat(40);
let S = "a".repeat(40); // beforeAll 里换成临时仓库里真实提交的 SHA（认回执要算改动文件）
let 仓: string;
let 记录: string;
let 空回执目录: string;

function 写回执(名: string, 内容: string[], 目录 = 空回执目录) {
  writeFileSync(join(目录, 名), 内容.join("\n") + "\n");
}
const 全绿 = (sha: string, 片 = 2) => [`SHA=${sha}`, `片数=${片}`, "tsc rc=0", "静态 rc=0", ...Array.from({ length: 片 }, (_, i) => `片${i + 1} rc=0`), "总秒数=12", "日志=/x/mini.log"];

const 含代码检查 = (sha: string) => 全绿(sha).flatMap((l) => (l === "静态 rc=0" ? [l, "eslint rc=0"] : [l]));

function 新回执目录() {
  return mkdtempSync(join(tmpdir(), "prepush-receipts-"));
}

function 跑(stdin: string, 回执目录 = 空回执目录, 额外环境: Record<string, string> = {}) {
  writeFileSync(记录, "");
  const r = spawnSync("sh", ["hooks/pre-push", "ent", "git@example.invalid:x.git"], {
    cwd: 仓,
    input: stdin,
    encoding: "utf8",
    env: { ...process.env, PATH: `${join(仓, "bin")}:${process.env.PATH}`, BUSY_CHECK_SKIP: "1", NPX_LOG: 记录, MINI_RECEIPT_DIR: 回执目录, ...额外环境 },
  });
  return { ...r, 调用: readFileSync(记录, "utf8") };
}

beforeAll(() => {
  仓 = mkdtempSync(join(tmpdir(), "prepush-mini-"));
  mkdirSync(join(仓, "hooks"));
  mkdirSync(join(仓, "bin"));
  mkdirSync(join(仓, "tests"));
  for (const f of ["pre-push", "busy-check.sh"]) copyFileSync(join(process.cwd(), "hooks", f), join(仓, "hooks", f));
  writeFileSync(join(仓, "hooks/static-guards.txt"), "# 清单\ntests/g.test.ts\n");
  writeFileSync(join(仓, "tests/g.test.ts"), "");
  记录 = join(仓, "npx.log");
  空回执目录 = mkdtempSync(join(tmpdir(), "prepush-receipts-"));
  writeFileSync(join(仓, "bin/npx"), '#!/bin/sh\necho "$*" >> "$NPX_LOG"\nexit 0\n');
  chmodSync(join(仓, "bin/npx"), 0o755);
  const g = (...a: string[]) => spawnSync("git", a, { cwd: 仓, encoding: "utf8" });
  g("init", "-q");
  const c = (...a: string[]) => g("-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a);
  c("add", "-A");
  c("commit", "-q", "-m", "base");
  g("update-ref", "refs/remotes/ent/main", "HEAD");
  writeFileSync(join(仓, "tests/new.test.ts"), "// x\n");
  c("add", "-A");
  c("commit", "-q", "-m", "feat");
  S = g("rev-parse", "HEAD").stdout.trim();
});

describe("pre-push 分流测试引用", () => {
  it("全是 refs/mini/：本机零检查，直接放行", () => {
    const r = 跑(`refs/heads/x ${S} refs/mini/aaaaaaaa ${Z}\n`);
    expect(r.status).toBe(0);
    expect(r.调用).toBe("");
    expect(r.stdout).toContain("本机不检查");
  });
  it("非 mini 远端（别的名字 / 别的地址）推 refs/mini/：不零检查，走原逻辑", () => {
    const r = spawnSync("sh", ["hooks/pre-push", "origin", "git@example.invalid:y.git"], {
      cwd: 仓, input: `refs/heads/x ${S} refs/mini/aaaaaaaa ${Z}\n`, encoding: "utf8",
      env: { ...process.env, PATH: `${join(仓, "bin")}:${process.env.PATH}`, BUSY_CHECK_SKIP: "1", NPX_LOG: 记录, MINI_RECEIPT_DIR: 空回执目录 },
    });
    expect(r.stdout).not.toContain("本机不检查");
  });
  it("直推 mini 的 ssh 地址（/crmtest/crm）推 refs/mini/：零检查", () => {
    const u = "ssh://crmtest@mini.invalid/Users/crmtest/crm";
    const r = spawnSync("sh", ["hooks/pre-push", u, u], {
      cwd: 仓, input: `refs/heads/x ${S} refs/mini/aaaaaaaa ${Z}\n`, encoding: "utf8",
      env: { ...process.env, PATH: `${join(仓, "bin")}:${process.env.PATH}`, BUSY_CHECK_SKIP: "1", NPX_LOG: 记录, MINI_RECEIPT_DIR: 空回执目录 },
    });
    expect(r.stdout).toContain("本机不检查");
  });
  it("回执片号必须正好 1..N：片1 写两行、缺片2 不认", () => {
    const 目录 = 新回执目录();
    写回执(S, [`SHA=${S}`, "片数=2", "tsc rc=0", "静态 rc=0", "片1 rc=0", "片1 rc=0"], 目录);
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`, 目录);
    expect(r.stdout).not.toContain("认 mini 回执");
  });
  it("只删 refs/mini/：直接放行，什么都不跑", () => {
    const r = 跑(`(delete) ${Z} refs/mini/aaaaaaaa ${S}\n`);
    expect(r.status).toBe(0);
    expect(r.调用).toBe("");
  });
  it("混有 refs/heads/：不走 refs/mini 零检查，按功能分支原逻辑跑相关用例", () => {
    const r = 跑(`refs/heads/x ${S} refs/mini/aaaaaaaa ${Z}\nrefs/heads/x ${S} refs/heads/x ${Z}\n`);
    expect(r.stdout).toContain("功能分支：只跑相关用例");
    expect(r.调用).toContain("tsc --noEmit");
    expect(r.调用).toContain("eslint");
  });
  it("只删分支（refs/heads/）：原逻辑，直接放行", () => {
    const r = 跑(`(delete) ${Z} refs/heads/x ${S}\n`);
    expect(r.status).toBe(0);
    expect(r.调用).toBe("");
  });
  it("有全绿回执：只跑 tsc + 静态守门，打印认回执，不跑 eslint", () => {
    写回执(S, 全绿(S));
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`认 mini 回执 ${S.slice(0, 8)}`);
    expect(r.调用).toContain("tsc --noEmit");
    expect(r.调用).toContain("tests/g.test.ts");
    expect(r.调用).toContain("eslint --no-warn-ignored -- tests/new.test.ts");
    expect(r.调用).not.toContain("eslint .");
    expect(r.调用).not.toContain("vitest run --reporter=dot");
  });
  it("推 refs/heads/main：回执没有 eslint rc=0，走全套", () => {
    const 目录 = 新回执目录();
    写回执(S, 全绿(S), 目录);
    const r = 跑(`refs/heads/x ${S} refs/heads/main ${Z}\n`, 目录);
    expect(r.stdout).toContain("预推送：全套");
    expect(r.stdout).not.toContain("认 mini 回执");
    expect(r.调用).toContain("eslint");
  });
  it("推 refs/heads/main：回执含 eslint rc=0 → 只跑快检，不再跑 eslint", () => {
    const 目录 = 新回执目录();
    写回执(S, 含代码检查(S), 目录);
    const r = 跑(`refs/heads/x ${S} refs/heads/main ${Z}\n`, 目录);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("认 mini 回执");
    expect(r.调用).toContain("tsc --noEmit");
    expect(r.调用).not.toContain("eslint");
  });
  it("推 refs/heads/int/x：回执含 eslint rc=0 → 快检；不含 → 原逻辑（全套）", () => {
    const 带 = 新回执目录();
    写回执(S, 含代码检查(S), 带);
    const r1 = 跑(`refs/heads/x ${S} refs/heads/int/x ${Z}\n`, 带);
    expect(r1.stdout).toContain("认 mini 回执");
    expect(r1.调用).not.toContain("eslint");
    const 不带 = 新回执目录();
    写回执(S, 全绿(S), 不带);
    const r2 = 跑(`refs/heads/x ${S} refs/heads/int/x ${Z}\n`, 不带);
    expect(r2.stdout).toContain("预推送：全套");
    expect(r2.stdout).not.toContain("认 mini 回执");
  });
  it("功能分支：回执含 eslint rc=0 → 不再对改动文件补跑 eslint", () => {
    const 目录 = 新回执目录();
    写回执(S, 含代码检查(S), 目录);
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`, 目录);
    expect(r.stdout).toContain("认 mini 回执");
    expect(r.调用).not.toContain("eslint");
  });
  it("PREPUSH_FULL=1：有全绿回执也不认，走全套", () => {
    const 目录 = 新回执目录();
    写回执(S, 全绿(S), 目录);
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`, 目录, { PREPUSH_FULL: "1" });
    expect(r.stdout).toContain("预推送：全套");
    expect(r.stdout).not.toContain("认 mini 回执");
  });
  it("MINI_RECEIPT_DIR 指向不存在的路径：退回原逻辑", () => {
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`, join(tmpdir(), "prepush-no-such-dir-xyz"));
    expect(r.stdout).not.toContain("认 mini 回执");
    expect(r.调用).toContain("tsc --noEmit");
  });
  it("回执里 tsc rc=1：退回原逻辑", () => {
    const 目录 = 新回执目录();
    写回执(S, ["SHA=" + S, "片数=2", "tsc rc=1", "静态 rc=0", "片1 rc=0", "片2 rc=0"], 目录);
    const r = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\n`, 目录);
    expect(r.stdout).not.toContain("认 mini 回执");
  });
  it("回执有红片：走全套", () => {
    const B = "b".repeat(40);
    写回执(B, [`SHA=${B}`, "片数=2", "tsc rc=0", "静态 rc=0", "片1 rc=0", "片2 rc=1"]);
    const r = 跑(`refs/heads/x ${B} refs/heads/x ${Z}\n`);
    expect(r.stdout).toContain("预推送：全套");
    expect(r.stdout).not.toContain("认 mini 回执");
    expect(r.调用).toContain("eslint");
  });
  it("回执 SHA 不符（文件名对、内容是别的 SHA）：走全套", () => {
    const C = "c".repeat(40);
    写回执(C, 全绿("d".repeat(40)));
    const r = 跑(`refs/heads/x ${C} refs/heads/x ${Z}\n`);
    expect(r.stdout).toContain("预推送：全套");
    expect(r.调用).toContain("eslint");
  });
  it("片数对不上（少一片）：走全套", () => {
    const E = "e".repeat(40);
    写回执(E, [`SHA=${E}`, "片数=3", "tsc rc=0", "静态 rc=0", "片1 rc=0", "片2 rc=0"]);
    const r = 跑(`refs/heads/x ${E} refs/heads/x ${Z}\n`);
    expect(r.stdout).toContain("预推送：全套");
  });
  it("无回执：走全套；一次推两个 SHA 只有一个有回执也走全套", () => {
    const F = "f".repeat(40);
    const r1 = 跑(`refs/heads/x ${F} refs/heads/x ${Z}\n`);
    expect(r1.stdout).toContain("预推送：全套");
    expect(r1.调用).toContain("eslint");
    写回执(S, 全绿(S));
    const r2 = 跑(`refs/heads/x ${S} refs/heads/x ${Z}\nrefs/heads/y ${F} refs/heads/y ${Z}\n`);
    expect(r2.stdout).toContain("预推送：全套");
  });
  it("源码约定：整份读进 INFILE，原循环读它；无日期字面量", () => {
    const s = readFileSync(join(process.cwd(), "hooks/pre-push"), "utf8");
    expect(s).toContain('cat > "$INFILE"');
    expect(s).toContain('done < "$INFILE"');
    expect(s.indexOf("busy-check.sh")).toBeLessThan(s.indexOf('cat > "$INFILE"'));
    const t = readFileSync(join(process.cwd(), "tests/prepush-mini-ref.test.ts"), "utf8");
    expect(t).not.toMatch(/20\d\d-\d\d-\d\d/);
    expect(existsSync(join(仓, "hooks/pre-push"))).toBe(true);
  });
});
