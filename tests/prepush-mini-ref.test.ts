/** hooks/pre-push：推测试引用 refs/mini/* 只跑快检，混有别的引用走原逻辑（12-08）。临时仓库 + 假 npx，不真跑 tsc / vitest。 */
import { describe, it, expect, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, chmodSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const Z = "0".repeat(40);
const S = "a".repeat(40);
let 仓: string;
let 记录: string;

function 跑(stdin: string) {
  writeFileSync(记录, "");
  const r = spawnSync("sh", ["hooks/pre-push", "ent", "git@example.invalid:x.git"], {
    cwd: 仓,
    input: stdin,
    encoding: "utf8",
    env: { ...process.env, PATH: `${join(仓, "bin")}:${process.env.PATH}`, BUSY_CHECK_SKIP: "1", NPX_LOG: 记录 },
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
  writeFileSync(join(仓, "bin/npx"), '#!/bin/sh\necho "$*" >> "$NPX_LOG"\nexit 0\n');
  chmodSync(join(仓, "bin/npx"), 0o755);
  const g = (...a: string[]) => spawnSync("git", a, { cwd: 仓, encoding: "utf8" });
  g("init", "-q");
});

describe("pre-push 分流测试引用", () => {
  it("全是 refs/mini/：只跑类型检查 + 静态守门，不跑全套、不跑 eslint", () => {
    const r = 跑(`refs/heads/x ${S} refs/mini/aaaaaaaa ${Z}\n`);
    expect(r.status).toBe(0);
    expect(r.调用).toContain("tsc --noEmit");
    expect(r.调用).toContain("vitest run --maxWorkers=1");
    expect(r.调用).toContain("tests/g.test.ts");
    expect(r.调用).not.toContain("eslint");
    expect(r.stdout).toContain("全套交 mini");
  });
  it("只删 refs/mini/：直接放行，什么都不跑", () => {
    const r = 跑(`(delete) ${Z} refs/mini/aaaaaaaa ${S}\n`);
    expect(r.status).toBe(0);
    expect(r.调用).toBe("");
  });
  it("混有 refs/heads/：走原逻辑（这里读不出基线 → 全套）", () => {
    const r = 跑(`refs/heads/x ${S} refs/mini/aaaaaaaa ${Z}\nrefs/heads/x ${S} refs/heads/x ${Z}\n`);
    expect(r.stdout).toContain("预推送：全套");
    expect(r.调用).toContain("eslint");
  });
  it("只删分支（refs/heads/）：原逻辑，直接放行", () => {
    const r = 跑(`(delete) ${Z} refs/heads/x ${S}\n`);
    expect(r.status).toBe(0);
    expect(r.调用).toBe("");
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
