import { afterAll, describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { 只换了路径 } from "../scripts/ci/clock-pick.mjs";

// 拨钟再跑挑文件（T-1294、T-1725）：只换了引用路径的跳过，动了别的照跑

const 脚本 = path.resolve(__dirname, "../scripts/ci/clock-pick.mjs");
const 源 = [
  'import { vi, expect, it } from "vitest";',
  'import { 算 } from "@/lib/old";',
  'vi.mock("@/lib/old", () => ({ 算: () => 1 }));',
  'it("算", () => { expect(算()).toBe(1); });',
  "",
].join("\n");
const 挪后 = 源.replaceAll("@/lib/old", "@/lib/sub/new");
const 名 = "tests/a.test.ts";
const 上下文 = {
  旧名: 名,
  新名: 名,
  旧文件: new Set([名, "src/lib/old.ts"]),
  新文件: new Set([名, "src/lib/sub/new.ts"]),
  改名: new Map([["src/lib/old.ts", "src/lib/sub/new.ts"]]),
};
const 判 = (新源码: string) => 只换了路径(源, 新源码, 上下文);

const 临时 = fs.mkdtempSync(path.join(os.tmpdir(), "clock-pick-"));
afterAll(() => fs.rmSync(临时, { recursive: true, force: true }));

describe("只换了路径", () => {
  it("只改了引用路径（连注释、空行）：跳过", () => {
    expect(判(挪后)).toBe(true);
    expect(判(`// 挪了目录\n\n${挪后}`)).toBe(true);
  });
  it("改路径同时改了一句断言：照跑", () => {
    expect(判(挪后.replace("toBe(1)", "toBe(2)"))).toBe(false);
  });
  it("改了 vi.mock 的返回内容：照跑", () => {
    expect(判(挪后.replace("() => 1 }", "() => 2 }"))).toBe(false);
  });
});

describe("命令行（临时仓库）", () => {
  const git = (...a: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", ...a], { cwd: 临时, encoding: "utf8" }).trim();
  const 写 = (f: string, s: string) => {
    fs.mkdirSync(path.dirname(path.join(临时, f)), { recursive: true });
    fs.writeFileSync(path.join(临时, f), s);
  };
  const 跑 = (...a: string[]) => spawnSync(process.execPath, [脚本, ...a], { cwd: 临时, encoding: "utf8" });

  it("新增的用例照跑；只换路径的打印跳过几份；一份不剩时输出为空、正常退出", () => {
    git("init", "-q");
    写("src/lib/old.ts", "export const 算 = () => 1;\n");
    写(名, 源);
    git("add", "-A");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    fs.mkdirSync(path.join(临时, "src/lib/sub"));
    git("mv", "src/lib/old.ts", "src/lib/sub/new.ts");
    写(名, 挪后);
    写("tests/b.test.ts", 源.replaceAll("@/lib/old", "@/lib/sub/new"));
    git("add", "-A");
    git("commit", "-qm", "head");

    const 两份 = 跑(base, 名, "tests/b.test.ts");
    expect(两份.status).toBe(0);
    expect(两份.stdout).toBe("tests/b.test.ts\n");
    expect(两份.stderr).toContain("跳过 1 份");

    const 全跳 = 跑(base, 名);
    expect(全跳.status).toBe(0);
    expect(全跳.stdout).toBe("");
    expect(全跳.stderr).toContain("照跑 0 份");
  });
});
